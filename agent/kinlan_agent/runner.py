"""``kinlan-agent run``: monitor, scan, upload and answer commands until stopped (plan, 3.1, 3.5).

Background threads share one SQLite buffer:

* **monitor**: pings the gateway and the internet every 10 s; samples and outages go to the
  outbox, and a diagnose runs automatically when an outage starts;
* **scanner**: a device scan every 5 minutes (plus hourly buffer cleanup);
* **uploader**: sends the outbox every 30 s, draining any backlog oldest first;
* **commands**: long-polls the server and runs scan, ping test, diagnose, port check and the
  Security Checkup's "Check again" (``security_check``) on request;
* **ports**: once a day, the risky-port check plus the router checks (securitycheck.py);
* **network**: every minute, checks that this PC is still on its site's network
  (homenet.py). Elsewhere the agent stays quiet: no samples, scans or commands.

Every network operation comes through :class:`CloudDeps`, so tests run it against fakes.

A PC paired with several sites (a laptop at home and in a lab, #94) runs one set of these
threads per site, each with its own token and buffer (:func:`run_sites`). Each checks whether
the PC is on its site's network, so at most one is measuring; the others keep uploading their
backlog and answer the app's commands with "not on this site's network right now".
"""

from __future__ import annotations

import logging
import socket
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass, field, replace
from datetime import UTC, datetime, timedelta
from urllib.parse import urlsplit

import httpx

from kinlan_agent import (
    __version__,
    diagnose,
    discovery,
    homenet,
    monitor,
    netinfo,
    pingtest,
    portcheck,
    securitycheck,
)
from kinlan_agent import config as config_module
from kinlan_agent.buffer import Buffer
from kinlan_agent.config import AgentConfig
from kinlan_agent.homenet import Where
from kinlan_agent.icmp import EchoReply, echo
from kinlan_agent.uploader import Uploader, nap

log = logging.getLogger("kinlan.runner")
PRUNE_EVERY_S = 3600
RECHECK_TARGETS_EVERY_S = 3600  # some networks block a resolver for a while (plan 3.2)
CHECK_NETWORK_EVERY_S = 60
# Failures while the router can't be identified are held this long: a laptop changing
# networks reconnects within it, while a dead router at home outlasts it.
HOLD_DOUBTFUL_S = 120
NO_IP = "0.0.0.0"  # a sample must name an address; this one means "none resolved"
WEB_HOST = urlsplit(diagnose.HTTPS_PROBE_URL).hostname or "www.google.com"


@dataclass
class CloudDeps:
    get_netinfo: Callable[..., netinfo.NetInfo] = netinfo.get_netinfo
    scan: Callable[[netinfo.NetInfo], discovery.ScanResult] = discovery.scan
    choose_targets: Callable[..., list[str]] = monitor.choose_internet_targets
    run_diagnose: Callable[..., diagnose.Diagnosis] = diagnose.run
    ping_test: Callable[..., pingtest.PingStats] = pingtest.ping_test
    port_check: Callable[..., portcheck.PortCheck] = portcheck.check
    security_checks: Callable[..., list[dict]] = securitycheck.run_all
    send: Callable[[str, int], EchoReply] = echo
    gateway_mac: Callable[[str], str | None] = homenet.resolve_mac
    # Setup may record the network later; run_sites rereads each site's own entry.
    load_config: Callable[[], AgentConfig] = config_module.load
    route: Callable[[], tuple[str | None, str | None]] = netinfo.route_now
    local_ips: Callable[[], list[str]] = netinfo.local_ipv4s
    dns_lookup: Callable[[str, str | None], list[str]] = diagnose._dns_lookup
    https_status: Callable[[str, float], int] = diagnose._https_status
    host_ip: Callable[[str], str] = socket.gethostbyname


def scan_item(info: netinfo.NetInfo, result: discovery.ScanResult) -> dict:
    return {"netinfo": info.to_dict(), "devices": [d.to_dict() for d in result.devices]}


