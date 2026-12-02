"""The Security Checkup (plan 2026-12-01-actionable-security): router checks from ingest and from
"Check again", ticks, reported devices, the guided block, the health deductions and isolation."""

import uuid
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest
from sqlalchemy import select

from app import checkup, push
from app.db import get_session_factory
from app.models import Alert, CheckupKey, CheckupTick, Device, SecurityCheck, Site
from tests.agent_fixtures import PC, PHONE, ROUTER, batch, iso, scan

API = "/api/v1"
STANDING = ["ports", "devices_reviewed", "upnp", "admin_http", "dns",
            "admin_password", "wifi_encryption", "wps", "firmware"]


def join(client, owner, circle_id, person, role="viewer"):
    code = client.post(
        f"{API}/circles/{circle_id}/invites", json={"role": role}, headers=owner.h
    ).json()["code"]
    assert client.post(f"{API}/invites/accept", json={"code": code}, headers=person.h).is_success


def ingest(client, agent, **parts):
    r = client.post(f"{API}/agent/ingest", json=batch(**parts), headers=agent["h"])
    assert r.status_code == 200, r.text
    return r.json()


def seeded(client, agent):
    """Baseline: router and PC. Later: a phone joins (new, needs review)."""
    ingest(client, agent, netinfo={"gateway": "192.168.1.1"}, devices=scan(ROUTER, PC))
    ingest(client, agent, netinfo={"gateway": "192.168.1.1"}, devices=scan(ROUTER, PC, PHONE))
    with get_session_factory()() as db:
        return {d.mac: str(d.id) for d in db.scalars(select(Device))}


def check(kind, ok, ago=timedelta(0), **detail):
    return {"kind": kind, "ok": ok, "detail": detail,
            "checked_at": iso(datetime.now(UTC) - ago)}


def get_checkup(client, who, site_id):
    r = client.get(f"{API}/sites/{site_id}/checkup", headers=who.h)
    assert r.status_code == 200, r.text
    return r.json()


def items(body):
    return {i["key"]: i for i in body["items"]}


def summary(client, who, site_id):
    return client.get(f"{API}/sites/{site_id}/summary", headers=who.h).json()


# ---------------------------------------------------------------- the checklist


def test_an_unpaired_site_lists_nine_items_not_checked_yet(client, ana, home):
    body = get_checkup(client, ana, home["id"])
    assert [i["key"] for i in body["items"]] == STANDING
    by = items(body)
    assert all(by[k]["status"] == "unknown" and by[k]["group"] == "verified" for k in STANDING[:5])
    assert all(by[k]["status"] == "attention" and by[k]["group"] == "manual" for k in STANDING[5:])
    assert (body["done"], body["total"], body["last_checked_at"]) == (0, 9, None)
    assert body["router_vendor"] is None


def test_router_checks_from_ingest_fill_the_checkup(client, ana, agent, home):
    seeded(client, agent)
    out = ingest(client, agent, security_checks=[
        check("upnp", False, server="Linux UPnP/1.0", location="http://192.168.1.1:5000/"),
        check("admin_http", True, port80="closed"),
        check("dns", True),
    ])
    assert out["security_checks"] == 3
    body = get_checkup(client, ana, home["id"])
    by = items(body)
    assert by["upnp"]["status"] == "attention" and by["upnp"]["checked_at"]
    assert by["admin_http"]["status"] == "done" and by["dns"]["status"] == "done"
    assert by["ports"]["status"] == "done"  # checked with the router checks, nothing open
    assert by["devices_reviewed"]["status"] == "attention"  # the phone is new
    assert "1 new device" in by["devices_reviewed"]["summary"]
    assert body["done"] == 3 and body["last_checked_at"] is not None
    assert body["router_vendor"] == ROUTER[3]  # the gateway's maker


def test_a_risky_port_needs_attention_and_links_the_device(client, ana, agent, home):
    ids = seeded(client, agent)
    ingest(client, agent, port_findings=[{"mac": PC[0], "port": 3389, "service": "rdp"}])
    ports = items(get_checkup(client, ana, home["id"]))["ports"]
    assert ports["status"] == "attention" and ports["device_id"] == ids[PC[0]]


