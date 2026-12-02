"""Recognising one device across MAC addresses, and hiding devices that left long ago.

Phones and many laptops use a private (randomised) MAC: bit 0x02 of the first byte is set
("locally administered") and the address can change when the device reconnects. Keyed by MAC
alone, every change looked like a stranger joining: a new device, an alert and a health
deduction (the same phone listed four times).

The rules (DESIGN.md, Devices):

- A scanned MAC that's already a device's current MAC is that device.
- Else, a MAC in a device's alias history (`device_macs`) is that device again.
- Else, a private MAC with a non-generic hostname is the site's device with a private MAC and
  the same hostname (trimmed, case-insensitive), unless that device is also in the same scan
  under its own MAC (then they really are two devices).
- Generic hostnames ("android", "iPhone", "esp-1a2b", ...) never merge.

`merge_duplicates` applies the same rule to devices that were already stored twice; the 0007
migration runs it once, so it uses plain SQL on the tables as they are at that revision.
"""

import uuid
from datetime import datetime, timedelta

from sqlalchemy import case, func, literal, select, text
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.engine import Connection
from sqlalchemy.orm import Session

from app.models import Device, DeviceMac

# Hostnames that many unrelated devices share: two devices called "android" aren't the same one.
GENERIC_HOSTNAMES = frozenset(
    {"android", "iphone", "ipad", "galaxy", "localhost", "unknown", "espressif"}
)
GENERIC_PREFIXES = ("android-", "esp-")

# Not seen for this long, a device is "older": hidden from the default list, map and counts.
OLD_AFTER = timedelta(days=30)
OLD_AFTER_PRIVATE = timedelta(days=7)  # a private MAC that's gone usually changed, not left

# Second hex digit of the first byte with bit 0x02 set (MACs are stored lower-case).
_PRIVATE_DIGITS = "2367abef"


def normalise_hostname(name: str | None) -> str | None:
    return name.strip().lower() or None if name else None


def is_generic(name: str | None) -> bool:
    """True when a hostname can't tell devices apart (empty, "android", "esp-1a2b", ...)."""
    n = normalise_hostname(name)
    return not n or n in GENERIC_HOSTNAMES or n.startswith(GENERIC_PREFIXES)


def is_private_mac(mac: str) -> bool:
    """A locally administered (randomised) MAC: bit 0x02 of the first byte."""
    return len(mac) >= 2 and mac[1].lower() in _PRIVATE_DIGITS


def private_mac_sql(mac_column):
    """`is_private_mac` as a SQL expression."""
    return func.substr(mac_column, 2, 1).in_(list(_PRIVATE_DIGITS))


def is_old(device: Device, now: datetime) -> bool:
    after = OLD_AFTER_PRIVATE if is_private_mac(device.mac) else OLD_AFTER
    return device.last_seen_at < now - after


def old_sql(now: datetime):
    """`is_old` as a SQL expression on Device."""
    return Device.last_seen_at < case(
        (private_mac_sql(Device.mac), literal(now - OLD_AFTER_PRIVATE)),
        else_=literal(now - OLD_AFTER),
    )


def current_sql(now: datetime):
    """Devices shown by default: not older ones."""
    return ~old_sql(now)


# ---------------------------------------------------------------- ingest


def remember_mac(
    db: Session, device: Device, mac: str, first_seen: datetime, last_seen: datetime
) -> None:
    """Keep `mac` in the device's alias history (upsert; one owner per MAC per site)."""
    stmt = pg_insert(DeviceMac).values(
        id=uuid.uuid4(),
        device_id=device.id,
        site_id=device.site_id,
        mac=mac,
        first_seen_at=first_seen,
        last_seen_at=last_seen,
    )
    db.execute(
        stmt.on_conflict_do_update(
            constraint="uq_device_macs_site_id_mac",
            set_={"device_id": device.id, "last_seen_at": stmt.excluded.last_seen_at},
        )
    )


def switch_mac(db: Session, device: Device, new_mac: str, now: datetime) -> None:
    """The device now uses `new_mac`; its old MAC joins its alias history."""
    remember_mac(db, device, device.mac, device.first_seen_at, device.last_seen_at)
    device.mac = new_mac
    db.flush()  # the alias row's MAC is free before anything else claims it
    remember_mac(db, device, new_mac, now, now)


