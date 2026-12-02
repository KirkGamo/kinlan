"""The Security Checkup: a site's checklist of fixes (plan 2026-12-01-actionable-security).

Nine standing items, plus one per reported (or blocked) device:

- verified by the agent: no risky services open, all devices reviewed, UPnP off, router settings
  page not on plain HTTP, DNS answers match. They read `stale` while the agent is offline and
  `unknown` until first checked;
- ticked by an owner or admin: admin password, WPA2/WPA3, WPS off, firmware. Firmware needs
  ticking again 90 days later;
- a reported device: `attention` until its block is confirmed by the scans or it's trusted.

Only verified results count in the health grade (:func:`health_flags`); ticks never raise it.
KinLAN never blocks a device itself: it guides the person to their router's block list and
confirms from the scans that the device is gone (:func:`block_state`).
"""

from __future__ import annotations

import uuid
from collections.abc import Iterable
from datetime import datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app import device_identity as identity
from app.agent_schemas import SecurityCheckIn
from app.models import (
    CheckupKey,
    CheckupTick,
    Command,
    CommandStatus,
    Device,
    DeviceType,
    PortFinding,
    SecurityCheck,
    SecurityCheckKind,
    Site,
    SiteStatus,
    User,
)
from app.ports import INFO_PORTS
from app.schemas import CheckupItem, CheckupOut

STALE_AFTER = timedelta(minutes=2)  # the app's rule for "the agent PC is offline" (STALE_MS)
RESULT_FRESH_FOR = timedelta(hours=48)  # a router check older than two daily runs isn't graded
FIRMWARE_DUE_AFTER = timedelta(days=90)
BLOCK_CONFIRM_SCANS = 2  # scans after "I've blocked it" that must not include the device
DONE_DEVICE_KEPT_FOR = timedelta(days=7)  # a confirmed block stays listed as Done this long

VERIFIED = ("ports", "devices_reviewed", "upnp", "admin_http", "dns")
MANUAL = tuple(k.value for k in CheckupKey)

TITLES = {
    "ports": "No risky services open",
    "devices_reviewed": "All devices reviewed",
    "upnp": "UPnP is off",
    "admin_http": "Router settings page not on plain HTTP",
    "dns": "DNS answers match",
    "admin_password": "Change the router's admin password",
    "wifi_encryption": "Use WPA2-AES or WPA3 with a strong Wi-Fi password",
    "wps": "Turn off WPS",
    "firmware": "Update the router's firmware",
}
MANUAL_SUMMARY = {
    "admin_password": "Use a long password that isn't the Wi-Fi password or the default printed "
    "on the router.",
    "wifi_encryption": "Avoid WEP, WPA and TKIP: they can be broken in minutes.",
    "wps": "Its 8-digit PIN can be guessed, which gives away the Wi-Fi password.",
    "firmware": "Check the router's settings page for an update. A guest network keeps "
    "visitors off your own devices.",
}
CHECK_SUMMARY = {  # (done, attention) for the router checks
    "upnp": (
        "The router didn't answer a UPnP search.",
        "UPnP (lets apps open ports on your router without asking) is on.",
    ),
    "admin_http": (
        "The router's settings page uses HTTPS or isn't on port 80.",
        "The router's settings page uses plain HTTP, so its password crosses the network "
        "unencrypted.",
    ),
    "dns": (
        "Name lookups match trusted resolvers.",
        "Name lookups don't match a trusted resolver: the router's DNS settings may have been "
        "changed.",
    ),
}
UNKNOWN_SUMMARY = "Not checked yet: the agent checks this once a day, or tap Check again."
STALE_SUMMARY = "The agent PC is offline, so this can't be checked right now."


# ---------------------------------------------------------------- rules


def site_stale(site: Site, now: datetime) -> bool:
    """The agent is offline: no contact yet, marked unreachable, or silent over 2 minutes."""
    if site.status == SiteStatus.unreachable or site.last_seen_at is None:
        return True
    return now - site.last_seen_at > STALE_AFTER


def block_state(device: Device) -> str:
    """none, blocking, confirmed or seen_again, from the scans the agent sent after "I've
    blocked it" (counted by :func:`count_block_scans`, never from upload or heartbeat times).

    A scan that included the device → seen_again. Two scans without it → confirmed.
    Otherwise → blocking (also while the agent is offline or its scans fail)."""
    if device.blocked_at is None:
        return "none"
    if device.block_seen_at is not None:
        return "seen_again"
    if (device.block_misses or 0) >= BLOCK_CONFIRM_SCANS:
        return "confirmed"
    return "blocking"


def count_block_scans(
    db: Session, site_id: uuid.UUID, scanned: set[str], sent_at: datetime, now: datetime
) -> None:
    """Count one device scan against each blocked device of the site. Only a scan the agent
    sent after the block counts: one already on its way when the admin tapped "I've blocked
    it" says nothing about the router's block list."""
    for device in db.scalars(
        select(Device).where(
            Device.site_id == site_id,
            Device.blocked_at.is_not(None),
            Device.blocked_at < sent_at,
            Device.block_seen_at.is_(None),
        )
    ):
        if device.mac in scanned:
            device.block_seen_at = now
        else:
            device.block_misses = (device.block_misses or 0) + 1


