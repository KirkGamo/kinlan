"""One device across private (randomised) MACs: recognised on ingest by its alias history and
hostname, duplicates merged by the clean-up, older devices hidden, and Forget."""

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select

from app.db import get_session_factory
from app.device_identity import is_generic, is_private_mac, merge_duplicates
from app.models import Alert, Device, DeviceMac, PingTest, PortFinding
from tests.agent_fixtures import PC, ROUTER, batch, scan

API = "/api/v1"

P1 = ("da:a1:19:00:00:01", "192.168.1.19", "ana-bea-s-a23", "")
P2 = ("6e:b2:19:00:00:02", "192.168.1.15", " Ana-Bea-S-A23 ", "")
P3 = ("f2:c3:19:00:00:03", "192.168.1.19", "ana-bea-s-a23", "")


def ingest(client, agent, *devices) -> dict:
    body = batch(netinfo={"gateway": "192.168.1.1"}, devices=scan(*devices))
    r = client.post(f"{API}/agent/ingest", json=body, headers=agent["h"])
    assert r.status_code == 200, r.text
    return r.json()


def stored() -> list[Device]:
    with get_session_factory()() as db:
        return list(db.scalars(select(Device).order_by(Device.first_seen_at)))


def new_alerts() -> int:
    with get_session_factory()() as db:
        return len(list(db.scalars(select(Alert).where(Alert.type == "new_device"))))


def phone() -> Device:
    return next(d for d in stored() if (d.hostname or "").strip().lower() == "ana-bea-s-a23")


# ---------------------------------------------------------------- rules


def test_private_macs_and_generic_hostnames():
    assert is_private_mac("da:a1:19:00:00:01") and is_private_mac("6e:00:00:00:00:00")
    assert not is_private_mac("a8:9c:ed:00:00:03") and not is_private_mac("50:84:92:00:00:02")
    for name in (None, "", "  ", "android", "Android-5f2c", "iPhone", "IPAD", "galaxy",
                 "localhost", "unknown", "espressif", "esp-1a2b"):
        assert is_generic(name), name
    for name in ("ana-bea-s-a23", "Galaxy-A15", "DESKTOP-01", "androidtv-living"):
        assert not is_generic(name), name


# ---------------------------------------------------------------- ingest


def test_same_name_private_mac_is_the_same_device(client, ana, agent):
    ingest(client, agent, ROUTER, PC)
    assert ingest(client, agent, ROUTER, PC, P1)["new_devices"] == 1
    device = phone()
    r = client.patch(
        f"{API}/devices/{device.id}",
        json={"custom_name": "Ana's phone", "trusted": True, "owner_user_id": ana.id},
        headers=ana.h,
    )
    assert r.status_code == 200, r.text

    out = ingest(client, agent, ROUTER, PC, P2)
    assert out["new_devices"] == 0
    assert new_alerts() == 1  # only the first time
    assert len(stored()) == 3
    same = phone()
    assert same.id == device.id and same.mac == P2[0] and str(same.ip) == P2[1]
    assert same.custom_name == "Ana's phone" and same.trusted and str(same.owner_user_id) == ana.id
    with get_session_factory()() as db:
        assert {m.mac for m in db.scalars(select(DeviceMac))} >= {P1[0], P2[0]}
    detail = client.get(f"{API}/devices/{device.id}", headers=ana.h).json()
    assert detail["has_aliases"] is True and detail["display_name"] == "Ana's phone"


def test_generic_names_never_merge(client, agent):
    ingest(client, agent, ROUTER, PC)
    ingest(client, agent, ROUTER, PC, ("da:00:00:00:00:01", "192.168.1.40", "android", ""))
    out = ingest(client, agent, ROUTER, PC, ("da:00:00:00:00:02", "192.168.1.41", "Android", ""))
    assert out["new_devices"] == 1 and len(stored()) == 4 and new_alerts() == 2


def test_a_public_mac_never_merges(client, agent):
    ingest(client, agent, ROUTER, PC)
    ingest(client, agent, ROUTER, PC, P1)
    out = ingest(client, agent, ROUTER, PC, ("a8:9c:ed:00:00:09", "192.168.1.50", P1[2], ""))
    assert out["new_devices"] == 1 and len(stored()) == 4


def test_both_macs_in_one_scan_are_two_devices(client, agent):
    ingest(client, agent, ROUTER, PC)
    ingest(client, agent, ROUTER, PC, P1)
    out = ingest(client, agent, ROUTER, PC, P1, P2)
    assert out["new_devices"] == 1 and len(stored()) == 4
    # Two unknown MACs with one name in one scan: only one can be the old device.
    ingest(client, agent, ROUTER, PC)
    assert len(stored()) == 4


def test_an_earlier_mac_returning_maps_to_the_device(client, agent):
    ingest(client, agent, ROUTER, PC)
    ingest(client, agent, ROUTER, PC, P1)
    device = phone()
    ingest(client, agent, ROUTER, PC, P2)
    # Back on the first MAC, now without a hostname: the alias history still knows it.
    out = ingest(client, agent, ROUTER, PC, (P1[0], P1[1], None, ""))
    assert out["new_devices"] == 0 and len(stored()) == 3
    assert phone().id == device.id and phone().mac == P1[0]


# ---------------------------------------------------------------- clean-up


