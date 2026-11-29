"""The agent only measures its site's network, even when its PC is a laptop that travels."""

import ipaddress
from dataclasses import replace
from datetime import UTC, datetime, timedelta

import pytest

from kinlan_agent import config, homenet
from kinlan_agent.buffer import Buffer
from kinlan_agent.config import AgentConfig
from kinlan_agent.homenet import Network, Where
from kinlan_agent.runner import HOLD_DOUBTFUL_S, NotOnSiteNetwork, Runtime, execute
from tests.test_runner import INFO, ROUTER, Net, at_home, deps

SCHOOL = replace(
    INFO,
    local_ip="10.124.37.236",
    network=ipaddress.IPv4Network("10.124.36.0/22"),
    gateway="10.124.36.1",
)
SCHOOL_ROUTER = "00:1a:2b:3c:4d:5e"
# Radmin VPN's virtual adapter: Windows may route through it when the home router goes silent.
VPN = replace(
    INFO,
    local_ip="26.79.195.89",
    network=ipaddress.IPv4Network("26.0.0.0/8"),
    gateway="26.0.0.1",
    interface_name="Radmin VPN",
)
VPN_MAC = "02:50:f2:00:00:01"


class Laptop:
    """Fakes for a PC that can be carried between networks (or lose its router)."""

    def __init__(self):
        self.info, self.router_answers = INFO, True
        self.other_ips: list[str] = []  # addresses on adapters other than the routed one

    def local_ips(self):
        return [self.info.local_ip, *self.other_ips]

    def go(self, info):
        self.info = info

    def get_netinfo(self, **_):
        return self.info

    def route(self):
        return self.info.local_ip, self.info.gateway

    def gateway_mac(self, ip):
        if ip == "26.0.0.1":
            return VPN_MAC  # a virtual adapter always "answers"
        if not self.router_answers:
            return None
        return {"192.168.1.1": ROUTER, "10.124.36.1": SCHOOL_ROUTER}.get(ip)


@pytest.fixture
def buffer():
    with Buffer(":memory:") as b:
        yield b


def runtime(buffer, laptop, net=None, settings=None):
    d = deps(net or Net())
    d.get_netinfo, d.gateway_mac, d.route = laptop.get_netinfo, laptop.gateway_mac, laptop.route
    d.local_ips = laptop.local_ips
    settings = settings or at_home()
    d.load_config = lambda: settings
    return Runtime(settings, buffer, d)


def test_the_router_mac_decides_not_its_ip():
    home = at_home()
    assert homenet.where(home, Network("192.168.1.0/24", "192.168.1.1", ROUTER)) is Where.HOME
    # Another network with the same, very common, addresses is still another network.
    other = Network("192.168.1.0/24", "192.168.1.1", "aa:aa:aa:aa:aa:aa")
    assert homenet.where(home, other) is Where.AWAY
    assert homenet.where(home, Network("192.168.1.0/24", "192.168.1.1", None)) is Where.UNKNOWN
    assert homenet.where(AgentConfig(), other) is Where.UNSET
    typed = AgentConfig(home_gateway_mac="64-F8-8A-00-00-01")  # edited by hand
    assert homenet.where(typed, Network(None, "192.168.1.1", ROUTER)) is Where.HOME
    assert homenet.where(AgentConfig(home_gateway_mac="router"), other) is Where.UNSET


def test_on_another_network_the_agent_measures_nothing(buffer):
    laptop = Laptop()
    laptop.go(SCHOOL)
    rt = runtime(buffer, laptop)
    rt.start()
    assert rt.where is Where.AWAY and not rt.active
    rt.tick()
    rt.daily_port_check()
    assert buffer.count() == 0
    ok, result, error = execute({"type": "scan"}, rt)
    assert not ok and result is None
    assert "isn't on Home's network" in error and "10.124.36.0/22" in error


def test_it_starts_when_the_pc_comes_home_and_stops_when_it_leaves(buffer):
    laptop, net = Laptop(), Net()
    laptop.go(SCHOOL)
    rt = runtime(buffer, laptop, net)
    rt.start()
    laptop.go(INFO)
    assert rt.check_network() is Where.HOME
    rt.tick()
    assert buffer.count() == 2  # gateway + internet samples

    # Leaving: the router stops answering before the PC joins the next network, which looks
    # like an outage from inside. It was the PC that left, so nothing is kept.
    net.internet_up, laptop.router_answers = False, False
    for _ in range(3):
        rt.tick()
    assert buffer.current_outage() is not None
    assert rt.check_network() is Where.HOME  # router silent: keep the last answer
    laptop.router_answers = True
    laptop.go(SCHOOL)
    assert rt.check_network() is Where.AWAY
    assert buffer.current_outage() is None
    # Nothing measured while leaving reaches the site: no failed pings, outage or diagnose
    # (seen Nov 26: "Router not responding" stuck in the app after switching to a hotspot).
    assert [i.kind for i in buffer.peek(100)] == ["sample", "sample"]
    assert all(i.payload["ok"] for i in buffer.peek(100))