# ---------------------------------------------------------------- commands


class NotOnSiteNetwork(RuntimeError):
    """The route doesn't go through the site's router right now, so a scan would scan another
    network (seen Nov 29: Radmin VPN's, added to Home as a new device)."""


def execute(command: dict, runtime: Runtime) -> tuple[bool, dict | None, str | None]:
    """Run one command; returns (ok, result, error) for POST /agent/commands/{id}/result."""
    kind, params = command.get("type"), command.get("params") or {}
    on_site_only = ("scan", "ping_test", "diagnose", "port_check", "security_check")
    if kind in on_site_only and not runtime.active:
        return False, None, runtime.not_here()
    try:
        if kind == "scan":
            started = time.monotonic()
            info, result = runtime.scan_now()
            return (
                True,
                {
                    "devices": [d.to_dict() for d in result.devices],
                    "duration_ms": int((time.monotonic() - started) * 1000),
                    "network": result.network,
                },
                None,
            )
        if kind == "ping_test":
            ip = params.get("ip")
            if not ip:
                return False, None, "The server didn't say which address to ping."
            stats = runtime.deps.ping_test(
                ip, count=int(params.get("count", 10)), send=runtime.deps.send
            )
            return True, stats.to_dict(), None
        if kind == "diagnose":
            targets = tuple(runtime.targets[:2]) if len(runtime.targets) >= 2 else None
            result = (
                runtime.deps.run_diagnose(internet_targets=targets)
                if targets
                else runtime.deps.run_diagnose()
            )
            return True, result.to_dict(), None
        if kind == "port_check":
            # The server names the targets (one device, or the whole site); older servers don't,
            # so then every device from the latest scan is checked.
            given = [portcheck.Target(t["mac"], t["ip"]) for t in params.get("targets") or []]
            result = runtime.port_check_now(given or None)
            return True, result.to_dict(), None
        if kind == "security_check":
            # "Check again": the same targets as a whole-site port check, then the router checks.
            given = [portcheck.Target(t["mac"], t["ip"]) for t in params.get("targets") or []]
            try:
                port_check = runtime.port_check_now(given or None).to_dict()
            except Exception:
                log.exception("port check for security_check failed")
                port_check = None  # the router checks still count
            checks = runtime.security_checks_now()
            return True, {"port_check": port_check, "security_checks": checks}, None
        return False, None, f"This agent doesn't know the command {kind!r}."
    except NotOnSiteNetwork as exc:
        return False, None, str(exc)
    except Exception as exc:  # report, never crash the poller
        log.exception("command %s failed", kind)
        return False, None, f"{type(exc).__name__}: {exc}"


class CommandPoller:
    def __init__(
        self,
        runtime: Runtime,
        api_url: str,
        token: str,
        client: httpx.Client | None = None,
        wait_s: int = 20,
    ):
        self.runtime = runtime
        self.base = api_url.rstrip("/") + "/api/v1/agent/commands"
        self.headers = {"Authorization": f"Bearer {token}"}
        self.client = client or httpx.Client(timeout=wait_s + 15)
        self.wait_s = wait_s
        self._wake = threading.Event()

    def wake(self) -> None:
        """The network is back: poll now instead of finishing a backoff of up to a minute."""
        self._wake.set()

    def poll_once(self) -> bool | None:
        """One long-poll. True: ran commands; False: none waiting; None: failed."""
        try:
            r = self.client.get(self.base, params={"wait": self.wait_s}, headers=self.headers)
        except httpx.HTTPError as exc:
            log.info("command poll failed: %s", exc)
            return None
        if r.status_code in (401, 426):
            raise PermissionError(r.text)
        if not r.is_success:
            return None
        commands = r.json().get("commands", [])
        for cmd in commands:
            ok, result, error = execute(cmd, self.runtime)
            body = {"ok": ok, "result": result, "error": error}
            try:
                self.client.post(f"{self.base}/{cmd['id']}/result", json=body, headers=self.headers)
            except httpx.HTTPError as exc:
                log.warning("couldn't report result of %s: %s", cmd.get("type"), exc)
        return bool(commands)

    def run(self, stop: threading.Event) -> None:
        delay = 5.0
        while not stop.is_set():
            try:
                outcome = self.poll_once()
            except PermissionError:
                log.error("server refused this agent's command polling; stopping it")
                return
            except Exception:  # a bad reply must not end command polling for good
                log.exception("command poll failed; will retry")
                outcome = None
            if outcome is None:
                woken = nap(stop, self._wake, delay)
                delay = 5.0 if woken else min(60.0, delay * 2)
            else:
                delay = 5.0


