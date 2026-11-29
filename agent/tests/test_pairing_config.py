"""Config file, token storage, `pair` and `status`."""

import sys

import httpx
import pytest

from kinlan_agent import __version__, config, pairing, tokenstore


@pytest.fixture(autouse=True)
def home(tmp_path, monkeypatch):
    monkeypatch.setenv("KINLAN_HOME", str(tmp_path))
    return tmp_path


# ---------------------------------------------------------------- config


def test_missing_config_gives_defaults():
    settings = config.load()
    assert settings.api_url == config.DEFAULT_API_URL and not settings.paired
    assert settings.monitor_interval_s == 10 and settings.upload_interval_s == 30


def test_config_round_trips(home):
    settings = config.AgentConfig(
        api_url="http://127.0.0.1:8000", agent_id="a-1", site_name='Lola "L"'
    )
    config.save(settings)
    assert config.load() == settings
    assert (home / "config.toml").read_text(encoding="utf-8").startswith("# KinLAN Agent settings")


def test_bad_values_fall_back_to_defaults_without_crashing(home):
    (home / "config.toml").write_text(
        'monitor_interval_s = -5\nlog_level = "DEBUG"\nsurprise = 1\n', encoding="utf-8"
    )
    settings = config.load()
    assert settings.monitor_interval_s == 10 and settings.log_level == "DEBUG"


def test_a_broken_config_file_gives_defaults_and_status_explains(home):
    (home / "config.toml").write_text('agent_id = "a"\nagent_id = "b"\n', encoding="utf-8")
    assert config.load() == config.AgentConfig()
    assert "can't be read" in config.read_error()
    said = []
    assert pairing.status(say=said.append) == 1 and "can't be read" in said[0]


# ---------------------------------------------------------------- token


def test_token_round_trip_and_is_not_stored_in_plain_text(home):
    tokenstore.save_token("super-secret-agent-token")
    assert tokenstore.load_token() == "super-secret-agent-token"
    if sys.platform == "win32":  # DPAPI-encrypted
        assert b"super-secret-agent-token" not in (home / "agent.token").read_bytes()


def test_a_damaged_token_reads_as_missing(home):
    (home / "agent.token").write_bytes(b"\x00garbage")
    if sys.platform == "win32":
        assert tokenstore.load_token() is None
    tokenstore.delete_token()
    assert tokenstore.load_token() is None


# ---------------------------------------------------------------- pair


def fake_server(status=200, body=None):
    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["url"] = str(request.url)
        seen["json"] = __import__("json").loads(request.content)
        return httpx.Response(
            status,
            json=body
            or {
                "agent_id": "agent-1",
                "agent_token": "tok-123",
                "site_id": "site-1",
                "site_name": "Home",
            },
        )

    return httpx.Client(transport=httpx.MockTransport(handler)), seen


class FakeInfo:
    network = "192.168.1.0/24"
    gateway = "192.168.1.1"


def router_mac(ip):
    return "64-F8-8A-00-00-01" if ip == "192.168.1.1" else None


def answers(*replies):
    it = iter(replies)
    return lambda _prompt: next(it)


def test_pair_asks_consent_then_saves_token_and_settings():
    client, seen = fake_server()
    said = []
    code = pairing.pair(
        "http://127.0.0.1:8000",
        ask=answers("yes", "482 913"),
        say=said.append,
        client=client,
        get_netinfo=lambda: FakeInfo(),
        resolve=router_mac,
    )
    assert code == 0
    assert seen["url"] == "http://127.0.0.1:8000/api/v1/agent/pair"
    assert seen["json"]["code"] == "482913" and seen["json"]["network_cidr"] == "192.168.1.0/24"
    assert tokenstore.load_token() == "tok-123"
    settings = config.load()
    assert (settings.agent_id, settings.site_name, settings.api_url) == (
        "agent-1",
        "Home",
        "http://127.0.0.1:8000",
    )
    assert "Only monitor networks you own" in said[0] and said[-1] == 'Paired with "Home".'
    assert pairing.last_site == "Home"
    # pairing happens on the site's network, so it's recorded as the one to monitor
    assert (settings.home_gateway_mac, settings.home_network) == (
        "64:f8:8a:00:00:01",
        "192.168.1.0/24",
    )


def test_without_consent_nothing_is_sent():
    client, seen = fake_server()
    said = []
    assert pairing.pair("http://x", ask=answers("no", "no"), say=said.append, client=client) == 1
    assert seen == {} and tokenstore.load_token() is None


def test_consent_accepts_y_and_asks_once_more_on_anything_else():
    client, seen = fake_server()
    prompts = []

    def ask(prompt):
        prompts.append(prompt)
        return {0: "sure", 1: "Y"}.get(len(prompts) - 1, "123456")

    code = pairing.pair(
        "http://x", ask=ask, say=lambda _: None, client=client,
        get_netinfo=lambda: FakeInfo(), resolve=router_mac,
    )
    assert code == 0 and seen["json"]["code"] == "123456"
    assert prompts[1] == "Type yes to agree, or close this window to stop. "


@pytest.mark.parametrize(
    ("typed", "code"),
    [("123456", "123456"), ("123 456", "123456"), ("123-456", "123456"), (" 12-34 56 ", "123456"),
     ("12345", None), ("12ab56", None), ("", None), (None, None)],
)
def test_codes_may_be_typed_with_spaces_or_dashes(typed, code):
    assert pairing.normalize_code(typed) == code