@pytest.mark.parametrize("settings", [at_home(), AgentConfig(site_name="Home")])
def test_an_outage_left_open_is_forgotten_if_the_pc_starts_elsewhere(buffer, settings):
    """The laptop was carried away mid-outage and restarted on another network (or one this
    site doesn't know): the outage it left open wasn't the site's, so it doesn't stay open."""
    buffer.open_outage(datetime(2026, 11, 20, 9, 41, tzinfo=UTC), "lan")
    laptop = Laptop()
    laptop.go(SCHOOL)
    rt = runtime(buffer, laptop, settings=settings)
    rt.start()
    assert rt.where in (Where.AWAY, Where.UNSET)
    assert buffer.current_outage() is None and rt.open_outage_id is None
    assert rt.monitor.detector.current is None
    laptop.go(INFO)
    if settings.home_gateway_mac:
        assert rt.check_network() is Where.HOME
        assert buffer.current_outage() is None and buffer.count() == 0


def test_an_outage_left_open_at_home_is_resumed(buffer):
    started = datetime(2026, 11, 20, 9, 41, tzinfo=UTC)
    outage_id = buffer.open_outage(started, "isp")
    rt = runtime(buffer, Laptop())
    rt.start()
    assert rt.where is Where.HOME and rt.open_outage_id == outage_id
    assert rt.monitor.detector.current.started_at == started


def test_a_network_switch_is_noticed_before_the_next_measurement(buffer):
    """On the new network 192.168.1.1 may answer too (a carrier's device, 192 ms through a phone
    hotspot on Nov 26). The changed route is noticed at the next tick, before any ping."""
    laptop = Laptop()
    rt = runtime(buffer, laptop)
    rt.start()
    rt.tick()
    assert buffer.count() == 2
    laptop.go(SCHOOL)  # between the minute checks
    rt.tick()
    assert rt.where is Where.AWAY and buffer.count() == 2  # nothing measured on the hotspot
    laptop.go(INFO)
    rt.check_network()
    rt.tick()
    assert buffer.count() == 4


def test_a_dead_router_at_home_is_still_an_outage(buffer):
    laptop, net = Laptop(), Net()
    rt = runtime(buffer, laptop, net)
    rt.start()
    net.internet_up, laptop.router_answers = False, False
    for _ in range(3):
        rt.tick()
    assert rt.check_network() is Where.HOME and buffer.current_outage() is not None
    assert buffer.count() == 0  # held: it could still be the PC leaving
    # Two minutes on, with still no router, it's the network: everything held is sent.
    rt.held_since -= timedelta(seconds=HOLD_DOUBTFUL_S + 1)
    rt.tick()
    kinds = [i.kind for i in buffer.peek(100)]
    assert kinds.count("sample") == 12 and kinds.count("diagnose") == 1  # 4 ticks x 3 pings


def test_a_provider_outage_isnt_held_because_the_router_answers(buffer):
    laptop, net = Laptop(), Net()
    rt = runtime(buffer, laptop, net)
    rt.start()
    net.internet_up = False
    rt.tick()
    assert buffer.count() == 3 and rt.held_since is None  # router, main, backup target


def test_a_network_recorded_later_by_setup_is_picked_up(buffer):
    laptop = Laptop()
    unset = AgentConfig(site_name="Home")
    rt = runtime(buffer, laptop, settings=unset)
    rt.start()
    assert rt.where is Where.UNSET
    assert "doesn't know Home's network" in execute({"type": "diagnose"}, rt)[2]
    rt.deps.load_config = at_home
    assert rt.check_network() is Where.HOME


@pytest.fixture
def paired_before_1_0_1(tmp_path, monkeypatch):
    monkeypatch.setenv("KINLAN_HOME", str(tmp_path))
    config.save(AgentConfig(agent_id="a-1", site_id="s-1", site_name="Home"))


def answers(reply):
    return lambda _prompt: reply