def match_unknown(
    db: Session, site_id: uuid.UUID, items: list, existing: dict[str, Device]
) -> dict[str, Device]:
    """For each scanned MAC that isn't a device's current MAC, the device it belongs to (by its
    alias history, then by hostname), following the rules in the module docstring.

    `items` are the scan entries (with .mac and .hostname); `existing` maps the scan's known
    MACs to their devices."""
    unknown = [i for i in items if i.mac not in existing]
    if not unknown:
        return {}
    in_scan = {d.id for d in existing.values()}  # devices present under their own MAC
    claimed: set[uuid.UUID] = set()
    found: dict[str, Device] = {}

    aliases = {
        a.mac: a
        for a in db.scalars(
            select(DeviceMac).where(
                DeviceMac.site_id == site_id, DeviceMac.mac.in_([i.mac for i in unknown])
            )
        )
    }
    candidates: dict[str, list[Device]] = {}
    if any(is_private_mac(i.mac) and not is_generic(i.hostname) for i in unknown):
        for d in db.scalars(
            select(Device)
            .where(
                Device.site_id == site_id,
                Device.hostname.is_not(None),
                private_mac_sql(Device.mac),
            )
            .order_by(Device.last_seen_at.desc())
        ):
            if not is_generic(d.hostname):
                candidates.setdefault(normalise_hostname(d.hostname), []).append(d)

    for item in unknown:
        alias = aliases.get(item.mac)
        if alias is not None:
            device = db.get(Device, alias.device_id)
            if device is not None and device.id not in in_scan and device.id not in claimed:
                found[item.mac] = device
                claimed.add(device.id)
                continue
            db.delete(alias)  # the MAC is someone else's now
            db.flush()
        if not is_private_mac(item.mac) or is_generic(item.hostname):
            continue
        for device in candidates.get(normalise_hostname(item.hostname), []):
            if device.id not in in_scan and device.id not in claimed:
                found[item.mac] = device
                claimed.add(device.id)
                break
    return found


# ---------------------------------------------------------------- one-time clean-up


def merge_duplicates(conn: Connection | Session) -> int:
    """Merge devices already stored more than once (per site, private MACs, same non-generic
    hostname). The oldest is kept; it takes the newest MAC, address and last-seen time, and any
    owner, trust, custom name, baseline, type or report it lacks. Ping tests, port findings,
    aliases and alerts move to it; the others' MACs become its aliases and their open "new
    device"/"reported" alerts are resolved. Returns how many devices were merged away.

    Plain SQL on the tables as they are at migration 0007, so the migration can run it."""
    rows = conn.execute(
        text(
            "SELECT id, site_id, mac, CAST(ip AS text) AS ip, hostname, online, first_seen_at, "
            "last_seen_at FROM devices "
            "WHERE hostname IS NOT NULL AND substr(mac, 2, 1) IN "
            "('2','3','6','7','a','b','e','f')"
        )
    ).all()
    groups: dict[tuple, list] = {}
    for r in rows:
        if not is_generic(r.hostname):
            groups.setdefault((r.site_id, normalise_hostname(r.hostname)), []).append(r)
    merged = 0
    for members in groups.values():
        if len(members) < 2:
            continue
        members.sort(key=lambda r: (r.first_seen_at, str(r.id)))
        survivor, others = members[0], members[1:]
        newest = max(members, key=lambda r: (r.last_seen_at, r.first_seen_at))
        _merge_group(conn, survivor, others, newest)
        merged += len(others)
    return merged