def test_verified_items_go_stale_when_the_agent_is_offline(client, ana, agent, home):
    seeded(client, agent)
    ingest(client, agent, security_checks=[check("dns", True)])
    with get_session_factory()() as db:
        db.get(Site, home["id"]).last_seen_at = datetime.now(UTC) - timedelta(minutes=5)
        db.commit()
    by = items(get_checkup(client, ana, home["id"]))
    assert by["dns"]["status"] == "stale" and by["ports"]["status"] == "stale"
    assert by["upnp"]["status"] == "unknown"  # never checked stays "not checked yet"
    assert by["wps"]["status"] == "attention"  # manual items don't depend on the agent


def test_a_newer_result_is_never_replaced_by_an_older_one(client, agent, home):
    ingest(client, agent, security_checks=[check("upnp", True)])
    ingest(client, agent, security_checks=[check("upnp", False, ago=timedelta(hours=1))])
    # Two results of one kind in a batch: the newest wins.
    ingest(client, agent, security_checks=[check("dns", False, ago=timedelta(hours=2)),
                                           check("dns", True, ago=timedelta(minutes=1))])
    with get_session_factory()() as db:
        rows = {c.kind.value: c for c in db.scalars(select(SecurityCheck))}
    assert rows["upnp"].ok is True and rows["dns"].ok is True and len(rows) == 2


def test_router_checks_outside_the_time_window_are_dropped(client, agent):
    out = ingest(client, agent, security_checks=[check("upnp", False, ago=timedelta(days=9)),
                                                 check("dns", False, ago=-timedelta(hours=1))])
    assert out["security_checks"] == 0


def test_older_agents_without_the_new_fields_keep_working(client, ana, agent, home):
    out = ingest(client, agent, devices=scan(ROUTER, PC))
    assert out["status"] == "stored" and out["security_checks"] == 0
    assert items(get_checkup(client, ana, home["id"]))["upnp"]["status"] == "unknown"


def test_ingest_validates_router_checks(client, agent):
    bad = batch(security_checks=[{"kind": "telnet", "ok": True, "detail": {},
                                  "checked_at": iso(datetime.now(UTC))}])
    assert client.post(f"{API}/agent/ingest", json=bad, headers=agent["h"]).status_code == 400
    naive = batch(security_checks=[{"kind": "dns", "ok": True, "detail": {},
                                    "checked_at": "2026-12-01T10:00:00"}])
    assert client.post(f"{API}/agent/ingest", json=naive, headers=agent["h"]).status_code == 400
    many = batch(security_checks=[check("dns", True)] * 11)
    assert client.post(f"{API}/agent/ingest", json=many, headers=agent["h"]).status_code == 400


# ---------------------------------------------------------------- health


def test_router_checks_deduct_from_the_grade(client, ana, agent, home):
    ingest(client, agent, security_checks=[check("dns", False, name="dns.google", got=["1.2.3.4"]),
                                           check("upnp", False), check("admin_http", False)])
    s = summary(client, ana, home["id"])
    points = {d["factor"]: d["points"] for d in s["deductions"]}
    assert points == {"dns": 20, "upnp": 5, "admin_http": 3}
    assert s["score"] == 72


def test_old_router_check_results_are_not_graded(client, ana, agent, home):
    ingest(client, agent, security_checks=[check("dns", False, ago=timedelta(hours=50))])
    assert summary(client, ana, home["id"])["deductions"] == []


# ---------------------------------------------------------------- ticks


def test_owners_and_admins_tick_and_untick_manual_items(client, ana, jun, home):
    join(client, ana, home["circle_id"], jun, "admin")
    r = client.put(f"{API}/sites/{home['id']}/checkup/wps", json={"done": True}, headers=jun.h)
    assert r.status_code == 200, r.text
    wps = items(r.json())["wps"]
    assert wps["status"] == "done" and wps["ticked_by_name"] == "Jun" and wps["ticked_at"]
    assert r.json()["done"] == 1
    r = client.put(f"{API}/sites/{home['id']}/checkup/wps", json={"done": False}, headers=ana.h)
    wps = items(r.json())["wps"]
    assert wps["status"] == "attention" and wps["ticked_by_name"] is None
    # Unticking something that isn't ticked is fine too.
    again = client.put(f"{API}/sites/{home['id']}/checkup/wps", json={"done": False}, headers=ana.h)
    assert again.status_code == 200


