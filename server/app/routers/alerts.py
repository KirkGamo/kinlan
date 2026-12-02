"""Alerts and per-site alert settings (Sections 4.3 and 4.4).

Any member reads alerts; admins and owners acknowledge them and change thresholds.
Lists are newest first with cursor pagination (`?limit=50&cursor=…`), filter by kind
(`?kind=speed`) and carry the open counts per kind for the filter chips.
"""

import uuid
from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter, Query
from sqlalchemy import func, select, tuple_, update
from sqlalchemy.orm import Session

from app import cursors
from app.alerts import KINDS, AlertKind, kind_of, settings_for, types_of
from app.authz import require_site
from app.deps import DB, CurrentUser
from app.errors import ApiError
from app.models import Alert, Role
from app.schemas import (
    AlertAckIn,
    AlertAckOut,
    AlertCounts,
    AlertList,
    AlertOut,
    AlertSettingsOut,
    AlertSettingsPatch,
    ErrorOut,
)

router = APIRouter(
    tags=["alerts"],
    responses={401: {"model": ErrorOut}, 403: {"model": ErrorOut}, 404: {"model": ErrorOut}},
)


IS_OPEN = Alert.acked_at.is_(None) & Alert.resolved_at.is_(None)
DEVICE_TYPES = types_of("devices")  # resolved by reviewing the device, so never bulk-acknowledged


def open_counts(db: Session, site_id: uuid.UUID) -> AlertCounts:
    rows = db.execute(
        select(Alert.type, func.count())
        .where(Alert.site_id == site_id, IS_OPEN)
        .group_by(Alert.type)
    ).all()
    counts = dict.fromkeys(("all", *KINDS), 0)
    for type_, n in rows:
        counts["all"] += n
        if kind := kind_of(type_):
            counts[kind] += n
    return AlertCounts(**counts)


@router.get("/sites/{site_id}/alerts", response_model=AlertList)
def list_alerts(
    site_id: uuid.UUID,
    user: CurrentUser,
    db: DB,
    status: Literal["open", "resolved", "all"] = "all",
    kind: AlertKind | None = None,
    limit: int = Query(50, ge=1, le=200),
    cursor: str | None = None,
) -> AlertList:
    """`open` = not acknowledged and not resolved; `resolved` = acknowledged or resolved.
    `kind` keeps one kind; `counts` are the open alerts per kind, whatever the filters."""
    site = require_site(db, user, site_id, Role.viewer)
    query = select(Alert).where(Alert.site_id == site.id)
    if status == "open":
        query = query.where(IS_OPEN)
    elif status == "resolved":
        query = query.where(~IS_OPEN)
    if kind:
        query = query.where(Alert.type.in_(types_of(kind)))
    if cursor:
        query = query.where(tuple_(Alert.created_at, Alert.id) < tuple_(*cursors.decode(cursor)))
    rows = list(
        db.scalars(query.order_by(Alert.created_at.desc(), Alert.id.desc()).limit(limit + 1))
    )
    more = len(rows) > limit
    rows = rows[:limit]
    return AlertList(
        items=[AlertOut.model_validate(a) for a in rows],
        next_cursor=cursors.encode(rows[-1].created_at, rows[-1].id) if more and rows else None,
        counts=open_counts(db, site.id),
    )


@router.post("/sites/{site_id}/alerts/ack", response_model=AlertAckOut)
def acknowledge_many(
    site_id: uuid.UUID, body: AlertAckIn, user: CurrentUser, db: DB
) -> AlertAckOut:
    """Acknowledge many open alerts of this site at once. Admins and owners.

    Ids from another site, alerts already acknowledged or resolved, and device alerts (new or
    reported devices, resolved by reviewing the device) are skipped and not counted."""
    site = require_site(db, user, site_id, Role.admin)
    acked = db.execute(
        update(Alert)
        .where(
            Alert.site_id == site.id,
            Alert.id.in_(set(body.ids)),
            IS_OPEN,
            Alert.type.not_in(DEVICE_TYPES),
        )
        .values(acked_at=datetime.now(UTC), acked_by=user.id)
    ).rowcount
    db.commit()
    return AlertAckOut(acked=acked)


@router.post("/alerts/{alert_id}/ack", response_model=AlertOut)
def acknowledge(alert_id: uuid.UUID, user: CurrentUser, db: DB) -> AlertOut:
    """Acknowledge an alert ("I've seen it"). Admins and owners; doing it twice is harmless."""
    alert = db.get(Alert, alert_id)
    if alert is None:
        raise ApiError(404, "alert_not_found", "No such alert.")
    try:
        require_site(db, user, alert.site_id, Role.admin)
    except ApiError as exc:
        if exc.status == 404:
            raise ApiError(404, "alert_not_found", "No such alert.") from exc
        raise
    if alert.acked_at is None:
        alert.acked_at, alert.acked_by = datetime.now(UTC), user.id
        db.commit()
    return AlertOut.model_validate(alert)


@router.get("/sites/{site_id}/alert-settings", response_model=AlertSettingsOut)
def get_alert_settings(site_id: uuid.UUID, user: CurrentUser, db: DB) -> AlertSettingsOut:
    site = require_site(db, user, site_id, Role.viewer)
    settings = settings_for(db, site)
    db.commit()
    return AlertSettingsOut.model_validate(settings)


@router.patch("/sites/{site_id}/alert-settings", response_model=AlertSettingsOut)
def update_alert_settings(
    site_id: uuid.UUID, body: AlertSettingsPatch, user: CurrentUser, db: DB
) -> AlertSettingsOut:
    """Change when this site alerts. Admins and owners."""
    site = require_site(db, user, site_id, Role.admin)
    settings = settings_for(db, site)
    for field, value in body.model_dump(exclude_unset=True, exclude_none=True).items():
        setattr(settings, field, value)
    db.commit()
    return AlertSettingsOut.model_validate(settings)
