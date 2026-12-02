"""The Security Checkup (plan 2026-12-01-actionable-security): the checklist and its ticks.

Any member reads the Checkup; owners and admins tick the manual items. "Check again" is the
`security_check` command (routers/commands.py).
"""

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter
from sqlalchemy.dialects.postgresql import insert as pg_insert

from app import checkup
from app.authz import require_site
from app.deps import DB, CurrentUser
from app.errors import ApiError
from app.models import CheckupKey, CheckupTick, Role
from app.schemas import CheckupOut, CheckupTickIn, ErrorOut

router = APIRouter(
    tags=["checkup"],
    responses={401: {"model": ErrorOut}, 403: {"model": ErrorOut}, 404: {"model": ErrorOut}},
)


@router.get("/sites/{site_id}/checkup", response_model=CheckupOut)
def get_checkup(site_id: uuid.UUID, user: CurrentUser, db: DB) -> CheckupOut:
    """The site's Security Checkup: verified, manual and reported-device items with their
    status, and how many are done."""
    site = require_site(db, user, site_id, Role.viewer)
    return checkup.build(db, site, datetime.now(UTC))


@router.put(
    "/sites/{site_id}/checkup/{key}",
    response_model=CheckupOut,
    responses={400: {"model": ErrorOut}},
)
def tick(
    site_id: uuid.UUID, key: str, body: CheckupTickIn, user: CurrentUser, db: DB
) -> CheckupOut:
    """Mark a manual item as done (again: firmware's 90 days restart) or not done yet. Owners
    and admins; only admin_password, wifi_encryption, wps and firmware can be ticked."""
    site = require_site(db, user, site_id, Role.admin)
    if key not in checkup.MANUAL:
        raise ApiError(
            400,
            "not_manual",
            "Only the router settings you change yourself can be marked as done.",
        )
    now = datetime.now(UTC)
    if body.done:
        stmt = pg_insert(CheckupTick).values(
            site_id=site.id, key=CheckupKey(key), ticked_by=user.id, ticked_at=now
        )
        db.execute(
            stmt.on_conflict_do_update(
                index_elements=["site_id", "key"], set_={"ticked_by": user.id, "ticked_at": now}
            )
        )
    else:
        row = db.get(CheckupTick, (site.id, CheckupKey(key)))
        if row is not None:
            db.delete(row)
    db.commit()
    return checkup.build(db, site, now)
