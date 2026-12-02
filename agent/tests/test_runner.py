"""The cloud runner: monitor ticks into the outbox, outages, scans and commands (with fakes)."""

import ipaddress
import threading
from datetime import UTC, datetime

import httpx
import pytest

from kinlan_agent import (
    diagnose,
    discovery,
    netinfo,
    pingtest,
    portcheck,
    runner,
    securitycheck,
)
from kinlan_agent.buffer import Buffer
from kinlan_agent.config import AgentConfig
from kinlan_agent.icmp import EchoReply
from kinlan_agent.runner import CloudDeps, CommandPoller, Runtime, execute

INFO = netinfo.NetInfo(
    local_ip="192.168.1.13",
    netmask="255.255.255.0",
    network=ipaddress.IPv4Network("192.168.1.0/24"),
    gateway="192.168.1.1",
    interface_name="Wi-Fi",
    interface_mac="50:84:92:00:00:02",
)


ROUTER = "64:f8:8a:00:00:01"


def at_home() -> AgentConfig:
    """An agent whose site's network (its router) is the fake network's."""
    return AgentConfig(site_name="Home", home_gateway_mac=ROUTER, home_network="192.168.1.0/24")


class Net:
    """A fake network whose internet can be switched off."""

    def __init__(self):
        self.internet_up = True

    def send(self, ip: str, timeout_ms: int) -> EchoReply:
        if ip == "192.168.1.1":
            return EchoReply(ok=True, rtt_ms=2.0)
        return EchoReply(ok=self.internet_up, rtt_ms=20.0 if self.internet_up else None)


async def router_admin_page_only(ip: str, port: int, timeout: float) -> bool:
    """A fake network where only the router's web admin page answers."""
    return (ip, port) == ("192.168.1.1", 80)


def fake_security_checks(gateway: str | None) -> list[dict]:
    """Never the real router or resolver: UPnP on, the rest fine."""
    return securitycheck.run_all(
        gateway,
        search=lambda st, wait, local: [(gateway, {"server": "ZTE UPnP/1.0"})],
        get=lambda ip, port, timeout: (302, "https://192.168.1.1/"),
        resolve=lambda name: sorted(securitycheck.EXPECTED[name])[:1],
    )


def deps(net: Net, diagnoses: list | None = None) -> CloudDeps:
    def fake_diagnose(**_):
        result = diagnose.Diagnosis(steps=[], root_cause_step=4, summary="Provider down")
        if diagnoses is not None:
            diagnoses.append(result)
        return result

    return CloudDeps(
        get_netinfo=lambda **_: INFO,
        scan=lambda info: discovery.ScanResult(
            devices=[discovery.Device("192.168.1.1", "64:f8:8a:00:00:01", "ZTE", None, True)],
            method="windows",
            network=str(info.network),
            duration_ms=50,
        ),
        choose_targets=lambda candidates, send: ["8.8.8.8", "9.9.9.9"],
        run_diagnose=fake_diagnose,
        ping_test=lambda ip, count, send: pingtest.summarize(ip, [send(ip, 1000)] * count),
        port_check=lambda targets, skip_ip: portcheck.check(
            targets, skip_ip=skip_ip, opener=router_admin_page_only
        ),
        security_checks=lambda gateway, local_ip: fake_security_checks(gateway),
        send=net.send,
        gateway_mac=lambda ip: ROUTER if ip == "192.168.1.1" else None,
        load_config=AgentConfig,
        route=lambda: (INFO.local_ip, INFO.gateway),
        local_ips=lambda: [],  # never this machine's real adapters
        # Never the real DNS or web: the web check's thread runs once as soon as a site starts.
        dns_lookup=lambda name, server: ["93.184.215.14"],
        https_status=lambda url, timeout: 204,
        host_ip=lambda host: "142.250.4.99",
    )


@pytest.fixture
def buffer():
    with Buffer(":memory:") as b:
        yield b


def test_ticks_queue_samples(buffer):
    rt = Runtime(at_home(), buffer, deps(Net()))
    rt.start()
    rt.tick()
    kinds = [i.kind for i in buffer.peek()]
    assert kinds == ["sample", "sample"]  # gateway + main internet target


def test_an_outage_is_recorded_diagnosed_and_queued_when_it_ends(buffer):
    net, diagnoses = Net(), []
    rt = Runtime(at_home(), buffer, deps(net, diagnoses))
    rt.start()
    net.internet_up = False
    for _ in range(3):
        rt.tick()
    assert buffer.current_outage() is not None and buffer.current_outage().cause == "isp"
    assert len(diagnoses) == 1
    [queued] = [i.payload for i in buffer.peek(100) if i.kind == "diagnose"]
    assert queued["result"]["root_cause_step"] == 4 and queued["finished_at"].endswith("Z")
    net.internet_up = True
    for _ in range(2):
        rt.tick()
    outages = [i.payload for i in buffer.peek(100) if i.kind == "outage"]
    assert len(outages) == 1 and outages[0]["cause"] == "isp" and outages[0]["ended_at"]
    assert buffer.current_outage() is None