def firmware_due(tick: CheckupTick) -> datetime:
    return tick.ticked_at + FIRMWARE_DUE_AFTER


# ---------------------------------------------------------------- router check results


def upsert(db: Session, site_id: uuid.UUID, items: Iterable[SecurityCheckIn]) -> int:
    """Store the latest result per kind; an older result never replaces a newer one (an outbox
    batch can arrive after a "Check again" answer). Returns how many results were stored."""
    latest: dict[SecurityCheckKind, SecurityCheckIn] = {}
    for item in items:  # one row per kind: Postgres refuses an upsert that hits a row twice
        if item.kind not in latest or item.checked_at > latest[item.kind].checked_at:
            latest[item.kind] = item
    if not latest:
        return 0
    stmt = pg_insert(SecurityCheck).values(
        [
            {
                "id": uuid.uuid4(),
                "site_id": site_id,
                "kind": item.kind,
                "ok": item.ok,
                "detail": item.detail,
                "checked_at": item.checked_at,
            }
            for item in latest.values()
        ]
    )
    db.execute(
        stmt.on_conflict_do_update(
            constraint="uq_security_checks_site_id_kind",
            set_={
                "ok": stmt.excluded.ok,
                "detail": stmt.excluded.detail,
                "checked_at": stmt.excluded.checked_at,
            },
            where=SecurityCheck.checked_at <= stmt.excluded.checked_at,
        )
    )
    return len(latest)


def latest_checks(db: Session, site_id: uuid.UUID) -> dict[SecurityCheckKind, SecurityCheck]:
    return {
        c.kind: c for c in db.scalars(select(SecurityCheck).where(SecurityCheck.site_id == site_id))
    }


def health_flags(db: Session, site_id: uuid.UUID, now: datetime) -> dict[str, bool]:
    """HealthInputs' router-check fields, from results checked in the last 48 hours."""
    bad = {
        kind
        for kind, c in latest_checks(db, site_id).items()
        if not c.ok and now - c.checked_at <= RESULT_FRESH_FOR
    }
    return {
        "dns_mismatch": SecurityCheckKind.dns in bad,
        "upnp_on": SecurityCheckKind.upnp in bad,
        "admin_http": SecurityCheckKind.admin_http in bad,
    }


# ---------------------------------------------------------------- the checklist


def _plural(n: int, word: str) -> str:
    return f"{n} {word}" if n == 1 else f"{n} {word}s"


def _device_name(d: Device) -> str:
    return d.custom_name or d.hostname or d.vendor or d.mac


def router_vendor(db: Session, site: Site) -> str | None:
    """The gateway's maker (from its MAC OUI), or else the newest device typed as a router."""
    if site.gateway_ip is not None:
        vendor = db.scalar(
            select(Device.vendor).where(Device.site_id == site.id, Device.ip == site.gateway_ip)
        )
        if vendor:
            return vendor
    return db.scalar(
        select(Device.vendor)
        .where(
            Device.site_id == site.id,
            Device.device_type == DeviceType.router,
            Device.vendor.is_not(None),
        )
        .order_by(Device.last_seen_at.desc())
        .limit(1)
    )


def _ports_checked_at(
    db: Session, site_id: uuid.UUID, checks: dict[SecurityCheckKind, SecurityCheck]
) -> datetime | None:
    """When the ports were last checked: a port check or Check again that finished, a router
    check (it runs with the daily port check), or a port seen open."""
    times = [c.checked_at for c in checks.values()]
    times.append(
        db.scalar(
            select(func.max(Command.finished_at)).where(
                Command.site_id == site_id,
                Command.type.in_(("port_check", "security_check")),
                Command.status == CommandStatus.done,
            )
        )
    )
    times.append(
        db.scalar(
            select(func.max(PortFinding.last_seen_at))
            .join(Device, Device.id == PortFinding.device_id)
            .where(Device.site_id == site_id)
        )
    )
    times = [t for t in times if t is not None]
    return max(times) if times else None


def _verified(
    key: str, checked_at: datetime | None, ok: bool, stale: bool, done: str, attention: str,
    device_id: uuid.UUID | None = None,
) -> CheckupItem:
    if checked_at is None:
        status, summary = "unknown", UNKNOWN_SUMMARY
    elif stale:
        status, summary = "stale", STALE_SUMMARY
    else:
        status, summary = ("done", done) if ok else ("attention", attention)
    return CheckupItem(
        key=key, group="verified", status=status, title=TITLES[key], summary=summary,
        checked_at=checked_at, device_id=device_id if status == "attention" else None,
    )