# ---------------------------------------------------------------- runtime


@dataclass
class Runtime:
    config: AgentConfig
    buffer: Buffer
    deps: CloudDeps = field(default_factory=CloudDeps)
    info: netinfo.NetInfo | None = None
    targets: list[str] = field(default_factory=list)
    monitor: monitor.Monitor | None = None
    open_outage_id: int | None = None
    last_devices: list[portcheck.Target] = field(default_factory=list)
    where: Where = Where.UNKNOWN  # until the first check_network()
    network: homenet.Network | None = None
    route: tuple[str | None, str | None] | None = None  # (local IP, gateway) at the last check
    held: list[tuple[str, dict, datetime]] = field(default_factory=list)
    held_since: datetime | None = None
    # Called when the site's network or its internet comes back, so uploads and command polls
    # retry at once instead of sleeping out a backoff that grew during the outage.
    on_reconnect: Callable[[], None] | None = None
    _scan_lock: threading.Lock = field(default_factory=threading.Lock)

    def start(self) -> None:
        """Read the network, pick internet targets and resume an outage left open."""
        self.info = self.deps.get_netinfo(max_prefix=self.config.max_scan_prefix)
        self.targets = self.deps.choose_targets(self.config.internet_targets, send=self.deps.send)
        self.monitor = monitor.Monitor(self.info.gateway, self.targets, send=self.deps.send)
        still_open = self.buffer.current_outage()
        if still_open:  # the PC restarted mid-outage: keep the true start time
            self.monitor.detector.current = monitor.Outage(still_open.started_at, still_open.cause)
            self.open_outage_id = still_open.id
        log.info("internet targets %s", ", ".join(self.targets))
        self.check_network()

    # --- which network ------------------------------------------------------------------

    @property
    def active(self) -> bool:
        """True while this PC is on its site's network, so measuring it is measuring the site."""
        return self.where is Where.HOME

    def _site(self) -> str:
        return self.config.site_name or "this site"

    def not_here(self) -> str:
        if self.where is Where.UNSET:
            return (
                f"This agent doesn't know {self._site()}'s network yet. Run KinLAN-Agent.exe once "
                "on the PC while it's on that network."
            )
        site = self._site()
        if (
            self.where is Where.AWAY
            and self.network is not None
            and homenet.same_addresses(self.config, self.network)
        ):
            return (
                f"This PC is on a different network from {site}'s. It uses the same addresses "
                f"({homenet.address_range(self.network.cidr)}) but has a different router, so "
                f"it isn't {site}. Waiting until the PC is back on {site}'s network."
            )
        now_on = (self.network.cidr if self.network else None) or "another network"
        return f"The agent's PC isn't on {site}'s network right now (it's on {now_on})."

    def check_network(self) -> Where:
        """Find out whether this PC is on its site's network; start or pause monitoring."""
        try:
            info = self.deps.get_netinfo(max_prefix=self.config.max_scan_prefix)
        except Exception:
            info = None
        net = homenet.identify(info, self.deps.gateway_mac)
        self.route = (info.local_ip, info.gateway) if info else (None, None)
        try:
            saved = self.deps.load_config()
        except Exception:
            saved = self.config
        if saved.home_gateway_mac and not self.config.home_gateway_mac:
            self.config.home_gateway_mac = saved.home_gateway_mac
            self.config.home_network = saved.home_network
        state = homenet.where(self.config, net)
        if state is Where.AWAY and homenet.still_attached(
            self.config, info.local_ip if info else None, self._local_ips()
        ):
            state = Where.UNKNOWN  # another adapter (a VPN) took the route; the PC is still here
        if state is Where.UNKNOWN:
            state = self.where  # router off or no network: keep the last answer
        was, self.where, self.network = self.where, state, net
        if state is was:
            if (
                state is Where.HOME
                and homenet.where(self.config, net) is Where.HOME
                and info is not None
                and self.monitor is not None
                and self.monitor.gateway != info.gateway
            ):
                log.info("gateway back to %s", info.gateway)
                self.info, self.monitor.gateway = info, info.gateway
            return state
        if state is Where.HOME:
            if info is not None and self.monitor is not None:
                self.info, self.monitor.gateway = info, info.gateway
            log.info("on %s's network, %s: monitoring it", self._site(), net.describe())
            if was is not Where.UNKNOWN:  # back from elsewhere, not starting up
                self._reconnected()
        elif state is Where.UNSET or homenet.same_addresses(self.config, net):
            log.warning("%s", self.not_here())
        else:
            home = self.config.home_network
            log.warning(
                "%s %s",
                self.not_here(),
                f"{self._site()}'s is {home}. Waiting." if home else "Waiting.",
            )
        if state is not Where.HOME:
            log.debug(
                "router now %s; %s's router %s",
                net.gateway_mac or "unknown",
                self._site(),
                self.config.home_gateway_mac or "not recorded",
            )
        if state is not Where.HOME:
            # Leaving the site's network, or starting up elsewhere with an outage left open from
            # before (the PC was carried away mid-outage): either way it wasn't the site's outage.
            self._forget_open_outage()
        return state

    def _forget_open_outage(self) -> None:
        """Leaving the site's network looks like an outage from inside (the router stops
        answering); it was the PC that left, so the outage isn't kept."""
        if self.monitor is not None:
            self.monitor.detector = monitor.OutageDetector()
        if self.open_outage_id is not None:
            self.buffer.drop_outage(self.open_outage_id)
            self.open_outage_id = None
        if self.held:
            log.info("dropped %d measurements taken while leaving the network", len(self.held))
        self.held, self.held_since = [], None

    # --- measurements that might not be the site's -------------------------------------

    def _route_changed(self) -> bool:
        try:
            return self.deps.route() != self.route
        except Exception:
            return False

    def _router_seen(self) -> bool:
        """True if the site's router answered the last network check."""
        net = self.network
        return bool(net and net.gateway_mac) and homenet.where(self.config, net) is Where.HOME

    def _queue(self, kind: str, payload: dict, ts: datetime) -> None:
        if self.held_since is not None:
            self.held.append((kind, payload, ts))
        else:
            self.buffer.add(kind, payload, now=ts)

    def _release(self) -> None:
        for kind, payload, ts in self.held:
            self.buffer.add(kind, payload, now=ts)
        self.held, self.held_since = [], None

    def _sort_out(self, tick: monitor.Tick) -> bool:
        """Before queueing a tick: a failing ping while the router can't be identified may be
        this PC leaving the network rather than the network failing, so hold its measurements
        until that's clear. Returns False if the PC has left (drop the tick)."""
        if tick.gateway_ok is not False and tick.internet_ok:
            self._release()
            return True
        self.check_network()
        if not self.active:
            return False
        if self._router_seen():
            self._release()  # the router answers: a real problem, e.g. the provider
        elif self.held_since is None:
            self.held_since = tick.ts
            log.info("router not identified; holding measurements until it's clear why")
        elif (tick.ts - self.held_since).total_seconds() > HOLD_DOUBTFUL_S:
            log.info("still no router after %d s: sending what was held", HOLD_DOUBTFUL_S)
            self._release()
        return True

    # --- measuring ----------------------------------------------------------------------

    def tick(self) -> None:
        if self._route_changed():
            # A new route can mean another network whose 192.168.1.1 also answers (seen Nov 26:
            # 192 ms through a phone hotspot), so find out before measuring anything. A waiting
            # site checks too, so arriving on its network starts it within one tick.
            self.check_network()
        if not self.active:
            return
        tick, event = self.monitor.tick()
        if not self._sort_out(tick):
            return
        for sample in tick.samples:
            self._queue("sample", sample.to_dict(), tick.ts)
        if event and event.kind == "started":
            self.open_outage_id = self.buffer.open_outage(
                event.outage.started_at, event.outage.cause
            )
            log.warning(
                "internet down since %s (%s); running diagnose",
                event.outage.started_at,
                event.outage.cause,
            )
            try:
                result = self.deps.run_diagnose(internet_targets=tuple(self.targets[:2]))
                log.warning("diagnose: %s", result.summary)
                # Kept for the app's diagnose history; it uploads once the internet is back.
                now = datetime.now(UTC)
                finished = now.isoformat().replace("+00:00", "Z")
                self._queue("diagnose", {"finished_at": finished, "result": result.to_dict()}, now)
            except Exception:
                log.exception("automatic diagnose failed")
        elif event and event.kind == "ended" and self.open_outage_id is not None:
            self.buffer.close_outage(self.open_outage_id, event.outage.ended_at)
            log.warning("internet back after %.0f s", event.outage.duration_s or 0)
            self.open_outage_id = None
            self._reconnected()

    def _local_ips(self) -> list[str]:
        try:
            return self.deps.local_ips()
        except Exception:
            return []

    def _reconnected(self) -> None:
        if self.on_reconnect is not None:
            try:
                self.on_reconnect()
            except Exception:
                log.exception("waking the uploader failed")

    def check_web(self) -> None:
        """One name lookup and one HTTPS request, timed, so the app's DNS and Web lights are live
        rather than lit only by a diagnose (#96). Diagnose runs the same probes as steps 5 and 6.
        Skipped while the PC is elsewhere and during an outage, which they would only repeat."""
        if not self.active or self.monitor is None or self.monitor.detector.current is not None:
            return
        now = monitor.now_utc()
        dns_ip = self.info.dns_servers[0] if self.info and self.info.dns_servers else NO_IP
        try:
            _, dns_ms = diagnose._timed(lambda: self.deps.dns_lookup(diagnose.DNS_TEST_NAME, None))
            dns_ok = True
        except Exception:
            dns_ms, dns_ok = None, False
        self._queue("sample", monitor.Sample(now, "dns", dns_ip, dns_ms, dns_ok).to_dict(), now)
        if not dns_ok:
            return  # without names the web check can only fail the same way
        try:
            web_ip = self.deps.host_ip(WEB_HOST)
            probe = diagnose.HTTPS_PROBE_URL
            status, web_ms = diagnose._timed(lambda: self.deps.https_status(probe, 5.0))
            web_ok = status == 204
        except Exception:
            web_ip, web_ms, web_ok = NO_IP, None, False
        if not web_ok:
            web_ms = None
        self._queue("sample", monitor.Sample(now, "web", web_ip, web_ms, web_ok).to_dict(), now)

    def recheck_targets(self) -> bool:
        """Pick the internet targets again (not mid-outage, when none would answer).
        Returns True if they changed."""
        if self.monitor is None or self.monitor.detector.current is not None:
            return False
        chosen = self.deps.choose_targets(self.config.internet_targets, send=self.deps.send)
        if chosen[:2] == self.targets[:2]:
            return False
        log.info("internet targets now %s (were %s)", ", ".join(chosen), ", ".join(self.targets))
        self.targets = chosen
        self.monitor.primary, self.monitor.confirm = chosen[0], chosen[1]
        return True

    def scan_now(self) -> tuple[netinfo.NetInfo, discovery.ScanResult]:
        with self._scan_lock:
            info = self.deps.get_netinfo(max_prefix=self.config.max_scan_prefix)
            if self.config.home_gateway_mac:
                net = homenet.identify(info, self.deps.gateway_mac)
                if homenet.where(self.config, net) is not Where.HOME:
                    raise NotOnSiteNetwork(
                        f"The route goes through {info.interface_name} ({info.network}) right "
                        f"now, not {self._site()}'s router, so the scan was skipped."
                    )
            result = self.deps.scan(info)
            self.buffer.add("scan", scan_item(info, result))
            if self.monitor and info.gateway != self.monitor.gateway:
                log.info("gateway changed to %s", info.gateway)
                self.monitor.gateway = info.gateway
            self.info = info
            self.last_devices = [portcheck.Target(d.mac, d.ip) for d in result.devices]
            return info, result

    def port_check_now(self, targets: list[portcheck.Target] | None = None) -> portcheck.PortCheck:
        """Check risky ports on `targets`, or on every device from the latest scan."""
        if targets is None:
            if not self.last_devices:
                self.scan_now()
            targets = self.last_devices
        skip = self.info.local_ip if self.info else None
        result = self.deps.port_check(targets, skip_ip=skip)
        log.info(
            "port check: %d devices, %d open ports, %d ms",
            len(result.macs), len(result.open), result.duration_ms,
        )
        return result

    def daily_port_check(self) -> None:
        """The scheduled check; its result goes out through the outbox like everything else."""
        if not self.active:
            log.info("port check skipped: %s", self.not_here())
            return
        try:
            self.buffer.add("port_check", self.port_check_now().to_dict())
        finally:  # the router checks run even if the port check failed
            checks = self.security_checks_now()
            if checks:
                self.buffer.add_many("security_check", checks)

    def security_checks_now(self) -> list[dict]:
        """UPnP, the router's HTTP settings page and DNS answers; [] if they couldn't run."""
        gateway = self.info.gateway if self.info else None
        local_ip = self.info.local_ip if self.info else None
        try:
            checks = self.deps.security_checks(gateway, local_ip)
        except Exception:
            log.exception("security checks failed")
            return []
        summary = ", ".join(f"{c['kind']} {'ok' if c['ok'] else 'ISSUE'}" for c in checks)
        log.info("security checks: %s", summary or "none ran")
        return checks


