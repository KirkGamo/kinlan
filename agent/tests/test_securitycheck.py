"""Router checks for the Security Checkup, against fakes (never the real router or resolver)."""

from datetime import UTC, datetime

import pytest

from kinlan_agent import securitycheck as sc

GATEWAY = "192.168.1.1"
NOW = datetime(2026, 12, 2, 3, 0, tzinfo=UTC)


def clock():
    return NOW


def replies(*senders):
    def search(st, wait_s, local_ip):
        assert st == sc.IGD and wait_s == 2.0
        return [
            (ip, {"server": "Linux UPnP/1.0", "location": f"http://{ip}:1900/igd.xml"})
            for ip in senders
        ]

    return search


def test_upnp_on_when_the_router_answers():
    result = sc.upnp(GATEWAY, search=replies("192.168.1.20", GATEWAY), now=clock)
    assert result == {
        "kind": "upnp",
        "ok": False,
        "detail": {"server": "Linux UPnP/1.0", "location": "http://192.168.1.1:1900/igd.xml"},
        "checked_at": "2026-12-02T03:00:00Z",
    }


def test_upnp_fine_when_only_another_host_answers():
    result = sc.upnp(GATEWAY, search=replies("192.168.1.20"), now=clock)
    assert result["ok"] is True and result["detail"] == {}


def test_upnp_fine_when_nothing_answers():
    assert sc.upnp(GATEWAY, search=replies(), now=clock)["ok"] is True


def test_ssdp_replies_are_parsed():
    headers = sc._parse_ssdp(
        b"HTTP/1.1 200 OK\r\nSERVER: ZTE UPnP/1.0\r\nLocation: http://192.168.1.1:52869/g.xml\r\n\r\n"
    )
    assert headers == {"server": "ZTE UPnP/1.0", "location": "http://192.168.1.1:52869/g.xml"}


def http(answer):
    def get(ip, port, timeout):
        assert (ip, port, timeout) == (GATEWAY, 80, 3.0)
        return answer

    return get


@pytest.mark.parametrize(
    ("answer", "ok", "detail"),
    [
        ((200, None), False, {"status": 200}),
        ((401, None), False, {"status": 401}),
        ((301, "https://192.168.1.1/"), True, {"redirect": "https://192.168.1.1/"}),
        ((302, "http://192.168.1.1/login"), False, {"status": 302}),
        (None, True, {"port80": "closed"}),
    ],
)
def test_admin_http(answer, ok, detail):
    result = sc.admin_http(GATEWAY, get=http(answer), now=clock)
    assert (result["kind"], result["ok"], result["detail"]) == ("admin_http", ok, detail)


def resolver(answers):
    def resolve(name):
        got = answers[name]
        if isinstance(got, Exception):
            raise got
        return got

    return resolve


def test_dns_match_including_ipv6():
    result = sc.dns(
        resolver(
            {
                "one.one.one.one": ["1.1.1.1", "1.0.0.1", "2606:4700:4700:0::1111"],
                "dns.google": ["8.8.8.8"],
            }
        ),
        now=clock,
    )
    assert result["ok"] is True
    assert result["detail"]["answers"]["dns.google"] == ["8.8.8.8"]


def test_dns_mismatch_names_the_lookup():
    result = sc.dns(
        resolver({"one.one.one.one": ["1.1.1.1"], "dns.google": ["8.8.8.8", "203.0.113.7"]}),
        now=clock,
    )
    assert result["ok"] is False
    assert result["detail"] == {"name": "dns.google", "got": ["203.0.113.7", "8.8.8.8"]}


def test_dns_failure_is_not_a_hijack():
    fail = OSError("getaddrinfo failed")
    result = sc.dns(resolver({"one.one.one.one": fail, "dns.google": fail}), now=clock)
    assert result["ok"] is True and result["detail"] == {"unreachable": True}


def test_run_all_leaves_out_a_check_that_cannot_run():
    def broken(st, wait_s, local_ip):
        raise OSError("no multicast route")

    results = sc.run_all(
        GATEWAY,
        search=broken,
        get=http(None),
        resolve=resolver({"one.one.one.one": ["1.1.1.1"], "dns.google": ["8.8.4.4"]}),
        now=clock,
    )
    assert [r["kind"] for r in results] == ["admin_http", "dns"]


def test_run_all_without_a_gateway_only_checks_dns():
    results = sc.run_all(
        None,
        search=replies(),
        get=http(None),
        resolve=resolver({"one.one.one.one": ["1.1.1.1"], "dns.google": ["8.8.8.8"]}),
        now=clock,
    )
    assert [r["kind"] for r in results] == ["dns"]
