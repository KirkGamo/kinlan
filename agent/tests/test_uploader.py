"""The uploader: nothing lost, resend-safe batches, backoff, and the server's refusals."""

import gzip
import json
import threading
import time

import httpx
import pytest

from kinlan_agent.buffer import Buffer
from kinlan_agent.uploader import (
    INFLIGHT_KEY,
    LAST_UPLOAD_KEY,
    Outcome,
    Uploader,
    build_payload,
    nap,
)

API = "https://api.example"


class FakeServer:
    """Records batches; answers with the queued status codes (then 200)."""

    def __init__(self, *statuses: int | Exception):
        self.statuses = list(statuses)
        self.batches: list[dict] = []

    def handler(self, request: httpx.Request) -> httpx.Response:
        assert request.headers["authorization"] == "Bearer secret-token"
        assert request.headers["content-encoding"] == "gzip"
        body = json.loads(gzip.decompress(request.content))
        self.batches.append(body)
        status = self.statuses.pop(0) if self.statuses else 200
        if isinstance(status, Exception):
            raise status
        if status >= 400:
            return httpx.Response(
                status, json={"error": {"code": "x", "message": f"nope {status}"}}
            )
        return httpx.Response(status, json={"status": "stored"})


@pytest.fixture
def buffer():
    with Buffer(":memory:") as b:
        yield b


def uploader(buffer, server, **kw) -> Uploader:
    client = httpx.Client(transport=httpx.MockTransport(server.handler))
    return Uploader(buffer, API, "secret-token", client=client, **kw)


def sample(i: int) -> dict:
    return {
        "ts": f"2026-11-20T10:00:{i:02d}Z",
        "target": "internet",
        "ip": "8.8.8.8",
        "rtt_ms": 20.0,
        "ok": True,
    }


def test_an_empty_outbox_sends_nothing(buffer):
    server = FakeServer()
    assert uploader(buffer, server).send_once() is Outcome.EMPTY
    assert server.batches == []


def test_accepted_batches_leave_the_outbox(buffer):
    buffer.add_many("sample", [sample(i) for i in range(3)])
    server = FakeServer()
    up = uploader(buffer, server)
    assert up.send_once() is Outcome.SENT
    assert buffer.count() == 0 and buffer.get_meta(INFLIGHT_KEY) is None
    assert len(server.batches[0]["samples"]) == 3 and buffer.get_meta(LAST_UPLOAD_KEY)


def test_a_failed_send_is_retried_with_the_same_batch_id_and_rows(buffer):
    buffer.add_many("sample", [sample(i) for i in range(3)])
    server = FakeServer(httpx.ConnectError("offline"))
    up = uploader(buffer, server)
    assert up.send_once() is Outcome.RETRY and buffer.count() == 3
    buffer.add("sample", sample(9))  # new data arrives while offline
    assert up.send_once() is Outcome.SENT
    first, second = server.batches
    assert first["batch_id"] == second["batch_id"] and len(second["samples"]) == 3
    assert buffer.count() == 1  # the newer row waits for the next batch


def test_the_in_flight_batch_survives_a_restart(tmp_path):
    path = tmp_path / "buffer.db"
    with Buffer(path) as b:
        b.add_many("sample", [sample(i) for i in range(2)])
        uploader(b, FakeServer(httpx.ReadTimeout("slow"))).send_once()
        batch_id = b.get_meta(INFLIGHT_KEY).split()[0]
    with Buffer(path) as b:
        server = FakeServer()
        uploader(b, server).send_once()
    assert server.batches[0]["batch_id"] == batch_id


def test_server_errors_back_off_exponentially(buffer):
    buffer.add("sample", sample(0))
    up = uploader(buffer, FakeServer(503, 503, 503))
    waits = []
    for _ in range(3):
        assert up.send_once() is Outcome.RETRY
        waits.append(up.backoff_s())
    assert 1.6 <= waits[0] <= 2.4 and 6.4 <= waits[2] <= 9.6
    up.failures = 50
    assert up.backoff_s() <= 300 * 1.2


def test_an_unpaired_or_outdated_agent_stops_uploading(buffer):
    buffer.add("sample", sample(0))
    up = uploader(buffer, FakeServer(401))
    assert up.send_once() is Outcome.STOP and buffer.count() == 1
    assert up.stopped_reason == "nope 401"


def test_rows_the_server_will_never_accept_are_dropped_so_the_outbox_cannot_jam(buffer):
    buffer.add("sample", sample(0))
    up = uploader(buffer, FakeServer(400))
    assert up.send_once() is Outcome.SENT and buffer.count() == 0