@pytest.fixture
def duplicates(client, jun, agent, home):
    """The phone stored three times (as before the fix), oldest first, with history on each."""
    ingest(client, agent, ROUTER, PC)
    now = datetime.now(UTC)
    with get_session_factory()() as db:
        rows = [
            Device(
                site_id=home["id"],
                mac=mac,
                ip=ip,
                hostname=host.strip(),
                first_seen_at=now - timedelta(days=3 - i),
                last_seen_at=now - timedelta(hours=3 - i),
                online=i == 2,
            )
            for i, (mac, ip, host, _) in enumerate((P1, P2, P3))
        ]
        db.add_all(rows)
        db.flush()
        rows[1].custom_name, rows[1].owner_user_id, rows[1].owner_set = "Bea's A23", jun.id, True
        rows[2].trusted = True
        for i, d in enumerate(rows):
            db.add(PingTest(device_id=d.id, sent=4, received=4, loss_pct=0))
            db.add(PortFinding(device_id=d.id, port=445, service="smb",
                               last_seen_at=now - timedelta(minutes=10 - i)))
            db.add(Alert(site_id=home["id"], type="new_device", severity="warning", title="new",
                         body=".", subject_ref=str(d.id)))
        db.add(PortFinding(device_id=rows[1].id, port=3389, service="rdp"))
        db.add(Alert(site_id=home["id"], type="risky_port", severity="critical", title="rdp",
                     body=".", subject_ref=f"{rows[1].id}:3389"))
        db.commit()
        return [d.id for d in rows]


def test_merge_duplicates_keeps_the_oldest_with_best_fields(client, ana, jun, duplicates):
    survivor, a, b = duplicates
    with get_session_factory()() as db:
        assert merge_duplicates(db) == 2
        db.commit()
        assert merge_duplicates(db) == 0  # idempotent
        db.commit()
        phones = list(db.scalars(select(Device).where(Device.hostname == "ana-bea-s-a23")))
        assert [d.id for d in phones] == [survivor]
        d = phones[0]
        assert d.mac == P3[0] and str(d.ip) == P3[1] and d.online  # the newest copy's
        assert d.custom_name == "Bea's A23" and str(d.owner_user_id) == jun.id and d.owner_set
        assert d.trusted
        assert {m.mac for m in db.scalars(select(DeviceMac).where(DeviceMac.device_id == d.id))} \
            == {P1[0], P2[0], P3[0]}
        assert db.scalar(select(PingTest.device_id).distinct()) == survivor
        assert len(list(db.scalars(select(PingTest)))) == 3
        ports = sorted(p.port for p in db.scalars(select(PortFinding)))
        assert ports == [445, 3389]
        assert {p.device_id for p in db.scalars(select(PortFinding))} == {survivor}
        alerts = list(db.scalars(select(Alert)))
        # The copies' alerts, and the survivor's own: it's trusted now (a copy was).
        assert all(x.resolved_at for x in alerts if x.type == "new_device")
        assert not next(x for x in alerts if x.type == "risky_port").resolved_at
        assert {x.subject_ref for x in alerts} == {str(survivor), f"{survivor}:3389"}
    assert client.get(f"{API}/devices/{a}", headers=ana.h).status_code == 404
    assert client.get(f"{API}/devices/{b}", headers=ana.h).status_code == 404
    assert client.get(f"{API}/devices/{survivor}", headers=ana.h).json()["has_aliases"]


# ---------------------------------------------------------------- older devices


def test_older_devices_are_hidden_and_not_counted(client, ana, agent, home):
    ingest(client, agent, ROUTER, PC)
    ingest(client, agent, ROUTER, PC, P1, ("a8:9c:ed:00:00:07", "192.168.1.60", "Tablet", ""))
    now = datetime.now(UTC)
    with get_session_factory()() as db:
        for mac, days in ((P1[0], 8), ("a8:9c:ed:00:00:07", 31), (PC[0], 10)):
            d = db.scalar(select(Device).where(Device.mac == mac))
            d.last_seen_at, d.online = now - timedelta(days=days), False
        db.commit()
    url = f"{API}/sites/{home['id']}/devices"
    body = client.get(url, headers=ana.h).json()
    assert {d["mac"] for d in body["items"]} == {ROUTER[0], PC[0]}  # PC: 10 days, public MAC
    assert body["old_count"] == 2
    every = client.get(f"{url}?include_old=true", headers=ana.h).json()
    assert [d["old"] for d in every["items"]] == [False, False, True, True]
    summary = client.get(f"{API}/sites/{home['id']}/summary", headers=ana.h).json()
    assert summary["needs_review"] == 0 and summary["devices_total"] == 2
    checkup = client.get(f"{API}/sites/{home['id']}/checkup", headers=ana.h).json()
    reviewed = next(i for i in checkup["items"] if i["key"] == "devices_reviewed")
    assert reviewed["status"] != "attention"


# ---------------------------------------------------------------- Forget


def test_forget_deletes_the_device_and_its_history(client, ana, jun, eve, agent, home):
    ingest(client, agent, ROUTER, PC)
    ingest(client, agent, ROUTER, PC, P1)
    ingest(client, agent, ROUTER, PC, P2)
    device = phone()
    with get_session_factory()() as db:
        db.add(PingTest(device_id=device.id, sent=4, received=4, loss_pct=0))
        db.add(PortFinding(device_id=device.id, port=3389, service="rdp"))
        db.commit()
    assert client.delete(f"{API}/devices/{device.id}", headers=eve.h).status_code == 404
    r = client.delete(f"{API}/devices/{device.id}", headers=ana.h)
    assert r.status_code == 204, r.text
    assert client.get(f"{API}/devices/{device.id}", headers=ana.h).status_code == 404
    with get_session_factory()() as db:
        assert db.scalar(select(DeviceMac)) is None
        assert db.scalar(select(PingTest)) is None and db.scalar(select(PortFinding)) is None
        assert all(a.resolved_at for a in db.scalars(select(Alert).where(
            Alert.subject_ref == str(device.id))))
    # It comes back: new again.
    assert ingest(client, agent, ROUTER, PC, P2)["new_devices"] == 1