def seconds_until(at: str, now: datetime | None = None) -> float:
    """Seconds from now until the next local time `at` ("03:00"); 03:00 if `at` is malformed."""
    now = now or datetime.now().astimezone()
    try:
        hour, minute = (int(x) for x in at.split(":"))
        target = now.replace(hour=hour, minute=minute, second=0, microsecond=0)
    except ValueError:
        target = now.replace(hour=3, minute=0, second=0, microsecond=0)
    if target <= now:
        target += timedelta(days=1)
    return (target - now).total_seconds()


def _daily(stop: threading.Event, at: str, work: Callable[[], None], name: str) -> None:
    while not stop.wait(seconds_until(at)):
        try:
            work()
        except Exception:
            log.exception("%s failed; trying again tomorrow", name)


def _loop(stop: threading.Event, every_s: float, work: Callable[[], None], name: str) -> None:
    while not stop.is_set():
        started = time.monotonic()
        try:
            work()
        except Exception:
            log.exception("%s failed; continuing", name)
        stop.wait(max(0.0, every_s - (time.monotonic() - started)))


def run(
    config: AgentConfig,
    token: str,
    buffer: Buffer | None = None,
    deps: CloudDeps | None = None,
    stop: threading.Event | None = None,
) -> None:
    """Run one site until Ctrl+C (or ``stop`` is set)."""
    run_sites([(config, token, buffer or Buffer())], deps, stop)


