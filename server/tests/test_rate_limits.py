"""Rate limits and the ingest size cap (technical plan, Section 7; issue #93). Limits are off in
the test environment; each test here switches them on with fresh counters."""

import gzip
import json

import pytest

from app.ratelimit import limiter
from tests.agent_fixtures import batch, pair, sample

API = "/api/v1"


@pytest.fixture
def limits_on():
    """Listed last in a test's arguments, so sign-ups and pairing in other fixtures don't count."""
    limiter.reset()
    limiter.enabled = True
    yield
    limiter.enabled = False
    limiter.reset()


def assert_rate_limited(r):
    assert r.status_code == 429, r.text
    message = "Too many requests. Wait a minute and try again."
    assert r.json() == {"error": {"code": "rate_limited", "message": message}}
    assert r.headers["retry-after"] == "60"


def test_ingest_allows_30_batches_a_minute_per_agent(client, ana, home, agent, limits_on):
    for _ in range(30):
        r = client.post(f"{API}/agent/ingest", json=batch(samples=[sample(0)]), headers=agent["h"])
        assert r.status_code == 200, r.text
    assert_rate_limited(
        client.post(f"{API}/agent/ingest", json=batch(samples=[sample(0)]), headers=agent["h"])
    )


def test_the_ingest_limit_is_per_agent_not_per_ip(client, ana, home, agent, limits_on):
    """Every agent in these tests shares the test client's address."""
    office = client.post(f"{API}/circles", json={"name": "Office"}, headers=ana.h).json()
    lab = client.post(f"{API}/circles/{office['id']}/sites", json={"name": "Lab"}, headers=ana.h)
    other = {"Authorization": f"Bearer {pair(client, ana, lab.json()['id'])['agent_token']}"}
    for _ in range(30):
        client.post(f"{API}/agent/ingest", json=batch(samples=[sample(0)]), headers=agent["h"])
    r = client.post(f"{API}/agent/ingest", json=batch(samples=[sample(0)]), headers=other)
    assert r.status_code == 200, r.text


def test_people_get_120_requests_a_minute_on_other_routes(client, ana, jun, limits_on):
    for _ in range(120):
        assert client.get(f"{API}/me", headers=ana.h).status_code == 200
    assert_rate_limited(client.get(f"{API}/me", headers=ana.h))
    # Counted per person, not per address: Jun, on the same address, is unaffected.
    assert client.get(f"{API}/me", headers=jun.h).status_code == 200


def test_a_429_still_carries_cors_headers_for_the_web_app(client, ana, limits_on):
    origin = {"Origin": "http://localhost:8081"}
    for _ in range(120):
        client.get(f"{API}/me", headers={**ana.h, **origin})
    r = client.get(f"{API}/me", headers={**ana.h, **origin})
    assert r.status_code == 429
    assert r.headers["access-control-allow-origin"] == "http://localhost:8081"


def test_the_health_check_is_never_limited(client, limits_on):
    for _ in range(130):
        assert client.get("/healthz").status_code == 200


def test_ingest_bodies_are_capped_at_1_mb_after_decompression(client, agent, limits_on):
    # 1.1 MB of JSON that gzips to a few KB: the cap applies to what it unpacks to.
    body = batch(samples=[sample(0)], padding="x" * (1100 * 1024))
    raw = gzip.compress(json.dumps(body).encode())
    assert len(raw) < 20 * 1024
    r = client.post(
        f"{API}/agent/ingest",
        content=raw,
        headers={**agent["h"], "Content-Encoding": "gzip", "Content-Type": "application/json"},
    )
    assert r.status_code == 413
    assert r.json()["error"]["code"] == "body_too_large"


# ---------------------------------------------------------------- routes without a sign-in

WRONG_LOGIN = {"email": "nobody@example.com", "password": "not the password"}


def _pair_body(code: str) -> dict:
    return {"code": code, "hostname": "DESKTOP-01", "os": "Windows 11", "agent_version": "0.1.0"}


@pytest.fixture
def behind_render(monkeypatch):
    """As on Render: one proxy appends the caller's address to X-Forwarded-For."""
    from app.config import get_settings

    monkeypatch.setattr(get_settings(), "trusted_proxy_hops", 1)


def test_made_up_bearer_tokens_dont_get_their_own_sign_in_budget(client, limits_on):
    for i in range(10):
        r = client.post(
            f"{API}/auth/login", json=WRONG_LOGIN, headers={"Authorization": f"Bearer made-up-{i}"}
        )
        assert r.status_code == 401, r.text
    assert_rate_limited(
        client.post(f"{API}/auth/login", json=WRONG_LOGIN, headers={"Authorization": "Bearer x"})
    )


def test_a_forged_forwarded_address_doesnt_get_its_own_budget(client, behind_render, limits_on):
    """The caller writes the left of X-Forwarded-For; Render appends the real address."""
    def login(forged: str, real: str = "198.51.100.7"):
        headers = {"X-Forwarded-For": f"{forged}, {real}"}
        return client.post(f"{API}/auth/login", json=WRONG_LOGIN, headers=headers)

    for i in range(10):
        assert login(f"203.0.113.{i}").status_code == 401
    assert_rate_limited(login("203.0.113.99"))
    # Someone else (another real address) still signs in.
    assert login("203.0.113.1", real="198.51.100.8").status_code == 401


def test_made_up_bearer_tokens_dont_get_their_own_pairing_budget(client, limits_on):
    for i in range(10):
        r = client.post(
            f"{API}/agent/pair",
            json=_pair_body("000000"),
            headers={"Authorization": f"Bearer made-up-{i}"},
        )
        assert r.status_code == 404, r.text
    assert_rate_limited(client.post(f"{API}/agent/pair", json=_pair_body("000000")))


def test_wrong_pairing_codes_are_capped_across_every_address(
    client, ana, home, behind_render, limits_on
):
    """60 wrong codes a minute from anywhere, so guessing a live 6-digit code stays hopeless
    however many addresses an attacker has. Pairing then waits a minute for everyone."""
    code = client.post(f"{API}/sites/{home['id']}/pairing-code", headers=ana.h).json()["code"]
    wrong = "000000" if code != "000000" else "000001"
    for i in range(60):
        r = client.post(
            f"{API}/agent/pair",
            json=_pair_body(wrong),
            headers={"X-Forwarded-For": f"198.51.100.{i}"},
        )
        assert r.status_code == 404, r.text
    r = client.post(
        f"{API}/agent/pair", json=_pair_body(code), headers={"X-Forwarded-For": "192.0.2.1"}
    )
    assert r.status_code == 429
    assert r.json()["error"]["code"] == "pairing_busy"