def test_ticks_never_raise_the_grade(client, ana, agent, home):
    ingest(client, agent, security_checks=[check("upnp", False)])
    before = summary(client, ana, home["id"])["score"]
    for key in ("admin_password", "wifi_encryption", "wps", "firmware"):
        client.put(f"{API}/sites/{home['id']}/checkup/{key}", json={"done": True}, headers=ana.h)
    assert summary(client, ana, home["id"])["score"] == before


@pytest.mark.parametrize("key", ["upnp", "ports", "reported:x", "nonsense"])
def test_only_manual_items_can_be_ticked(client, ana, home, key):
    r = client.put(f"{API}/sites/{home['id']}/checkup/{key}", json={"done": True}, headers=ana.h)
    assert r.status_code == 400 and r.json()["error"]["code"] == "not_manual"


def test_viewers_cannot_tick(client, ana, jun, home):
    join(client, ana, home["circle_id"], jun)
    r = client.put(f"{API}/sites/{home['id']}/checkup/wps", json={"done": True}, headers=jun.h)
    assert r.status_code == 403
    assert get_checkup(client, jun, home["id"])["total"] == 9  # but they can read it


def test_firmware_needs_ticking_again_after_90_days(client, ana, home):
    client.put(f"{API}/sites/{home['id']}/checkup/firmware", json={"done": True}, headers=ana.h)
    fw = items(get_checkup(client, ana, home["id"]))["firmware"]
    ticked = datetime.fromisoformat(fw["ticked_at"])
    assert fw["status"] == "done"
    assert datetime.fromisoformat(fw["due_at"]) == ticked + timedelta(days=90)
    with get_session_factory()() as db:
        tick = db.get(CheckupTick, (uuid.UUID(home["id"]), CheckupKey.firmware))
        tick.ticked_at = datetime.now(UTC) - timedelta(days=91)
        db.commit()
    fw = items(get_checkup(client, ana, home["id"]))["firmware"]
    assert fw["status"] == "attention" and fw["ticked_by_name"] == "Ana"
    assert "90 days" in fw["summary"]
    # Other manual items stay done however old.
    client.put(f"{API}/sites/{home['id']}/checkup/wps", json={"done": True}, headers=ana.h)
    with get_session_factory()() as db:
        db.get(CheckupTick, (uuid.UUID(home["id"]), CheckupKey.wps)).ticked_at = (
            datetime.now(UTC) - timedelta(days=400)
        )
        db.commit()
    assert items(get_checkup(client, ana, home["id"]))["wps"]["status"] == "done"
    # Ticking firmware again restarts the 90 days.
    client.put(f"{API}/sites/{home['id']}/checkup/firmware", json={"done": True}, headers=ana.h)
    assert items(get_checkup(client, ana, home["id"]))["firmware"]["status"] == "done"


# ---------------------------------------------------------------- Check again


def test_check_again_round_trip(client, ana, agent, home):
    seeded(client, agent)
    r = client.post(
        f"{API}/sites/{home['id']}/commands", json={"type": "security_check"}, headers=ana.h
    )
    assert r.status_code == 201, r.text
    cmd = r.json()
    assert cmd["type"] == "security_check"
    assert {t["mac"] for t in cmd["params"]["targets"]} == {ROUTER[0], PC[0], PHONE[0]}
    [picked] = client.get(f"{API}/agent/commands?wait=0", headers=agent["h"]).json()["commands"]
    assert picked["id"] == cmd["id"] and picked["params"] == cmd["params"]
    result = {
        "port_check": {
            "ports": [21, 23, 445, 3389, 5900],
            "macs": [ROUTER[0], PC[0], PHONE[0]],
            "open": [{"mac": PC[0], "port": 445, "service": "smb"}],
        },
        "security_checks": [
            check("upnp", False, server="miniupnpd"),
            check("admin_http", False, status=200),
            check("dns", True),
        ],
    }
    r = client.post(f"{API}/agent/commands/{cmd['id']}/result", headers=agent["h"],
                    json={"ok": True, "result": result})
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "done" and r.json()["result"] == result
    by = items(get_checkup(client, ana, home["id"]))
    assert by["ports"]["status"] == "attention"
    assert (by["upnp"]["status"], by["admin_http"]["status"], by["dns"]["status"]) == (
        "attention", "attention", "done"
    )
    with get_session_factory()() as db:
        alert = db.scalar(select(Alert).where(Alert.type == "risky_port"))
        assert alert is not None and "File sharing" in alert.title
    points = {d["factor"] for d in summary(client, ana, home["id"])["deductions"]}
    assert {"upnp", "admin_http", "ports"} <= points