def run_sites(
    sites: list[tuple[AgentConfig, str, Buffer]],
    deps: CloudDeps | None = None,
    stop: threading.Event | None = None,
) -> None:
    """Run every paired site until Ctrl+C (or ``stop`` is set). A site whose token the server
    refuses stops on its own; the agent stops when none is left."""
    stop = stop or threading.Event()
    running = []
    for config, token, buffer in sites:
        site_stop = threading.Event()
        site_deps = deps or CloudDeps()
        if site_deps.load_config is config_module.load:  # reread this site's own pairing
            site_deps = replace(site_deps, load_config=_site_loader(config))
        threads, uploader = _start_site(config, token, buffer, site_deps, site_stop)
        running.append((config, site_stop, threads, uploader))
    try:
        while not stop.is_set() and any(not s.is_set() for _, s, _, _ in running):
            stop.wait(1)
            for config, site_stop, _, uploader in running:
                if uploader.stopped_reason and not site_stop.is_set():
                    log.error("%s stopped: %s", _label(config), uploader.stopped_reason)
                    site_stop.set()
    except KeyboardInterrupt:
        pass
    stop.set()
    for _, site_stop, threads, _ in running:
        site_stop.set()
        for t in threads:
            t.join(timeout=5)
    log.info("stopped at %s", datetime.now(UTC).isoformat())