def test_internet_targets_are_picked_again_but_not_mid_outage(buffer):
    net = Net()
    d = deps(net)
    rt = Runtime(at_home(), buffer, d)
    rt.start()
    d.choose_targets = lambda candidates, send: ["9.9.9.9", "208.67.222.222"]
    assert rt.recheck_targets() is True
    assert (rt.monitor.primary, rt.monitor.confirm) == ("9.9.9.9", "208.67.222.222")
    assert rt.recheck_targets() is False  # unchanged
    net.internet_up = False
    for _ in range(3):
        rt.tick()
    d.choose_targets = lambda candidates, send: ["1.1.1.1", "8.8.8.8"]
    assert rt.recheck_targets() is False and rt.monitor.primary == "9.9.9.9"


def test_an_outage_open_before_a_restart_keeps_its_start_time(buffer):
    started = datetime(2026, 11, 20, 9, 41, tzinfo=UTC)
    buffer.open_outage(started, "isp")
    rt = Runtime(at_home(), buffer, deps(Net()))
    rt.start()
    for _ in range(2):
        rt.tick()
    outage = next(i.payload for i in buffer.peek(100) if i.kind == "outage")
    assert outage["started_at"].startswith("2026-11-20T09:41")


def test_scan_queues_devices_with_the_netinfo(buffer):
    rt = Runtime(at_home(), buffer, deps(Net()))
    rt.start()
    rt.scan_now()
    item = buffer.peek()[0]
    assert item.kind == "scan" and item.payload["netinfo"]["gateway"] == "192.168.1.1"
    assert item.payload["devices"][0]["mac"] == "64:f8:8a:00:00:01"


@pytest.mark.parametrize(
    ("command", "ok", "check"),
    [
        ({"type": "scan"}, True, lambda r: r["devices"][0]["is_gateway"] is True),
        (
            {"type": "ping_test", "params": {"ip": "192.168.1.1", "count": 3}},
            True,
            lambda r: (r["sent"], r["received"]) == (3, 3),
        ),
        ({"type": "diagnose"}, True, lambda r: r["root_cause_step"] == 4),
        ({"type": "ping_test", "params": {}}, False, None),
        (  # the server names the targets
            {"type": "port_check", "params": {"targets": [{"mac": "64:f8:8a:00:00:01",
                                                           "ip": "192.168.1.1"}]}},
            True,
            lambda r: r["open"] == [{"mac": "64:f8:8a:00:00:01", "port": 80, "service": "http"}]
            and r["macs"] == ["64:f8:8a:00:00:01"],
        ),
        (  # an older server sends none: every device from the latest scan
            {"type": "port_check"},
            True,
            lambda r: r["macs"] == ["64:f8:8a:00:00:01"] and len(r["open"]) == 1,
        ),
        ({"type": "reboot"}, False, None),
    ],
)
def test_commands(buffer, command, ok, check):
    rt = Runtime(at_home(), buffer, deps(Net()))
    rt.start()
    got_ok, result, error = execute(command, rt)
    assert got_ok is ok
    if ok:
        assert check(result) and error is None
    else:
        assert result is None and error


def test_security_check_command_returns_the_port_check_and_the_router_checks(buffer):
    rt = Runtime(at_home(), buffer, deps(Net()))
    rt.start()
    target = {"mac": "64:f8:8a:00:00:01", "ip": "192.168.1.1"}
    ok, result, error = execute({"type": "security_check", "params": {"targets": [target]}}, rt)
    assert ok and error is None
    assert set(result) == {"port_check", "security_checks"}
    pc = result["port_check"]
    assert pc["macs"] == [target["mac"]] and pc["ports"] == sorted(portcheck.PORTS)
    assert pc["open"] == [{"mac": target["mac"], "port": 80, "service": "http"}]
    by_kind = {c["kind"]: c for c in result["security_checks"]}
    assert set(by_kind) == {"upnp", "admin_http", "dns"}
    assert by_kind["upnp"]["ok"] is False and by_kind["admin_http"]["ok"] is True
    assert all(c["checked_at"].endswith("Z") for c in result["security_checks"])
    assert buffer.count() == 0  # a command's result goes straight back, not through the outbox


def test_security_check_still_reports_the_router_checks_if_the_port_check_fails(buffer):
    d = deps(Net())

    def broken(targets, skip_ip):
        raise OSError("no sockets")

    d.port_check = broken
    rt = Runtime(at_home(), buffer, d)
    rt.start()
    ok, result, _ = execute({"type": "security_check", "params": {"targets": []}}, rt)
    assert ok and result["port_check"] is None and len(result["security_checks"]) == 3