@pytest.mark.parametrize("status", [403, 404, 408, 409])
def test_other_client_errors_keep_every_row_and_back_off(buffer, status):
    """A proxy's 403 or a 404 from a wrong address says nothing about the rows themselves."""
    buffer.add_many("sample", [sample(i) for i in range(5)])
    server = FakeServer(status, status)
    up = uploader(buffer, server)
    assert up.send_once() is Outcome.RETRY and up.send_once() is Outcome.RETRY
    assert buffer.count() == 5 and up.failures == 2
    assert server.batches[0]["batch_id"] == server.batches[1]["batch_id"]
    assert up.send_once() is Outcome.SENT and buffer.count() == 0


class RejectsOneRow(FakeServer):
    """Answers 422 to any batch holding the sample with the given second."""

    def __init__(self, bad: int):
        super().__init__()
        self.bad = f"2026-11-20T10:00:{bad:02d}Z"

    def handler(self, request: httpx.Request) -> httpx.Response:
        body = json.loads(gzip.decompress(request.content))
        self.batches.append(body)
        if any(s["ts"] == self.bad for s in body["samples"]):
            return httpx.Response(422, json={"error": {"code": "x", "message": "bad row"}})
        return httpx.Response(200, json={"status": "stored"})


def test_a_rejected_batch_is_split_until_only_the_bad_row_is_dropped(buffer):
    buffer.add_many("sample", [sample(i) for i in range(8)])
    server = RejectsOneRow(bad=5)
    up = uploader(buffer, server, batch_size=8)
    for _ in range(20):
        if up.send_once() is Outcome.EMPTY:
            break
    accepted = [
        s["ts"]
        for b in server.batches
        if all(x["ts"] != server.bad for x in b["samples"])
        for s in b["samples"]
    ]
    assert buffer.count() == 0 and up.failures == 0
    assert sorted(accepted) == [sample(i)["ts"] for i in range(8) if i != 5]
    assert server.batches[-2]["samples"] == [sample(5)]  # rejected alone, then dropped
    assert up.batch_size == 8  # full batches again once the bad row is gone


def test_a_rejected_single_row_is_dropped_and_full_batches_resume(buffer):
    buffer.add_many("sample", [sample(i) for i in range(4)])
    up = uploader(buffer, RejectsOneRow(bad=0), batch_size=4)
    assert up.send_once() is Outcome.RETRY and up.batch_size == 2
    assert up.send_once() is Outcome.RETRY and up.batch_size == 1
    assert up.send_once() is Outcome.SENT and buffer.count() == 3  # only the bad row went
    assert up.batch_size == 4
    assert up.send_once() is Outcome.SENT and buffer.count() == 0


def test_run_survives_an_unexpected_error_and_backs_off(buffer):
    buffer.add("sample", sample(0))
    up = uploader(buffer, FakeServer())
    stop = threading.Event()
    calls, original = [], up.send_once

    def flaky():
        calls.append(time.monotonic())
        if len(calls) == 1:
            raise ValueError("bad JSON")
        outcome = original()
        stop.set()
        return outcome

    up.send_once = flaky
    up.backoff_s = lambda: 0.05
    worker = threading.Thread(target=up.run, args=(stop, 60.0))
    worker.start()
    worker.join(5)
    assert not worker.is_alive() and len(calls) == 2 and buffer.count() == 0
    assert calls[1] - calls[0] >= 0.04  # it waited instead of spinning


def test_too_large_batches_are_split(buffer):
    buffer.add_many("sample", [sample(i) for i in range(8)])
    server = FakeServer(413)
    up = uploader(buffer, server, batch_size=8)
    assert up.send_once() is Outcome.RETRY
    assert up.send_once() is Outcome.SENT
    assert len(server.batches[1]["samples"]) == 4 and buffer.count() == 4


def test_a_single_item_too_large_is_dropped_so_the_outbox_cant_jam(buffer):
    buffer.add_many("sample", [sample(0)])
    up = uploader(buffer, FakeServer(413), batch_size=1)
    assert up.send_once() is Outcome.SENT
    assert buffer.count() == 0


