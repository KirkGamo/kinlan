"""Devices: list, detail, edit and ping-test history (Section 4.3; docs/design/briefs.md, 2).

Any member reads and can report a device they don't recognise; admins and owners rename, set the
type or owner, mark devices trusted, and record that they blocked one on the router. Marking a
device trusted resolves its open "new device" and "reported" alerts and clears the report.
"""

import uuid
from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter, Query, Response
from sqlalchemy import case, delete, func, select, tuple_, update

from app import alerts, checkup, cursors
from app import device_identity as identity
from app.authz import require_device, require_site
from app.deps import DB, CurrentUser
from app.device_schemas import (
    DeviceBlockIn,
    DeviceDetail,
    DeviceList,
    DeviceOut,
    DeviceOwner,
    DevicePatch,
    DeviceReview,
    DeviceReviewOut,
    LastPing,
    PingTestList,
    PingTestOut,
    PortFindingOut,
)
from app.errors import ApiError
from app.models import (
    Agent,
    Alert,
    Device,
    DeviceMac,
    Membership,
    PingTest,
    PortFinding,
    Role,
    Site,
    User,
)
from app.ports import INFO_PORTS, is_risky
from app.schemas import ErrorOut

router = APIRouter(
    tags=["devices"],
    responses={401: {"model": ErrorOut}, 403: {"model": ErrorOut}, 404: {"model": ErrorOut}},
)


def display_name(d: Device) -> str:
    return d.custom_name or d.hostname or d.vendor or d.mac


def _risky_counts(db: DB, device_ids: list[uuid.UUID]) -> dict[uuid.UUID, int]:
    if not device_ids:
        return {}
    rows = db.execute(
        select(PortFinding.device_id, func.count())
        .where(
            PortFinding.device_id.in_(device_ids),
            PortFinding.resolved_at.is_(None),
            PortFinding.port.not_in(INFO_PORTS),  # web admin pages are information, not risk
        )
        .group_by(PortFinding.device_id)
    ).all()
    return dict(rows)


def _last_pings(db: DB, device_ids: list[uuid.UUID]) -> dict[uuid.UUID, LastPing]:
    """Each device's newest ping test, in one query."""
    if not device_ids:
        return {}
    newest = (
        select(PingTest.device_id, func.max(PingTest.ts).label("ts"))
        .where(PingTest.device_id.in_(device_ids))
        .group_by(PingTest.device_id)
        .subquery()
    )
    rows = db.scalars(
        select(PingTest).join(
            newest, (PingTest.device_id == newest.c.device_id) & (PingTest.ts == newest.c.ts)
        )
    )
    return {
        t.device_id: LastPing(ts=t.ts, received=t.received, loss_pct=t.loss_pct, avg_ms=t.avg_ms)
        for t in rows
    }


def _with_aliases(db: DB, device_ids: list[uuid.UUID]) -> set[uuid.UUID]:
    """Devices that used other MACs before (their alias history has a MAC that isn't theirs now)."""
    if not device_ids:
        return set()
    return set(
        db.scalars(
            select(DeviceMac.device_id)
            .join(Device, Device.id == DeviceMac.device_id)
            .where(DeviceMac.device_id.in_(device_ids), DeviceMac.mac != Device.mac)
            .distinct()
        )
    )


def _short(name: str | None) -> str | None:
    """`LAPTOP-01.lan` and `laptop-01` are the same machine: compare the bare, lowercased name."""
    return name.split(".")[0].strip().lower() or None if name else None


def _agent_names(db: DB, site_id: uuid.UUID) -> set[str]:
    """Hostnames of the site's active agents, as each reported when it paired."""
    names = db.scalars(
        select(Agent.hostname).where(Agent.site_id == site_id, Agent.revoked_at.is_(None))
    )
    return {n for n in (_short(h) for h in names) if n}