def _label(config: AgentConfig) -> str:
    return config.site_name or config.site_id or "site"


def _site_loader(site: AgentConfig) -> Callable[[], AgentConfig]:
    def load() -> AgentConfig:
        return config_module.load_site(site.site_id) or site

    return load


def _start_site(
    config: AgentConfig,
    token: str,
    buffer: Buffer,
    deps: CloudDeps,
    stop: threading.Event,
) -> tuple[list[threading.Thread], Uploader]:
    """Start one site's threads; returns them and its uploader."""
    runtime = Runtime(config, buffer, deps)
    runtime.start()
    uploader = Uploader(buffer, config.api_url, token, scan_interval_s=config.scan_interval_s)
    poller = CommandPoller(runtime, config.api_url, token)

    def reconnected() -> None:
        uploader.wake()
        poller.wake()

    runtime.on_reconnect = reconnected
    last_prune = [0.0]
    last_targets = [time.monotonic()]

    def scan_and_prune() -> None:
        if runtime.active:
            try:
                runtime.scan_now()
            except NotOnSiteNetwork as exc:
                log.info("%s", exc)
        if time.monotonic() - last_targets[0] > RECHECK_TARGETS_EVERY_S:
            last_targets[0] = time.monotonic()
            runtime.recheck_targets()
        if time.monotonic() - last_prune[0] > PRUNE_EVERY_S:
            removed = buffer.prune()
            last_prune[0] = time.monotonic()
            if removed:
                log.warning("buffer full or old: dropped %d items", removed)

    threads = [
        threading.Thread(
            target=_loop,
            name="monitor",
            daemon=True,
            args=(stop, config.monitor_interval_s, runtime.tick, "monitor"),
        ),
        threading.Thread(
            target=_loop,
            name="scanner",
            daemon=True,
            args=(stop, config.scan_interval_s, scan_and_prune, "scan"),
        ),
        threading.Thread(
            target=uploader.run, name="uploader", daemon=True, args=(stop, config.upload_interval_s)
        ),
        threading.Thread(target=poller.run, name="commands", daemon=True, args=(stop,)),
        threading.Thread(
            target=_loop,
            name="network",
            daemon=True,
            args=(stop, CHECK_NETWORK_EVERY_S, runtime.check_network, "network check"),
        ),
        threading.Thread(
            target=_loop,
            name="web",
            daemon=True,
            args=(stop, config.web_check_interval_s, runtime.check_web, "web check"),
        ),
        threading.Thread(
            target=_daily,
            name="ports",
            daemon=True,
            args=(stop, config.port_check_time, runtime.daily_port_check, "port check"),
        ),
    ]
    for t in threads:
        t.name = f"{t.name}-{_label(config)}"
        t.start()
    log.info("KinLAN Agent %s running for site %s", __version__, _label(config))
    return threads, uploader
