"""``kinlan-agent pair`` and ``kinlan-agent status`` (plan, Section 3.6).

Pairing asks for consent **before** contacting the server, so nothing is linked to a
Circle unless the person agreed to monitor only networks they may monitor.

Pairing records the network the PC is on as the site's network. On a network one of its sites
already uses, pairing replaces that site's pairing; on a new network it adds a site, so a
laptop can monitor home and a lab, each while it's there (#94).
"""

from __future__ import annotations

import logging
import platform
import re
import socket
import sqlite3
from collections.abc import Callable

import httpx

from kinlan_agent import __version__, config, homenet, installer, tokenstore
from kinlan_agent.buffer import Buffer

log = logging.getLogger("kinlan.pairing")

CONSENT = (
    "KinLAN will scan this network for devices, measure its latency and check a short list "
    "of risky ports.\nOnly monitor networks you own or are authorized to monitor."
)
CONSENT_AGAIN = "Type yes to agree, or close this window to stop. "
MAKE_CODE = "Open the site in the app and tap Pair the agent."
RETRY_CODE = (
    "That code didn't work. It may be mistyped or more than 10 minutes old. In the app, open "
    "the site and tap Pair the agent for a new code, then type it here: "
)
UNREACHABLE = (
    "Can't reach the KinLAN server. Check that this PC is online, then run KinLAN-Agent.exe "
    "again. Your code still works for 10 minutes."
)
CODE_TRIES = 3
TIMEOUT_S = 60

last_site: str | None = None  # the site the last successful pair() joined, for setup's message




def pair(
    api_url: str,
    code: str | None = None,
    *,
    ask: Callable[[str], str] = input,
    say: Callable[[str], None] = print,
    client: httpx.Client | None = None,
    get_netinfo: Callable | None = None,
    resolve: Callable[[str], str | None] = homenet.resolve_mac,
) -> int:
    """Pair this PC with a site. Returns a process exit code."""
    global last_site
    last_site = None
    say(CONSENT)
    if not _agrees(ask('Type "yes" to agree: ')) and not _agrees(ask(CONSENT_AGAIN)):
        say("Not paired. Nothing was sent.")
        return 1
    network = None
    client = client or httpx.Client(timeout=TIMEOUT_S)
    prompt = "Pairing code from the app (6 digits): "
    for attempt in range(CODE_TRIES):
        typed = code if attempt == 0 and code else ask(prompt)
        prompt = RETRY_CODE
        entered = normalize_code(typed)
        if entered is None:
            if attempt == CODE_TRIES - 1:
                say("A pairing code is 6 digits. " + MAKE_CODE)
            continue
        if network is None:
            if get_netinfo is None:
                from kinlan_agent.netinfo import get_netinfo
            # Pairing happens on the network being added, so this is the site's network.
            network = homenet.current(get_netinfo, resolve)
            settings = config.load()
            if settings.paired and settings.home_gateway_mac and not network.gateway_mac:
                say("Can't identify this network's router, so it can't be told apart from the "
                    "sites")
                say("this PC already monitors. Connect to the network you're adding and try "
                    "again.")
                return 1
        r = _post(client, api_url, _body(entered, network), say)
        if r is None:
            return 1
        if r.is_success:
            break
        error = _error(r)
        if error.get("code") == "pairing_code_invalid" and attempt < CODE_TRIES - 1:
            continue
        say(f"Pairing failed: {error.get('message') or f'HTTP {r.status_code}'}")
        return 1
    else:
        return 1
    data = r.json()
    settings = _record(config.load(), data, network, api_url)
    last_site = data["site_name"]
    sites = config.site_configs(settings)
    if len(sites) > 1:
        names = ", ".join(s.site_name or "a site" for s in sites)
        say(f'Paired with "{last_site}". This PC monitors {names}, each only while it\'s on')
        say("that site's network.")
    else:
        say(f'Paired with "{last_site}".')
    return 0


def done_message(site: str) -> str:
    """The last thing setup says once the agent watches ``site``."""
    return (
        f"Done. This PC is now watching {site}'s network. Go back to the app: {site} shows its "
        "lights within a minute. You can close this window."
    )


def normalize_code(typed: str | None) -> str | None:
    """The 6 digits of a typed code ("123 456" and "123-456" too), or None if it isn't one."""
    code = re.sub(r"[\s-]", "", typed or "")
    return code if len(code) == 6 and code.isdigit() else None


def _agrees(answer: str) -> bool:
    return answer.strip().lower() in ("y", "yes")


def _body(code: str, network) -> dict:
    return {
        "code": code,
        "hostname": socket.gethostname(),
        "os": f"{platform.system()} {platform.release()}",
        "agent_version": __version__,
        "network_cidr": network.cidr,
    }