def test_security_check_needs_the_site_network(buffer):
    rt = Runtime(at_home(), buffer, deps(Net()))
    rt.start()
    rt.where = runner.Where.AWAY
    ok, result, error = execute({"type": "security_check"}, rt)
    assert not ok and result is None and error


def test_the_daily_port_check_queues_the_router_checks(buffer):
    rt = Runtime(at_home(), buffer, deps(Net()))
    rt.start()
    rt.daily_port_check()
    items = buffer.peek(100)
    assert [i.kind for i in items if i.kind == "port_check"] == ["port_check"]
    checks = [i.payload for i in items if i.kind == "security_check"]
    assert sorted(c["kind"] for c in checks) == ["admin_http", "dns", "upnp"]


def test_poller_runs_commands_and_reports_results(buffer):
    rt = Runtime(at_home(), buffer, deps(Net()))
    rt.start()
    reported = {}

    def handler(request: httpx.Request) -> httpx.Response:
        if request.method == "GET":
            assert request.url.params["wait"] == "0"
            return httpx.Response(200, json={"commands": [{"id": "c-1", "type": "diagnose"}]})
        reported["url"] = str(request.url)
        reported["body"] = __import__("json").loads(request.content)
        return httpx.Response(200, json={})

    poller = CommandPoller(
        rt,
        "https://api.example",
        "tok",
        wait_s=0,
        client=httpx.Client(transport=httpx.MockTransport(handler)),
    )
    assert poller.poll_once() is True
    assert reported["url"].endswith("/api/v1/agent/commands/c-1/result")
    assert reported["body"]["ok"] is True and reported["body"]["result"]["root_cause_step"] == 4


def test_poller_survives_an_unexpected_reply_and_backs_off(buffer, monkeypatch):
    """JSON ``null``, a command without an id: logged and retried, never the end of polling."""
    rt = Runtime(at_home(), buffer, deps(Net()))
    rt.start()
    stop, polls, naps = threading.Event(), [], []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.method == "GET":
            polls.append(1)
            replies = [None, {"commands": [{"type": "diagnose"}]}, {"commands": []}]
            reply = replies[len(polls) - 1] if len(polls) <= len(replies) else {"commands": []}
            if len(polls) >= 3:
                stop.set()
            return httpx.Response(200, json=reply)
        return httpx.Response(200, json={})

    def fake_nap(stop_event, wake, seconds):
        naps.append(seconds)
        return False

    monkeypatch.setattr(runner, "nap", fake_nap)
    poller = CommandPoller(
        rt,
        "https://api.example",
        "tok",
        wait_s=0,
        client=httpx.Client(transport=httpx.MockTransport(handler)),
    )
    worker = threading.Thread(target=poller.run, args=(stop,))
    worker.start()
    worker.join(5)
    assert not worker.is_alive() and len(polls) == 3
    assert naps == [5.0, 10.0]  # each bad reply waited, longer each time


def test_the_internet_coming_back_wakes_the_uploader(buffer):
    net, woken = Net(), []
    rt = Runtime(at_home(), buffer, deps(net))
    rt.on_reconnect = lambda: woken.append(1)
    rt.start()
    net.internet_up = False
    for _ in range(3):
        rt.tick()
    assert woken == []
    net.internet_up = True
    for _ in range(2):
        rt.tick()
    assert woken == [1]


def web_samples(buffer) -> list[dict]:
    return [i.payload for i in buffer.peek(100) if i.payload.get("target") in ("dns", "web")]


def test_the_web_check_queues_a_dns_and_a_web_sample(buffer):
    rt = Runtime(at_home(), buffer, deps(Net()))
    rt.start()
    rt.check_web()
    dns, web = web_samples(buffer)
    assert (dns["target"], dns["ok"], web["target"], web["ok"]) == ("dns", True, "web", True)
    assert dns["rtt_ms"] is not None and web["ip"] == "142.250.4.99"


def test_failed_name_lookup_skips_the_web_check(buffer):
    d = deps(Net())

    def no_dns(name, server):
        raise OSError("no answer")

    d.dns_lookup = no_dns
    rt = Runtime(at_home(), buffer, d)
    rt.start()
    rt.check_web()
    [dns] = web_samples(buffer)
    assert dns["ok"] is False and dns["rtt_ms"] is None


def test_a_web_answer_other_than_204_is_a_failure(buffer):
    """A Wi-Fi sign-in page answers the probe with its own page (diagnose step 6)."""
    d = deps(Net())
    d.https_status = lambda url, timeout: 302
    rt = Runtime(at_home(), buffer, d)
    rt.start()
    rt.check_web()
    _, web = web_samples(buffer)
    assert web["ok"] is False and web["rtt_ms"] is None


def test_no_web_check_during_an_outage(buffer):
    net = Net()
    rt = Runtime(at_home(), buffer, deps(net))
    rt.start()
    net.internet_up = False
    for _ in range(3):
        rt.tick()
    assert buffer.current_outage() is not None
    rt.check_web()
    assert web_samples(buffer) == []