def _out(
    d: Device,
    owner: User | None,
    risky: int,
    agents: set[str] = frozenset(),
    reporter: str | None = None,
    aliases: set[uuid.UUID] = frozenset(),
    now: datetime | None = None,
) -> dict:
    return {
        "id": d.id,
        "site_id": d.site_id,
        "display_name": display_name(d),
        "custom_name": d.custom_name,
        "hostname": d.hostname,
        "vendor": d.vendor,
        "mac": d.mac,
        "ip": str(d.ip) if d.ip is not None else None,
        "device_type": d.device_type,
        "owner": DeviceOwner(user_id=owner.id, display_name=owner.display_name) if owner else None,
        "owner_set": d.owner_set or owner is not None,
        "trusted": d.trusted,
        "baseline": d.baseline,
        "needs_review": not d.baseline and not d.trusted,
        "online": d.online,
        "first_seen_at": d.first_seen_at,
        "last_seen_at": d.last_seen_at,
        "open_risky_ports": risky,
        "is_agent": _short(d.hostname) in agents,
        "reported_by_name": reporter if d.reported_at else None,
        "reported_at": d.reported_at,
        "blocked_at": d.blocked_at,
        "block_state": checkup.block_state(d),
        "has_aliases": d.id in aliases,
        "old": identity.is_old(d, now or datetime.now(UTC)),
    }


def _reporters(db: DB, devices: list[Device]) -> dict[uuid.UUID, str]:
    ids = {d.reported_by for d in devices if d.reported_by}
    if not ids:
        return {}
    return dict(db.execute(select(User.id, User.display_name).where(User.id.in_(ids))).all())


@router.get("/sites/{site_id}/devices", response_model=DeviceList)
def list_devices(
    site_id: uuid.UUID,
    user: CurrentUser,
    db: DB,
    status: Literal["all", "online", "offline", "review"] = "all",
    owner: Literal["any", "me", "shared"] = "any",
    include_old: bool = False,
) -> DeviceList:
    """Devices on a site: needs-review first, then online, then offline; by name within each.

    Older devices (not seen for 30 days, 7 for a private MAC) are left out and counted in
    `old_count`; with `include_old=true` they follow the others, flagged `old`."""
    site = require_site(db, user, site_id, Role.viewer)
    now = datetime.now(UTC)
    old = identity.old_sql(now)
    query = (
        select(Device, User)
        .outerjoin(User, User.id == Device.owner_user_id)
        .where(Device.site_id == site.id)
    )
    if not include_old:
        query = query.where(~old)
    review = (Device.baseline.is_(False)) & (Device.trusted.is_(False))
    if status == "online":
        query = query.where(Device.online.is_(True))
    elif status == "offline":
        query = query.where(Device.online.is_(False))
    elif status == "review":
        query = query.where(review)
    if owner == "me":
        query = query.where(Device.owner_user_id == user.id)
    elif owner == "shared":
        query = query.where(Device.owner_user_id.is_(None))
    name = func.lower(func.coalesce(Device.custom_name, Device.hostname, Device.vendor, Device.mac))
    query = query.order_by(case((old, 1), else_=0), case((review, 0), else_=1),
                           Device.online.desc(), name)
    rows = db.execute(query).all()
    old_count = db.scalar(
        select(func.count()).where(Device.site_id == site.id, old)
    )
    aliases = _with_aliases(db, [d.id for d, _ in rows])
    risky = _risky_counts(db, [d.id for d, _ in rows])
    agents = _agent_names(db, site.id)
    names = _reporters(db, [d for d, _ in rows])
    pings = _last_pings(db, [d.id for d, _ in rows])
    return DeviceList(
        items=[
            DeviceOut(
                **_out(d, u, risky.get(d.id, 0), agents, names.get(d.reported_by), aliases, now),
                last_ping=pings.get(d.id),
            )
            for d, u in rows
        ],
        old_count=old_count,
    )