def test_payload_groups_outbox_kinds():
    from kinlan_agent.uploader import Batch

    rows = [
        type("Row", (), {"id": 1, "kind": "sample", "payload": sample(0)})(),
        type(
            "Row",
            (),
            {
                "id": 2,
                "kind": "scan",
                "payload": {
                    "netinfo": {
                        "local_ip": "192.168.1.13",
                        "cidr": "192.168.1.0/24",
                        "gateway": "192.168.1.1",
                    },
                    "devices": [{"mac": "64:f8:8a:00:00:01", "ip": "192.168.1.1"}],
                },
            },
        )(),
        type(
            "Row",
            (),
            {
                "id": 3,
                "kind": "outage",
                "payload": {
                    "started_at": "2026-11-20T09:41:00Z",
                    "ended_at": "2026-11-20T09:48:00Z",
                    "cause": "isp",
                },
            },
        )(),
        type("Row", (), {"id": 4, "kind": "mystery", "payload": {}})(),
    ]
    payload = build_payload(Batch("b-1", rows), version="0.1.0")
    assert payload["batch_id"] == "b-1" and payload["agent_version"] == "0.1.0"
    assert len(payload["samples"]) == 1 and len(payload["devices"]) == 1
    assert payload["netinfo"]["gateway"] == "192.168.1.1" and len(payload["outages"]) == 1


def test_payload_carries_diagnoses_and_the_scan_interval():
    from kinlan_agent.uploader import Batch

    run = {"finished_at": "2026-11-20T09:42:00Z", "result": {"root_cause_step": 4}}
    rows = [type("Row", (), {"id": 1, "kind": "diagnose", "payload": run})()]
    payload = build_payload(Batch("b-2", rows), version="0.1.0", scan_interval_s=300)
    assert payload["diagnoses"] == [run] and payload["scan_interval_s"] == 300
    assert "scan_interval_s" not in build_payload(Batch("b-3", rows), version="0.1.0")


def test_payload_carries_the_newest_security_check_of_each_kind():
    from kinlan_agent.uploader import Batch

    def check(i, kind, ok, day):
        payload = {"kind": kind, "ok": ok, "detail": {}, "checked_at": f"2026-12-0{day}T03:00:00Z"}
        return type("Row", (), {"id": i, "kind": "security_check", "payload": payload})()

    rows = [check(1, "upnp", False, 1), check(2, "dns", True, 1), check(3, "upnp", True, 2)]
    payload = build_payload(Batch("b-4", rows), version="1.4.0")
    by_kind = {c["kind"]: c for c in payload["security_checks"]}
    assert len(payload["security_checks"]) == 2
    assert by_kind["upnp"]["ok"] is True and by_kind["upnp"]["checked_at"].startswith("2026-12-02")
    # Without any, the field is left out, as older agents send it.
    other = [type("Row", (), {"id": 9, "kind": "mystery", "payload": {}})()]
    assert "security_checks" not in build_payload(Batch("b-5", other))


def test_run_drains_a_backlog_then_waits(buffer):
    buffer.add_many("sample", [sample(i) for i in range(5)])
    server = FakeServer()
    up = uploader(buffer, server, batch_size=2)
    stop = threading.Event()
    original = up.send_once

    def send_and_stop_when_empty():
        outcome = original()
        if outcome is Outcome.EMPTY:
            stop.set()
        return outcome

    up.send_once = send_and_stop_when_empty
    up.run(stop, interval_s=0.01)
    assert [len(b["samples"]) for b in server.batches] == [2, 2, 1] and buffer.count() == 0


def test_waking_ends_a_long_backoff_at_once(buffer):
    """After a long outage the backoff is minutes long; the network coming back cuts it short."""
    buffer.add("sample", sample(0))
    server = FakeServer(httpx.ConnectError("no network"))
    up = uploader(buffer, server)
    up.failures = 9  # about 5 minutes of backoff after the next failure
    stop = threading.Event()
    worker = threading.Thread(target=up.run, args=(stop, 60.0))
    worker.start()
    try:
        deadline = time.monotonic() + 5
        while len(server.batches) < 1 and time.monotonic() < deadline:
            time.sleep(0.01)
        assert up.backoff_s() > 200  # it is now asleep for minutes
        started = time.monotonic()
        up.wake()
        while buffer.count() and time.monotonic() - started < 5:
            time.sleep(0.01)
        assert buffer.count() == 0 and time.monotonic() - started < 2
        assert up.failures == 0
    finally:
        stop.set()
        worker.join(5)


def test_nap_reports_whether_it_was_woken():
    stop, wake = threading.Event(), threading.Event()
    assert nap(stop, wake, 0.01) is False
    wake.set()
    assert nap(stop, wake, 60) is True and not wake.is_set()
    stop.set()
    assert nap(stop, wake, 60) is False