def test_check_again_without_a_port_check_still_stores_the_router_checks(client, ana, agent, home):
    ingest(client, agent)  # a heartbeat: the agent is online
    cmd = client.post(
        f"{API}/sites/{home['id']}/commands", json={"type": "security_check"}, headers=ana.h
    ).json()
    client.get(f"{API}/agent/commands?wait=0", headers=agent["h"])
    r = client.post(f"{API}/agent/commands/{cmd['id']}/result", headers=agent["h"],
                    json={"ok": True, "result": {"security_checks": [check("dns", False)]}})
    assert r.status_code == 200
    assert items(get_checkup(client, ana, home["id"]))["dns"]["status"] == "attention"


def test_an_invalid_check_again_result_is_refused(client, ana, agent, home):
    cmd = client.post(
        f"{API}/sites/{home['id']}/commands", json={"type": "security_check"}, headers=ana.h
    ).json()
    client.get(f"{API}/agent/commands?wait=0", headers=agent["h"])
    r = client.post(f"{API}/agent/commands/{cmd['id']}/result", headers=agent["h"],
                    json={"ok": True, "result": {"security_checks": [{"kind": "upnp"}]}})
    assert r.status_code == 400


def test_viewers_cannot_check_again(client, ana, jun, home):
    join(client, ana, home["circle_id"], jun)
    r = client.post(
        f"{API}/sites/{home['id']}/commands", json={"type": "security_check"}, headers=jun.h
    )
    assert r.status_code == 403


# ---------------------------------------------------------------- reported devices


def test_a_viewer_reports_a_device_and_owners_and_admins_hear_once(
    client, ana, jun, eve, agent, home, monkeypatch
):
    ids = seeded(client, agent)
    join(client, ana, home["circle_id"], jun, "viewer")
    join(client, ana, home["circle_id"], eve, "admin")
    phone = ids[PHONE[0]]
    r = client.post(f"{API}/devices/{phone}/report", headers=jun.h)
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["reported_by_name"] == "Jun" and out["reported_at"] and out["id"] == phone
    assert client.post(f"{API}/devices/{phone}/report", headers=ana.h).json()[
        "reported_by_name"
    ] == "Jun"  # already reported: unchanged, no second alert
    with get_session_factory()() as db:
        [alert] = db.scalars(select(Alert).where(Alert.type == "device_reported")).all()
        assert alert.title == "Jun doesn't recognise Galaxy-A15"
        assert alert.body.endswith(
            "Open it in KinLAN to find out whose it is or block it on your router."
        )
        assert alert.subject_ref == phone
        assert push.link_for(alert) == f"/devices?device={phone}"
    tokens = {
        "Ana": "ExponentPushToken[ana-phone-aaaaaaaaaaaa]",
        "Jun": "ExponentPushToken[jun-phone-jjjjjjjjjjjj]",
        "Eve": "ExponentPushToken[eve-phone-eeeeeeeeeeee]",
    }
    for who in (ana, jun, eve):
        client.post(f"{API}/push-tokens", json={"token": tokens[who.name]}, headers=who.h)
    with get_session_factory()() as db:
        alert = db.scalar(select(Alert).where(Alert.type == "device_reported"))
        assert set(push.recipients(db, alert)) == {tokens["Ana"], tokens["Eve"]}
    listed = client.get(f"{API}/sites/{home['id']}/devices", headers=jun.h).json()["items"]
    assert next(d for d in listed if d["id"] == phone)["reported_by_name"] == "Jun"
    item = items(get_checkup(client, ana, home["id"]))[f"reported:{phone}"]
    assert item["group"] == "device" and item["status"] == "attention"
    assert item["device_id"] == phone and "Reported by Jun" in item["summary"]
    assert get_checkup(client, ana, home["id"])["total"] == 10