def build(db: Session, site: Site, now: datetime) -> CheckupOut:
    """The site's Checkup as the app shows it."""
    stale = site_stale(site, now)
    checks = latest_checks(db, site.id)
    items: list[CheckupItem] = []

    # Risky services: any device with a risky port open (web admin pages are information only).
    risky = list(
        db.execute(
            select(PortFinding.device_id, func.count())
            .join(Device, Device.id == PortFinding.device_id)
            .where(
                Device.site_id == site.id,
                PortFinding.resolved_at.is_(None),
                PortFinding.port.not_in(INFO_PORTS),
            )
            .group_by(PortFinding.device_id)
            .order_by(func.count().desc(), PortFinding.device_id)
        ).all()
    )
    n = len(risky)
    items.append(_verified(
        "ports", _ports_checked_at(db, site.id, checks), not risky, stale,
        "No device has remote desktop, file sharing, Telnet, FTP or screen sharing open.",
        f"{_plural(n, 'device')} {'has' if n == 1 else 'have'} a risky service open: turn it "
        "off on that device.",
        device_id=risky[0][0] if risky else None,
    ))

    # Devices reviewed: nobody new left unreviewed.
    last_scan, review = db.execute(
        select(
            func.max(Device.last_seen_at),
            func.count().filter(
                Device.baseline.is_(False),
                Device.trusted.is_(False),
                identity.current_sql(now),  # older devices are hidden, so they don't count
            ),
        ).where(Device.site_id == site.id)
    ).one()
    items.append(_verified(
        "devices_reviewed", site.last_scan_at or last_scan, not review, stale,
        "Every device on the network has been reviewed.",
        f"{_plural(review, 'new device')} to review: say whose each one is in Devices.",
    ))

    for kind in (SecurityCheckKind.upnp, SecurityCheckKind.admin_http, SecurityCheckKind.dns):
        c = checks.get(kind)
        done, attention = CHECK_SUMMARY[kind.value]
        items.append(_verified(
            kind.value, c.checked_at if c else None, bool(c and c.ok), stale, done, attention
        ))

    # Manual items, ticked by an owner or admin.
    ticks = {
        t.key.value: (t, name)
        for t, name in db.execute(
            select(CheckupTick, User.display_name)
            .outerjoin(User, User.id == CheckupTick.ticked_by)
            .where(CheckupTick.site_id == site.id)
        ).all()
    }
    for key in MANUAL:
        tick, name = ticks.get(key, (None, None))
        due = firmware_due(tick) if tick and key == CheckupKey.firmware.value else None
        status = "done" if tick and (due is None or now < due) else "attention"
        summary = MANUAL_SUMMARY[key]
        if due is not None and status == "attention":
            summary = "It's been 90 days: check the router's settings page for an update again."
        items.append(CheckupItem(
            key=key, group="manual", status=status, title=TITLES[key], summary=summary,
            ticked_by_name=name if tick else None, ticked_at=tick.ticked_at if tick else None,
            due_at=due,
        ))

    # One item per reported or blocked device.
    devices = db.execute(
        select(Device, User.display_name)
        .outerjoin(User, User.id == Device.reported_by)
        .where(
            Device.site_id == site.id,
            Device.reported_at.is_not(None) | Device.blocked_at.is_not(None),
        )
        .order_by(func.coalesce(Device.reported_at, Device.blocked_at), Device.id)
    ).all()
    for device, reporter in devices:
        item = _device_item(device, reporter, site.scan_interval_s)
        since = device.blocked_at or device.reported_at
        if item.status == "done" and since is not None and now - since > DONE_DEVICE_KEPT_FOR:
            continue  # done a week ago: off the list, so it doesn't grow forever
        items.append(item)

    verified_times = [i.checked_at for i in items if i.group == "verified" and i.checked_at]
    return CheckupOut(
        items=items,
        done=sum(1 for i in items if i.status == "done"),
        total=len(items),
        last_checked_at=max(verified_times) if verified_times else None,
        router_vendor=router_vendor(db, site),
    )


def _device_item(
    device: Device, reporter: str | None, scan_interval_s: float | None
) -> CheckupItem:
    name = _device_name(device)
    state = block_state(device)
    if device.reported_at is None:
        who = "Not recognised."
    else:
        who = f"Reported by {reporter or 'someone no longer in this Circle'}."
    if device.trusted or state == "confirmed":
        status = "done"
        summary = "Marked as trusted." if device.trusted else (
            "Blocked, confirmed: the scans haven't seen it since you blocked it."
        )
    elif state == "blocking":
        minutes = round(BLOCK_CONFIRM_SCANS * (scan_interval_s or 300) / 60)
        status = "attention"
        summary = f"{who} Blocking: waiting for two scans without it (about {minutes} min)."
    elif state == "seen_again":
        status = "attention"
        summary = "Still on the network after it was blocked: try the steps again."
    else:
        status = "attention"
        summary = f"{who} Find out whose it is, or block it on your router."
    return CheckupItem(
        key=f"reported:{device.id}", group="device", status=status,
        title=f"Unrecognised device: {name}", summary=summary, device_id=device.id,
    )