def _detail(db: DB, d: Device) -> DeviceDetail:
    owner = db.get(User, d.owner_user_id) if d.owner_user_id else None
    ports = list(
        db.scalars(
            select(PortFinding)
            .where(PortFinding.device_id == d.id, PortFinding.resolved_at.is_(None))
            .order_by(PortFinding.port)
        )
    )
    last = db.scalars(
        select(PingTest).where(PingTest.device_id == d.id).order_by(PingTest.ts.desc()).limit(1)
    ).first()
    return DeviceDetail(
        **_out(
            d,
            owner,
            sum(is_risky(p.port) for p in ports),
            _agent_names(db, d.site_id),
            _reporters(db, [d]).get(d.reported_by),
            _with_aliases(db, [d.id]),
        ),
        risky_ports=[
            PortFindingOut(
                port=p.port,
                service=p.service,
                info=not is_risky(p.port),
                first_seen_at=p.first_seen_at,
                last_seen_at=p.last_seen_at,
            )
            for p in ports
        ],
        last_ping_test=PingTestOut.model_validate(last, from_attributes=True) if last else None,
        last_ping=LastPing.model_validate(last, from_attributes=True) if last else None,
    )


@router.get("/devices/{device_id}", response_model=DeviceDetail)
def get_device(device_id: uuid.UUID, user: CurrentUser, db: DB) -> DeviceDetail:
    """One device with its open risky ports and its latest ping test."""
    return _detail(db, require_device(db, user, device_id, Role.viewer))


@router.patch(
    "/devices/{device_id}", response_model=DeviceDetail, responses={400: {"model": ErrorOut}}
)
def update_device(
    device_id: uuid.UUID, body: DevicePatch, user: CurrentUser, db: DB
) -> DeviceDetail:
    """Rename, set the type or owner, or mark trusted. Admins and owners."""
    device = require_device(db, user, device_id, Role.admin)
    sent = body.model_fields_set
    if "custom_name" in sent:
        device.custom_name = body.custom_name or None  # an empty name clears it
    if "device_type" in sent and body.device_type is not None:
        device.device_type = body.device_type
    if "owner_user_id" in sent:
        _check_owner(db, db.get(Site, device.site_id), body.owner_user_id)
    _review(db, device, sent, body.owner_user_id, body.trusted)
    db.commit()
    return _detail(db, device)


@router.delete("/devices/{device_id}", status_code=204, response_class=Response)
def forget_device(device_id: uuid.UUID, user: CurrentUser, db: DB) -> Response:
    """Forget a device: it, its earlier MACs, ping tests and port findings are deleted and its
    open alerts resolved. If it comes back, it shows up as new. Admins and owners."""
    device = require_device(db, user, device_id, Role.admin)
    ref = str(device.id)
    db.execute(
        update(Alert)
        .where(
            Alert.site_id == device.site_id,
            (Alert.subject_ref == ref) | Alert.subject_ref.like(f"{ref}:%"),
            Alert.resolved_at.is_(None),
        )
        .values(resolved_at=datetime.now(UTC))
    )
    # Aliases, ping tests and port findings go with it (ON DELETE CASCADE).
    db.execute(delete(Device).where(Device.id == device.id))
    db.commit()
    return Response(status_code=204)


@router.post(
    "/sites/{site_id}/devices/review",
    response_model=DeviceReviewOut,
    responses={400: {"model": ErrorOut}, 404: {"model": ErrorOut}},
)
def review_devices(
    site_id: uuid.UUID, body: DeviceReview, user: CurrentUser, db: DB
) -> DeviceReviewOut:
    """Mark several devices trusted and/or say whose they are, in one request (#96: 37 new
    devices to review, one sheet each). Admins and owners; every device must be on this site."""
    site = require_site(db, user, site_id, Role.admin)
    ids = set(body.device_ids)
    devices = list(db.scalars(select(Device).where(Device.site_id == site.id, Device.id.in_(ids))))
    if len(devices) != len(ids):
        raise ApiError(404, "device_not_found", "One or more of those devices isn't on this site.")
    sent = body.model_fields_set
    if "owner_user_id" in sent:
        _check_owner(db, site, body.owner_user_id)
    for device in devices:
        _review(db, device, sent, body.owner_user_id, body.trusted)
    db.commit()
    return DeviceReviewOut(updated=len(devices))