def test_trusting_a_reported_device_clears_the_report(client, ana, agent, home):
    ids = seeded(client, agent)
    phone = ids[PHONE[0]]
    client.post(f"{API}/devices/{phone}/report", headers=ana.h)
    r = client.patch(f"{API}/devices/{phone}", json={"trusted": True}, headers=ana.h)
    assert r.json()["reported_by_name"] is None and r.json()["reported_at"] is None
    with get_session_factory()() as db:
        alert = db.scalar(select(Alert).where(Alert.type == "device_reported"))
        assert alert.resolved_at is not None
    assert f"reported:{phone}" not in items(get_checkup(client, ana, home["id"]))
    # A trusted device can't be reported.
    r = client.post(f"{API}/devices/{phone}/report", headers=ana.h)
    assert r.status_code == 409 and r.json()["error"]["code"] == "device_trusted"
    assert r.json()["error"]["message"] == "This device is already marked as trusted."
    # Untrusted again, a new report is a new open report, with its own alert.
    client.patch(f"{API}/devices/{phone}", json={"trusted": False}, headers=ana.h)
    assert client.post(f"{API}/devices/{phone}/report", headers=ana.h).status_code == 200
    with get_session_factory()() as db:
        assert len(db.scalars(select(Alert).where(Alert.type == "device_reported")).all()) == 2


# ---------------------------------------------------------------- guided block


def test_block_state_rules():
    dev = SimpleNamespace(blocked_at=None, block_seen_at=None, block_misses=0)
    assert checkup.block_state(dev) == "none"
    dev.blocked_at = datetime(2026, 12, 1, 10, 0, tzinfo=UTC)
    assert checkup.block_state(dev) == "blocking"
    dev.block_misses = 1
    assert checkup.block_state(dev) == "blocking"  # one scan isn't enough
    dev.block_misses = 2
    assert checkup.block_state(dev) == "confirmed"
    dev.block_seen_at = dev.blocked_at + timedelta(minutes=5)  # a later scan saw it
    assert checkup.block_state(dev) == "seen_again"


def scan_batch(client, agent, devices, sent_at=None):
    body = batch(netinfo={"gateway": "192.168.1.1"}, devices=scan(*devices),
                 scan_interval_s=120)
    if sent_at is not None:
        body["sent_at"] = iso(sent_at)
    r = client.post(f"{API}/agent/ingest", json=body, headers=agent["h"])
    assert r.status_code == 200, r.text


def state(client, who, device_id):
    return client.get(f"{API}/devices/{device_id}", headers=who.h).json()["block_state"]


def test_guided_block_is_confirmed_by_scans_not_uploads(client, ana, jun, agent, home):
    ids = seeded(client, agent)
    phone = ids[PHONE[0]]
    join(client, ana, home["circle_id"], jun)
    client.post(f"{API}/devices/{phone}/report", headers=jun.h)
    assert client.post(
        f"{API}/devices/{phone}/block", json={"blocked": True}, headers=jun.h
    ).status_code == 403  # viewers report; owners and admins block
    before = datetime.now(UTC) - timedelta(seconds=5)
    r = client.post(f"{API}/devices/{phone}/block", json={"blocked": True}, headers=ana.h)
    assert r.status_code == 200, r.text
    assert r.json()["block_state"] == "blocking" and r.json()["blocked_at"]

    # A scan already on its way when the block was recorded doesn't count either way.
    scan_batch(client, agent, (ROUTER, PC, PHONE), sent_at=before)
    assert state(client, ana, phone) == "blocking"
    # Heartbeats without a scan don't confirm anything, however much time passes.
    with get_session_factory()() as db:
        db.get(Device, uuid.UUID(phone)).blocked_at = datetime.now(UTC) - timedelta(hours=1)
        db.commit()
    ingest(client, agent, samples=[])
    assert state(client, ana, phone) == "blocking"
    summary_text = items(get_checkup(client, ana, home["id"]))[f"reported:{phone}"]["summary"]
    assert "Blocking" in summary_text and "about 4 min" in summary_text  # 2 x 120 s

    # Two scans without the phone: confirmed.
    scan_batch(client, agent, (ROUTER, PC))
    assert state(client, jun, phone) == "blocking"
    scan_batch(client, agent, (ROUTER, PC))
    assert state(client, jun, phone) == "confirmed"
    item = items(get_checkup(client, ana, home["id"]))[f"reported:{phone}"]
    assert item["status"] == "done" and "confirmed" in item["summary"]

    # "Try the steps again" restarts it; a later scan that includes it: still on the network.
    client.post(f"{API}/devices/{phone}/block", json={"blocked": True}, headers=ana.h)
    assert state(client, ana, phone) == "blocking"
    scan_batch(client, agent, (ROUTER, PC, PHONE))
    assert state(client, ana, phone) == "seen_again"
    scan_batch(client, agent, (ROUTER, PC))  # gone later: stays seen_again until retried
    assert state(client, ana, phone) == "seen_again"
    assert items(get_checkup(client, ana, home["id"]))[f"reported:{phone}"]["status"] == "attention"

    # Undo clears it.
    r = client.post(f"{API}/devices/{phone}/block", json={"blocked": False}, headers=ana.h)
    assert r.json()["block_state"] == "none" and r.json()["blocked_at"] is None
    with get_session_factory()() as db:
        site = db.get(Site, uuid.UUID(home["id"]))
        assert site.scan_interval_s == 120 and site.last_scan_at is not None