def test_a_mistyped_code_is_asked_again():
    client, seen = fake_server()
    prompts = []
    replies = iter(["yes", "12345", "482-913"])

    def ask(prompt):
        prompts.append(prompt)
        return next(replies)

    code = pairing.pair(
        "http://x", ask=ask, say=lambda _: None, client=client,
        get_netinfo=lambda: FakeInfo(), resolve=router_mac,
    )
    assert code == 0 and seen["json"]["code"] == "482913"
    assert prompts[-1] == pairing.RETRY_CODE


WRONG = {"error": {"code": "pairing_code_invalid", "message": "That code is wrong or expired."}}


def test_a_code_the_server_rejects_is_asked_again_up_to_three_times():
    sent = []

    def handler(request):
        sent.append(request)
        return httpx.Response(404, json=WRONG)

    said, prompts = [], []

    def ask(prompt):
        prompts.append(prompt)
        return "yes" if len(prompts) == 1 else "222222"

    code = pairing.pair(
        "http://x", code="111111", ask=ask, say=said.append,
        client=httpx.Client(transport=httpx.MockTransport(handler)),
        get_netinfo=lambda: FakeInfo(), resolve=router_mac,
    )
    assert code == 1 and len(sent) == 3
    assert prompts[1:] == [pairing.RETRY_CODE, pairing.RETRY_CODE]
    assert said[-1] == "Pairing failed: That code is wrong or expired."


def test_a_rejected_code_then_a_good_one_pairs():
    replies = iter([httpx.Response(404, json=WRONG), None])

    def handler(request):
        reply = next(replies)
        return reply or httpx.Response(200, json={
            "agent_id": "a", "agent_token": "t", "site_id": "s", "site_name": "Home"})

    code = pairing.pair(
        "http://x", ask=answers("yes", "111111", "222 222"), say=lambda _: None,
        client=httpx.Client(transport=httpx.MockTransport(handler)),
        get_netinfo=lambda: FakeInfo(), resolve=router_mac,
    )
    assert code == 0 and config.load().site_name == "Home"


def test_other_server_errors_are_not_retried():
    def handler(request):
        error = {"code": "rate_limited", "message": "Slow down."}
        return httpx.Response(429, json={"error": error})

    said = []
    code = pairing.pair(
        "http://x", code="111111", ask=answers("yes"), say=said.append,
        client=httpx.Client(transport=httpx.MockTransport(handler)),
        get_netinfo=lambda: FakeInfo(), resolve=router_mac,
    )
    assert code == 1 and said[-1] == "Pairing failed: Slow down."


def test_codes_must_be_six_digits():
    said = []
    assert pairing.pair(
        "http://x", code="12ab", ask=answers("yes", "1", "2"), say=said.append
    ) == 1
    assert said[-1] == "A pairing code is 6 digits. " + pairing.MAKE_CODE
    assert pairing.MAKE_CODE == "Open the site in the app and tap Pair the agent."


def test_a_slow_server_is_tried_once_more():
    calls = []

    def handler(request):
        calls.append(request)
        if len(calls) == 1:
            raise httpx.ReadTimeout("timed out", request=request)
        return httpx.Response(200, json={
            "agent_id": "a", "agent_token": "t", "site_id": "s", "site_name": "Home"})

    said = []
    code = pairing.pair(
        "http://x", code="123456", ask=answers("yes"), say=said.append,
        client=httpx.Client(transport=httpx.MockTransport(handler)),
        get_netinfo=lambda: FakeInfo(), resolve=router_mac,
    )
    assert code == 0 and len(calls) == 2
    assert "The KinLAN server is starting up. Trying again\u2026" in said


def test_an_unreachable_server_is_explained_without_the_raw_error(caplog):
    def handler(request):
        raise httpx.ConnectError("[WinError 10061] refused", request=request)

    said = []
    code = pairing.pair(
        "http://x", code="123456", ask=answers("yes"), say=said.append,
        client=httpx.Client(transport=httpx.MockTransport(handler)),
        get_netinfo=lambda: FakeInfo(), resolve=router_mac,
    )
    assert code == 1 and said[-1] == pairing.UNREACHABLE
    assert not any("10061" in line for line in said)
    assert "10061" in caplog.text


def test_the_pairing_request_waits_a_minute():
    assert pairing.TIMEOUT_S == 60


def test_the_done_message_names_the_site_without_a_subnet():
    message = pairing.done_message("Home")
    assert message == (
        "Done. This PC is now watching Home's network. Go back to the app: Home shows its "
        "lights within a minute. You can close this window."
    )
    assert "/" not in message


def test_status_before_and_after_pairing():
    said = []
    assert pairing.status(say=said.append) == 1 and "Not paired" in said[0]
    config.save(config.AgentConfig(agent_id="agent-1", site_id="s", site_name="Home"))
    tokenstore.save_token("tok")
    said.clear()
    assert pairing.status(say=said.append) == 0
    assert any("Home" in line for line in said) and any("never" in line for line in said)
    assert f"Version:      {__version__}" in said


def test_status_from_a_normal_terminal_explains_the_locked_buffer(monkeypatch):
    """The data folder is writable by administrators only, so SQLite may refuse to open the
    buffer from a terminal that isn't elevated. Status says so instead of crashing."""
    import sqlite3

    config.save(config.AgentConfig(agent_id="agent-1", site_id="s", site_name="Home"))
    tokenstore.save_token("tok")

    def locked(*_args, **_kwargs):
        raise sqlite3.OperationalError("unable to open database file")

    monkeypatch.setattr(pairing, "Buffer", locked)
    said = []
    assert pairing.status(say=said.append) == 0
    assert "Waiting:      readable from an administrator terminal" in said