def test_setup_asks_once_and_records_the_network_on_yes(paired_before_1_0_1):
    here, said = Network("192.168.1.0/24", "192.168.1.1", ROUTER), []
    assert homenet.confirm(answers("no"), said.append, here) is False
    assert config.load().home_gateway_mac is None
    assert homenet.confirm(answers("yes"), said.append, here) is True
    saved = config.load()
    assert (saved.home_gateway_mac, saved.home_network) == (ROUTER, "192.168.1.0/24")
    asked = []
    assert homenet.confirm(asked.append, said.append, here) is True and asked == []  # once


def test_setup_doesnt_guess_without_a_router(paired_before_1_0_1):
    said = []
    assert homenet.confirm(answers("yes"), said.append, Network(None, None, None)) is False
    assert config.load().home_gateway_mac is None and "will wait" in said[-1]


def test_coming_back_to_the_network_wakes_the_uploader(buffer):
    """Nov 29 outage test: the laptop was off Home's network for 14 min, the uploader's backoff
    grew to 5 min, and the backlog waited 81 s after the laptop was back. Now it's woken."""
    laptop, woken = Laptop(), []
    laptop.go(SCHOOL)
    rt = runtime(buffer, laptop)
    rt.on_reconnect = lambda: woken.append(1)
    rt.start()
    assert woken == []
    laptop.go(INFO)
    assert rt.check_network() is Where.HOME and woken == [1]
    rt.check_network()
    assert woken == [1]  # only on the way back, not at every check


def test_a_vpn_taking_the_route_in_an_outage_is_not_leaving(buffer):
    """Nov 29 outage retest: the home router went silent, Windows routed through Radmin VPN,
    and the agent paused Home as if the laptop had left. The Wi-Fi still had its home address."""
    laptop, net = Laptop(), Net()
    rt = runtime(buffer, laptop, net)
    rt.start()
    net.internet_up, laptop.router_answers = False, False
    laptop.go(VPN)
    laptop.other_ips = [INFO.local_ip]  # the Wi-Fi adapter is still on 192.168.1.0/24
    rt.tick()  # the route changed: checked before measuring
    assert rt.where is Where.HOME and rt.active
    for _ in range(2):
        rt.tick()
    assert buffer.current_outage() is not None


def test_leaving_with_a_vpn_up_is_still_leaving(buffer):
    laptop = Laptop()
    rt = runtime(buffer, laptop)
    rt.start()
    laptop.go(SCHOOL)
    laptop.other_ips = ["26.79.195.89"]
    assert rt.check_network() is Where.AWAY


@pytest.mark.parametrize(
    ("routed", "others", "attached"),
    [
        ("26.79.195.89", ["192.168.1.13"], True),  # a VPN took the route; Wi-Fi still home
        ("192.168.1.40", [], False),  # same subnet elsewhere: the router's MAC decides
        ("10.124.37.236", ["26.79.195.89"], False),  # away, VPN up
        (None, ["192.168.1.13"], True),  # no route at all, still on the home subnet
    ],
)
def test_still_attached(routed, others, attached):
    ips = ([routed] if routed else []) + others
    assert homenet.still_attached(at_home(), routed, ips) is attached


def test_still_attached_needs_a_recorded_subnet():
    settings = AgentConfig(site_name="Home", home_gateway_mac=ROUTER)
    assert homenet.still_attached(settings, "26.79.195.89", ["192.168.1.13"]) is False


def test_no_scan_through_a_vpn_route(buffer):
    """Nov 29: the 5-minute scan ran while Radmin VPN had the route, scanned its network as
    Home's, added the laptop's VPN address as a new device and switched the gateway to 26.0.0.1."""
    laptop, net = Laptop(), Net()
    rt = runtime(buffer, laptop, net)
    rt.start()
    net.internet_up, laptop.router_answers = False, False
    laptop.go(VPN)
    laptop.other_ips = [INFO.local_ip]
    rt.tick()
    assert rt.active
    with pytest.raises(NotOnSiteNetwork):
        rt.scan_now()
    ok, result, error = execute({"type": "scan"}, rt)
    assert not ok and result is None and "skipped" in error
    assert rt.monitor.gateway == "192.168.1.1"
    assert "scan" not in [i.kind for i in buffer.peek(100)] + [k for k, _, _ in rt.held]


def test_a_drifted_gateway_is_put_back_at_the_next_check(buffer):
    laptop = Laptop()
    rt = runtime(buffer, laptop)
    rt.start()
    rt.monitor.gateway = "26.0.0.1"  # as an older agent left it
    assert rt.check_network() is Where.HOME
    assert rt.monitor.gateway == "192.168.1.1"