def test_done_device_items_leave_the_checkup_after_a_week(client, ana, agent, home):
    ids = seeded(client, agent)
    phone = ids[PHONE[0]]
    client.post(f"{API}/devices/{phone}/report", headers=ana.h)
    with get_session_factory()() as db:
        device = db.get(Device, uuid.UUID(phone))
        device.blocked_at = datetime.now(UTC) - timedelta(days=6)
        device.block_misses = 2
        db.commit()
    body = get_checkup(client, ana, home["id"])
    assert items(body)[f"reported:{phone}"]["status"] == "done" and body["total"] == 10
    with get_session_factory()() as db:
        db.get(Device, uuid.UUID(phone)).blocked_at = datetime.now(UTC) - timedelta(days=8)
        db.commit()
    body = get_checkup(client, ana, home["id"])
    assert f"reported:{phone}" not in items(body) and body["total"] == 9
    # Still needing attention, however old: it stays.
    with get_session_factory()() as db:
        db.get(Device, uuid.UUID(phone)).block_misses = 0
        db.commit()
    assert items(get_checkup(client, ana, home["id"]))[f"reported:{phone}"]["status"] == "attention"


def test_blocking_validates_its_body(client, ana, agent, home):
    ids = seeded(client, agent)
    r = client.post(f"{API}/devices/{ids[PHONE[0]]}/block", json={}, headers=ana.h)
    assert r.status_code == 400


# ---------------------------------------------------------------- isolation


def test_another_circle_gets_404_on_every_checkup_endpoint(client, ana, eve, agent, home):
    ids = seeded(client, agent)
    phone = ids[PHONE[0]]
    calls = [
        client.get(f"{API}/sites/{home['id']}/checkup", headers=eve.h),
        client.put(f"{API}/sites/{home['id']}/checkup/wps", json={"done": True}, headers=eve.h),
        client.put(f"{API}/sites/{home['id']}/checkup/upnp", json={"done": True}, headers=eve.h),
        client.post(f"{API}/devices/{phone}/report", headers=eve.h),
        client.post(f"{API}/devices/{phone}/block", json={"blocked": True}, headers=eve.h),
        client.post(f"{API}/sites/{home['id']}/commands", json={"type": "security_check"},
                    headers=eve.h),
    ]
    assert [r.status_code for r in calls] == [404] * len(calls)
    with get_session_factory()() as db:
        device = db.get(Device, uuid.UUID(phone))
        assert device.reported_at is None and device.blocked_at is None
        assert db.scalars(select(CheckupTick)).first() is None
    missing = uuid.uuid4()
    assert client.post(f"{API}/devices/{missing}/report", headers=ana.h).status_code == 404
    assert client.get(f"{API}/sites/{missing}/checkup", headers=ana.h).status_code == 404