def _post(client: httpx.Client, api_url: str, body: dict, say) -> httpx.Response | None:
    """POST the pairing; once more if the server is slow to answer (a free server that was
    asleep takes most of a minute to start). None after telling the person it failed."""
    url = api_url.rstrip("/") + "/api/v1/agent/pair"
    for attempt in range(2):
        try:
            return client.post(url, json=body)
        except httpx.TimeoutException:
            log.warning("pairing request to %s timed out", url, exc_info=True)
            if attempt == 0:
                say("The KinLAN server is starting up. Trying again…")
        except httpx.HTTPError:
            log.exception("pairing request to %s failed", url)
            break
    say(UNREACHABLE)
    return None


def _error(r: httpx.Response) -> dict:
    try:
        error = r.json()["error"]
        return error if isinstance(error, dict) else {}
    except (ValueError, KeyError, TypeError):
        return {}


def _record(settings: config.AgentConfig, data: dict, network, api_url: str):
    """Save a new pairing: in place of the site on this network (or of the same site), or as a
    further site when this is a new network."""
    entry = config.SiteEntry(
        agent_id=data["agent_id"],
        site_id=data["site_id"],
        site_name=data["site_name"],
        home_gateway_mac=network.gateway_mac,
        home_network=network.cidr,
    )

    def same(site_id: str | None, mac: str | None, cidr: str | None) -> bool:
        recorded = config.AgentConfig(home_gateway_mac=mac, home_network=cidr)
        return site_id == entry.site_id or homenet.where(recorded, network) is homenet.Where.HOME

    settings.api_url = api_url
    first = not settings.paired or not settings.home_gateway_mac
    if first or same(settings.site_id, settings.home_gateway_mac, settings.home_network):
        for key in config.SITE_FIELDS:
            setattr(settings, key, getattr(entry, key))
        tokenstore.save_token(data["agent_token"])  # agent.token: the first site's
    else:
        index = next(
            (
                i
                for i, s in enumerate(settings.sites)
                if same(s.site_id, s.home_gateway_mac, s.home_network)
            ),
            None,
        )
        if index is None:
            settings.sites.append(entry)
        else:
            old = settings.sites[index]
            if old.site_id != entry.site_id:
                old_site = config.AgentConfig(slot=old.site_id)
                tokenstore.delete_token(config.token_file(old_site))
            settings.sites[index] = entry
        extra = config.AgentConfig(slot=entry.site_id)
        tokenstore.save_token(data["agent_token"], config.token_file(extra))
    config.save(settings)
    return settings


_HERE = {
    homenet.Where.HOME: "monitoring it: this PC is on its network",
    homenet.Where.AWAY: "waiting: this PC is on another network",
    homenet.Where.UNKNOWN: "can't identify this network's router",
    homenet.Where.UNSET: "the agent waits until its network is recorded (run KinLAN-Agent.exe)",
}


def status(say: Callable[[str], None] = print) -> int:
    problem = config.read_error()
    if problem:
        say(problem + "\nFix the file (or delete it and pair again).")
        return 1
    settings = config.load()
    if not settings.paired:
        say(f"Not paired. Run: {installer.command('pair')}")
        return 1
    task = installer.task_state()
    if task:
        startup = task
    elif tokenstore.is_admin():
        startup = f"not installed ({installer.command('install')})"
    else:  # Windows hides SYSTEM tasks from terminals that aren't administrator
        startup = "can't be seen from this terminal; run status as administrator"
    say(f"Version:      {__version__}")
    say(f"Server:       {settings.api_url}")
    say(f"At startup:   {startup}")
    network = homenet.current()
    say(f"This PC:      on {network.describe()}")
    healthy = True
    for site in config.site_configs(settings):
        path = config.token_file(site)
        has_token = tokenstore.load_token(path) is not None
        if has_token:
            token_state = "saved"
        elif path.exists() and not tokenstore.is_admin():
            token_state = "saved, readable from an administrator terminal"
        else:
            token_state = "MISSING: pair again"
        try:
            with Buffer(config.buffer_file(site)) as buffer:
                count, last = buffer.count(), buffer.get_meta("last_upload_at")
            upload, waiting = last or "never", f"{count} items in the buffer"
        except sqlite3.Error:  # the folder is writable by administrators only
            upload = waiting = "readable from an administrator terminal"
        say("")
        say(f"Site:         {site.site_name} ({site.site_id})")
        say(f"Agent:        {site.agent_id} (token {token_state})")
        say(f"Its network:  {homenet.home_description(site)}")
        say(f"Now:          {_HERE[homenet.where(site, network)]}")
        say(f"Last upload:  {upload}")
        say(f"Waiting:      {waiting}")
        healthy = healthy and (has_token or path.exists())
    return 0 if healthy else 1