PAIRED_HOTSPOT = "06:b5:cb:3d:4b:83"  # the Infinix's hotspot when the Phone site was paired
LATER_HOTSPOT = "62:4e:31:ef:e4:17"  # the same hotspot in the discovery test, Nov 29


def hotspot_site(cidr="10.48.65.0/24", mac=PAIRED_HOTSPOT) -> AgentConfig:
    return AgentConfig(site_name="Phone", home_gateway_mac=mac, home_network=cidr)


@pytest.mark.parametrize(
    ("mac", "random"),
    [
        (PAIRED_HOTSPOT, True),
        (LATER_HOTSPOT, True),
        (ROUTER, False),  # 64:f8:8a:…, a vendor's router
        ("not a mac", False),
        (None, False),
    ],
)
def test_randomised(mac, random):
    assert homenet.randomised(mac) is random


@pytest.mark.parametrize(
    ("site", "net", "expected"),
    [
        # The hotspot picked a new random MAC on the same subnet: still the site.
        (hotspot_site(), Network("10.48.65.0/24", "10.48.65.69", LATER_HOTSPOT), Where.HOME),
        # Another random-MAC network on another subnet (another phone's hotspot).
        (hotspot_site(), Network("10.185.60.0/24", "10.185.60.210", LATER_HOTSPOT), Where.AWAY),
        # A vendor router on the same subnet as a hotspot site: needs the exact MAC.
        (hotspot_site(), Network("10.48.65.0/24", "10.48.65.1", ROUTER), Where.AWAY),
        # A site behind a vendor router: a guest house on the same addresses is elsewhere.
        (at_home(), Network("192.168.1.0/24", "192.168.1.1", LATER_HOTSPOT), Where.AWAY),
        # An older pairing without the subnet: only the exact MAC.
        (hotspot_site(cidr=None), Network("10.48.65.0/24", "10.48.65.69", LATER_HOTSPOT),
         Where.AWAY),
    ],
)
def test_a_hotspot_with_a_new_random_mac_is_matched_by_its_subnet(site, net, expected):
    assert homenet.where(site, net) is expected


def test_no_web_check_away_from_the_site(buffer):
    laptop = Laptop()
    laptop.go(SCHOOL)
    rt = runtime(buffer, laptop)
    rt.start()
    rt.check_web()
    assert buffer.count() == 0


GUEST_ROUTER = "aa:aa:aa:aa:aa:aa"  # a guest house that also uses 192.168.1.0/24 (Nov 27)


def test_a_network_with_the_same_addresses_says_so_in_plain_words(buffer, caplog):
    laptop = Laptop()
    laptop.gateway_mac = lambda ip: GUEST_ROUTER if ip == "192.168.1.1" else None
    rt = runtime(buffer, laptop)
    with caplog.at_level("DEBUG", logger="kinlan.runner"):
        rt.start()
    assert rt.where is Where.AWAY
    expected = (
        "This PC is on a different network from Home's. It uses the same addresses "
        "(192.168.1.x) but has a different router, so it isn't Home. Waiting until the PC is "
        "back on Home's network."
    )
    assert rt.not_here() == expected
    warnings = [r.getMessage() for r in caplog.records if r.levelname == "WARNING"]
    assert warnings == [expected]
    debug = [r.getMessage() for r in caplog.records if r.levelname == "DEBUG"]
    assert any(GUEST_ROUTER in line and ROUTER in line for line in debug)
    assert not any(GUEST_ROUTER in line for line in warnings)


def test_another_subnet_names_each_subnet_once(buffer, caplog):
    laptop = Laptop()
    laptop.go(SCHOOL)
    rt = runtime(buffer, laptop)
    with caplog.at_level("WARNING", logger="kinlan.runner"):
        rt.start()
    (warning,) = [r.getMessage() for r in caplog.records if r.levelname == "WARNING"]
    assert warning == (
        "The agent's PC isn't on Home's network right now (it's on 10.124.36.0/22). "
        "Home's is 192.168.1.0/24. Waiting."
    )
    assert ROUTER not in warning


@pytest.mark.parametrize(
    ("cidr", "shown"),
    [("192.168.1.0/24", "192.168.1.x"), ("172.16.0.0/16", "172.16.x.x"), ("10.0.0.0/8", "10.x.x.x"),
     ("10.124.36.0/22", "10.124.36.0 to 10.124.39.255"), ("nonsense", "nonsense")],
)
def test_address_ranges_read_like_people_write_them(cidr, shown):
    assert homenet.address_range(cidr) == shown