def _merge_group(conn, survivor, others, newest) -> None:
    sid = survivor.id
    ids = [o.id for o in others]
    p = {"sid": sid, "ids": ids, "site": survivor.site_id}
    # Fields the survivor lacks, from the most recently seen duplicate that has them.
    conn.execute(
        text(
            """
            UPDATE devices s SET
              trusted = s.trusted OR o.any_trusted,
              baseline = s.baseline OR o.any_baseline,
              custom_name = COALESCE(s.custom_name, o.custom_name),
              owner_user_id = CASE WHEN s.owner_set OR s.owner_user_id IS NOT NULL
                                   THEN s.owner_user_id ELSE o.owner_user_id END,
              owner_set = s.owner_set OR s.owner_user_id IS NOT NULL OR o.any_owner_set,
              device_type = CASE WHEN s.device_type = 'unknown' AND o.device_type IS NOT NULL
                                 THEN o.device_type ELSE s.device_type END,
              reported_by = COALESCE(s.reported_by, o.reported_by),
              reported_at = COALESCE(s.reported_at, o.reported_at),
              blocked_at = COALESCE(s.blocked_at, o.blocked_at)
            FROM (
              SELECT
                bool_or(trusted) AS any_trusted,
                bool_or(baseline) AS any_baseline,
                bool_or(owner_set OR owner_user_id IS NOT NULL) AS any_owner_set,
                (array_agg(custom_name ORDER BY last_seen_at DESC)
                   FILTER (WHERE custom_name IS NOT NULL))[1] AS custom_name,
                (array_agg(owner_user_id ORDER BY last_seen_at DESC)
                   FILTER (WHERE owner_user_id IS NOT NULL))[1] AS owner_user_id,
                (array_agg(device_type ORDER BY last_seen_at DESC)
                   FILTER (WHERE device_type <> 'unknown'))[1] AS device_type,
                (array_agg(reported_by ORDER BY last_seen_at DESC)
                   FILTER (WHERE reported_at IS NOT NULL))[1] AS reported_by,
                min(reported_at) AS reported_at,
                max(blocked_at) AS blocked_at
              FROM devices WHERE id = ANY(:ids)
            ) o
            WHERE s.id = :sid
            """
        ),
        p,
    )
    # A trusted device has no open report.
    conn.execute(
        text(
            "UPDATE devices SET reported_by = NULL, reported_at = NULL "
            "WHERE id = :sid AND trusted"
        ),
        p,
    )
    trusted = conn.execute(text("SELECT trusted FROM devices WHERE id = :sid"), p).scalar()
    # Per-device rows: ping tests move; a port finding the survivor already has is dropped.
    conn.execute(text("UPDATE ping_tests SET device_id = :sid WHERE device_id = ANY(:ids)"), p)
    conn.execute(
        text(
            "DELETE FROM port_findings o WHERE o.device_id = ANY(:ids) AND EXISTS ("
            "SELECT 1 FROM port_findings s WHERE s.device_id = :sid AND s.port = o.port)"
        ),
        p,
    )
    conn.execute(
        text(
            "DELETE FROM port_findings o WHERE o.device_id = ANY(:ids) AND o.id <> ("
            "SELECT x.id FROM port_findings x WHERE x.device_id = ANY(:ids) AND x.port = o.port "
            "ORDER BY x.last_seen_at DESC, x.id LIMIT 1)"
        ),
        p,
    )
    conn.execute(text("UPDATE port_findings SET device_id = :sid WHERE device_id = ANY(:ids)"), p)
    conn.execute(text("UPDATE device_macs SET device_id = :sid WHERE device_id = ANY(:ids)"), p)
    # Open "someone new"/"reported" alerts of the duplicates are done (and the survivor's, when
    # it's trusted now, as marking it trusted would); every alert about a duplicate now points
    # at the survivor.
    conn.execute(
        text(
            "UPDATE alerts SET resolved_at = now() WHERE site_id = :site "
            "AND type IN ('new_device', 'device_reported') AND resolved_at IS NULL "
            "AND subject_ref = ANY(:refs)"
        ),
        {**p, "refs": [str(i) for i in ids] + ([str(sid)] if trusted else [])},
    )
    for old in ids:
        conn.execute(
            text(
                "UPDATE alerts SET subject_ref = CAST(:new AS text) "
                "|| substr(subject_ref, CAST(:n AS int) + 1) "
                "WHERE site_id = :site AND (subject_ref = :old OR subject_ref LIKE :prefix)"
            ),
            {
                "site": survivor.site_id,
                "new": str(sid),
                "old": str(old),
                "n": len(str(old)),
                "prefix": f"{old}:%",
            },
        )
    # Every MAC of the group is remembered, then the duplicates go and the survivor takes the
    # newest MAC, address and last-seen time.
    all_rows = [survivor, *others]
    conn.execute(text("DELETE FROM devices WHERE id = ANY(:ids)"), p)
    for r in all_rows:
        conn.execute(
            text(
                "INSERT INTO device_macs (id, device_id, site_id, mac, first_seen_at, "
                "last_seen_at) VALUES (:id, :sid, :site, :mac, :first, :last) "
                "ON CONFLICT ON CONSTRAINT uq_device_macs_site_id_mac DO UPDATE SET "
                "device_id = EXCLUDED.device_id, last_seen_at = GREATEST("
                "device_macs.last_seen_at, EXCLUDED.last_seen_at)"
            ),
            {
                "id": uuid.uuid4(),
                "sid": sid,
                "site": survivor.site_id,
                "mac": r.mac,
                "first": r.first_seen_at,
                "last": r.last_seen_at,
            },
        )
    conn.execute(
        text(
            "UPDATE devices s SET mac = n.mac, ip = COALESCE(n.ip, s.ip), "
            "hostname = COALESCE(n.hostname, s.hostname), last_seen_at = n.last_seen_at, "
            "online = n.online FROM (SELECT CAST(:mac AS varchar) AS mac, CAST(:ip AS inet) AS ip,"
            " CAST(:hostname AS varchar) AS hostname, CAST(:last AS timestamptz) AS last_seen_at,"
            " CAST(:online AS boolean) AS online) n WHERE s.id = :sid"
        ),
        {
            "sid": sid,
            "mac": newest.mac,
            "ip": newest.ip,
            "hostname": newest.hostname,
            "last": newest.last_seen_at,
            "online": newest.online,
        },
    )