def _check_owner(db: DB, site: Site, owner_user_id: uuid.UUID | None) -> None:
    if owner_user_id is not None and db.get(Membership, (site.circle_id, owner_user_id)) is None:
        raise ApiError(
            400, "owner_not_member", "A device can only belong to someone in this Circle."
        )


def _review(
    db: DB, device: Device, sent: set[str], owner_user_id: uuid.UUID | None, trusted: bool | None
) -> None:
    """Apply "whose is it" and "trusted" to one device (owner already checked)."""
    if "owner_user_id" in sent:
        device.owner_user_id = owner_user_id
        device.owner_set = True
    if "trusted" in sent and trusted is not None:
        device.trusted = trusted
        if trusted:  # the person reviewed it: its "someone new joined" alert is done
            device.reported_by = device.reported_at = None  # and so is any report of it
            db.execute(
                update(Alert)
                .where(
                    Alert.site_id == device.site_id,
                    Alert.type.in_(("new_device", "device_reported")),
                    Alert.subject_ref == str(device.id),
                    Alert.resolved_at.is_(None),
                )
                .values(resolved_at=datetime.now(UTC))
            )


@router.post("/devices/{device_id}/report", response_model=DeviceDetail)
def report_device(device_id: uuid.UUID, user: CurrentUser, db: DB) -> DeviceDetail:
    """Report a device you don't recognise. Any member, viewers included. The device is tagged
    with who reported it and the Circle's owners and admins get one alert; reporting a device
    that's already reported changes nothing, and a trusted device can't be reported (409)."""
    device = require_device(db, user, device_id, Role.viewer)
    if device.trusted:
        raise ApiError(409, "device_trusted", "This device is already marked as trusted.")
    now = datetime.now(UTC)
    # Only the request that sets the report raises the alert, even when two arrive at once.
    claimed = db.scalar(
        update(Device)
        .where(Device.id == device.id, Device.reported_at.is_(None))
        .values(reported_by=user.id, reported_at=now)
        .returning(Device.id)
    )
    if claimed is not None:
        db.refresh(device)
        alerts.device_reported(db, db.get(Site, device.site_id), device, user.display_name, now)
    db.commit()
    db.refresh(device)
    return _detail(db, device)


@router.post("/devices/{device_id}/block", response_model=DeviceDetail)
def block_device(
    device_id: uuid.UUID, body: DeviceBlockIn, user: CurrentUser, db: DB
) -> DeviceDetail:
    """Record that an admin blocked the device on the router ("I've blocked it"), or Undo.
    KinLAN doesn't block anything itself: the scans confirm the device is gone (block_state).
    Owners and admins. Blocking again restarts the confirmation."""
    device = require_device(db, user, device_id, Role.admin)
    device.blocked_at = datetime.now(UTC) if body.blocked else None
    device.block_misses, device.block_seen_at = 0, None
    db.commit()
    return _detail(db, device)


@router.get("/devices/{device_id}/ping-tests", response_model=PingTestList)
def ping_tests(
    device_id: uuid.UUID,
    user: CurrentUser,
    db: DB,
    limit: int = Query(20, ge=1, le=100),
    cursor: str | None = None,
) -> PingTestList:
    """The device's ping tests, newest first."""
    device = require_device(db, user, device_id, Role.viewer)
    query = select(PingTest).where(PingTest.device_id == device.id)
    if cursor:
        query = query.where(tuple_(PingTest.ts, PingTest.id) < tuple_(*cursors.decode(cursor)))
    rows = list(db.scalars(query.order_by(PingTest.ts.desc(), PingTest.id.desc()).limit(limit + 1)))
    more = len(rows) > limit
    rows = rows[:limit]
    return PingTestList(
        items=[PingTestOut.model_validate(t, from_attributes=True) for t in rows],
        next_cursor=cursors.encode(rows[-1].ts, rows[-1].id) if more and rows else None,
    )
