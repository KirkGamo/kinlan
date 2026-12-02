"""Router security checks for the Security Checkup (agent 1.4.0).

Three checks, each a few requests at most, and none of them logs in or changes anything:

* **upnp**: one SSDP M-SEARCH for an Internet Gateway Device, multicast to 239.255.255.250:1900;
  replies are collected for 2 s. A reply from the router's address means UPnP is on, which lets
  any program on the network open ports through the router (``ok=False``).
* **admin_http**: a TCP connection to the router's port 80 (3 s timeout) and one ``GET /``, with
  redirects not followed. A redirect to an ``https://`` address, or port 80 closed, is fine; any
  other HTTP answer means the settings page (and its password) goes over plain HTTP.
* **dns**: the system resolver looks up ``one.one.one.one`` and ``dns.google``, whose addresses are
  fixed and well known. Any other answer means something on the way (often the router) rewrites
  name lookups. A lookup that fails isn't a hijack, so it counts as fine; diagnose deals with it.

Each returns ``{kind, ok, detail, checked_at}``, the server's ``SecurityCheckIn``. All I/O comes
through injectable functions so tests use fakes.
"""

from __future__ import annotations

import http.client
import ipaddress
import logging
import socket
import threading
import time
from collections.abc import Callable
from datetime import UTC, datetime

log = logging.getLogger("kinlan.securitycheck")

SSDP_ADDR = ("239.255.255.250", 1900)
IGD = "urn:schemas-upnp-org:device:InternetGatewayDevice:1"
SSDP_WAIT_S = 2.0
HTTP_TIMEOUT_S = 3.0
DNS_TIMEOUT_S = 5.0
EXPECTED: dict[str, frozenset[str]] = {
    "one.one.one.one": frozenset(
        {"1.1.1.1", "1.0.0.1", "2606:4700:4700::1111", "2606:4700:4700::1001"}
    ),
    "dns.google": frozenset({"8.8.8.8", "8.8.4.4", "2001:4860:4860::8888", "2001:4860:4860::8844"}),
}

# (sender IP, headers with lower-case names)
SsdpReply = tuple[str, dict[str, str]]
SsdpSearch = Callable[[str, float, str | None], list[SsdpReply]]
# (status, Location header) or None when port 80 is closed
HttpGet = Callable[[str, int, float], tuple[int, str | None] | None]
Resolve = Callable[[str], list[str]]


def _stamp(now: Callable[[], datetime]) -> str:
    return now().isoformat().replace("+00:00", "Z")


def _utcnow() -> datetime:
    return datetime.now(UTC)


def _result(kind: str, ok: bool, detail: dict, now: Callable[[], datetime]) -> dict:
    return {"kind": kind, "ok": ok, "detail": detail, "checked_at": _stamp(now)}


# ---------------------------------------------------------------- UPnP


def _parse_ssdp(data: bytes) -> dict[str, str]:
    headers = {}
    for line in data.decode("latin-1", "replace").split("\r\n")[1:]:
        name, sep, value = line.partition(":")
        if sep:
            headers[name.strip().lower()] = value.strip()
    return headers


def ssdp_search(st: str, wait_s: float, local_ip: str | None = None) -> list[SsdpReply]:
    """Send one M-SEARCH for `st` and collect the replies that arrive within `wait_s`."""
    request = (
        "M-SEARCH * HTTP/1.1\r\n"
        f"HOST: {SSDP_ADDR[0]}:{SSDP_ADDR[1]}\r\n"
        'MAN: "ssdp:discover"\r\n'
        "MX: 1\r\n"
        f"ST: {st}\r\n\r\n"
    ).encode("ascii")
    replies: list[SsdpReply] = []
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP) as sock:
        sock.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 2)
        if local_ip:  # leave through the site's adapter, not a VPN's
            sock.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_IF, socket.inet_aton(local_ip))
            sock.bind((local_ip, 0))
        sock.sendto(request, SSDP_ADDR)
        deadline = time.monotonic() + wait_s
        while (left := deadline - time.monotonic()) > 0:
            sock.settimeout(left)
            try:
                data, (ip, _) = sock.recvfrom(4096)
            except TimeoutError:
                break
            except ConnectionResetError:  # Windows reports an ICMP unreachable this way
                continue
            replies.append((ip, _parse_ssdp(data)))
    return replies


def upnp(
    gateway_ip: str,
    local_ip: str | None = None,
    search: SsdpSearch = ssdp_search,
    now: Callable[[], datetime] = _utcnow,
) -> dict:
    """UPnP on the router: ``ok=False`` if the router answers an IGD search."""
    for ip, headers in search(IGD, SSDP_WAIT_S, local_ip):
        if ip == gateway_ip:
            detail = {"server": headers.get("server"), "location": headers.get("location")}
            return _result("upnp", False, detail, now)
    return _result("upnp", True, {}, now)


# ---------------------------------------------------------------- router admin over HTTP


def http_get(ip: str, port: int, timeout: float) -> tuple[int, str | None] | None:
    """``GET /`` without following redirects; None if the port doesn't accept a connection."""
    conn = http.client.HTTPConnection(ip, port, timeout=timeout)
    try:
        try:
            conn.connect()
        except OSError:
            return None
        conn.request("GET", "/", headers={"User-Agent": "KinLAN-Agent", "Connection": "close"})
        response = conn.getresponse()
        return response.status, response.getheader("Location")
    finally:
        conn.close()


def admin_http(
    gateway_ip: str, get: HttpGet = http_get, now: Callable[[], datetime] = _utcnow
) -> dict:
    """The router's settings page: ``ok=False`` if it answers on plain HTTP without sending the
    browser to HTTPS."""
    answer = get(gateway_ip, 80, HTTP_TIMEOUT_S)
    if answer is None:
        return _result("admin_http", True, {"port80": "closed"}, now)
    status, location = answer
    if 300 <= status < 400 and (location or "").lower().startswith("https://"):
        return _result("admin_http", True, {"redirect": location}, now)
    return _result("admin_http", False, {"status": status}, now)


# ---------------------------------------------------------------- DNS answers


def resolve_system(name: str, timeout: float = DNS_TIMEOUT_S) -> list[str]:
    """The system resolver's addresses for `name`; raises if it fails or takes over `timeout`.
    getaddrinfo has no timeout of its own, so it runs in a thread that may be left behind."""
    found: list[list[str]] = []
    failed: list[BaseException] = []

    def lookup() -> None:
        try:
            infos = socket.getaddrinfo(name, None, proto=socket.IPPROTO_TCP)
            found.append(sorted({str(info[4][0]).split("%")[0] for info in infos}))
        except BaseException as exc:  # handed to the caller
            failed.append(exc)

    worker = threading.Thread(target=lookup, name=f"resolve-{name}", daemon=True)
    worker.start()
    worker.join(timeout)
    if failed:
        raise failed[0]
    if not found:
        raise TimeoutError(f"looking up {name} took over {timeout:.0f} s")
    return found[0]


def _canonical(ip: str) -> str:
    try:
        return str(ipaddress.ip_address(ip))
    except ValueError:
        return ip


def dns(resolve: Resolve = resolve_system, now: Callable[[], datetime] = _utcnow) -> dict:
    """``ok=False`` if the system resolver answers a well-known name with an address it
    doesn't have."""
    answers: dict[str, list[str]] = {}
    for name, expected in EXPECTED.items():
        try:
            got = sorted({_canonical(ip) for ip in resolve(name)})
        except Exception as exc:
            log.info("DNS check: %s didn't resolve: %s", name, exc)
            continue
        if not got:
            continue
        if any(ip not in expected for ip in got):
            return _result("dns", False, {"name": name, "got": got}, now)
        answers[name] = got
    if not answers:
        return _result("dns", True, {"unreachable": True}, now)
    return _result("dns", True, {"answers": answers}, now)


# ---------------------------------------------------------------- all three


def run_all(
    gateway_ip: str | None,
    local_ip: str | None = None,
    search: SsdpSearch = ssdp_search,
    get: HttpGet = http_get,
    resolve: Resolve = resolve_system,
    now: Callable[[], datetime] = _utcnow,
) -> list[dict]:
    """Run the three checks. A check that can't run (no gateway, a socket error) is left out
    rather than reported as fine. At most about 2 + 6 + 10 s."""
    checks: list[tuple[str, Callable[[], dict]]] = [("dns", lambda: dns(resolve, now))]
    if gateway_ip:
        checks[:0] = [
            ("upnp", lambda: upnp(gateway_ip, local_ip, search, now)),
            ("admin_http", lambda: admin_http(gateway_ip, get, now)),
        ]
    results = []
    for kind, check in checks:
        try:
            results.append(check())
        except Exception as exc:
            log.warning("%s check couldn't run: %s", kind, exc)
    return results
