"""Bodies for the device endpoints (Section 4.3, Devices)."""

import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints

from app.models import DeviceType


class DeviceOwner(BaseModel):
    user_id: uuid.UUID
    display_name: str


class LastPing(BaseModel):
    """The newest ping test, in short: the map colours a device's link with it while it's fresh."""

    ts: datetime
    received: int
    loss_pct: float
    avg_ms: float | None


class DeviceOut(BaseModel):
    id: uuid.UUID
    site_id: uuid.UUID
    display_name: str = Field(description="Custom name, else hostname, else manufacturer, else MAC")
    custom_name: str | None
    hostname: str | None
    vendor: str | None
    mac: str
    ip: str | None
    device_type: DeviceType
    owner: DeviceOwner | None
    owner_set: bool = Field(
        False, description="Someone said whose it is; with no owner that means Shared, else unset"
    )
    trusted: bool
    baseline: bool = Field(description="Found by the first scan after pairing")
    needs_review: bool = Field(description="Joined after the baseline and nobody trusted it yet")
    online: bool
    first_seen_at: datetime
    last_seen_at: datetime
    open_risky_ports: int
    is_agent: bool = Field(
        False, description="The PC running this site's agent (matched by its hostname)"
    )
    reported_by_name: str | None = Field(
        None, description="Who reported they don't recognise it; cleared when trusted"
    )
    reported_at: datetime | None = None
    blocked_at: datetime | None = Field(None, description="When an admin blocked it on the router")
    block_state: Literal["none", "blocking", "confirmed", "seen_again"] = Field(
        "none",
        description="blocking: waiting for two scans without it; confirmed: not seen since; "
        "seen_again: seen after it was blocked",
    )
    last_ping: LastPing | None = Field(
        None, description="The newest ping test, in short (the detail also has last_ping_test)"
    )
    has_aliases: bool = Field(
        False,
        description="It used other (private) MACs before; KinLAN recognises it by its name",
    )
    old: bool = Field(
        False,
        description="Not seen for 30 days (7 for a private MAC): hidden unless include_old",
    )


class DeviceList(BaseModel):
    items: list[DeviceOut]
    next_cursor: str | None = None
    old_count: int = Field(
        0,
        description="Older devices on the site (not seen for 30 days, 7 for a private MAC); "
        "they're in items only with ?include_old=true",
    )


class PortFindingOut(BaseModel):
    port: int
    service: str
    info: bool = False  # a web admin page (80, 8080): shown, but not counted as a risk
    first_seen_at: datetime
    last_seen_at: datetime


class PingTestOut(BaseModel):
    id: uuid.UUID
    ts: datetime
    sent: int
    received: int
    loss_pct: float
    min_ms: float | None
    avg_ms: float | None
    max_ms: float | None
    jitter_ms: float | None


class DeviceDetail(DeviceOut):
    risky_ports: list[PortFindingOut]
    last_ping_test: PingTestOut | None


class PingTestList(BaseModel):
    items: list[PingTestOut]
    next_cursor: str | None = None


Name = Annotated[str, StringConstraints(strip_whitespace=True, max_length=80)]


class DeviceReview(BaseModel):
    """Several new devices at once (#96): mark them trusted, say whose they are, or both. Like
    DevicePatch, only what you send changes; `owner_user_id: null` makes them shared."""

    device_ids: list[uuid.UUID] = Field(min_length=1, max_length=500)
    owner_user_id: uuid.UUID | None = None
    trusted: bool | None = None


class DeviceReviewOut(BaseModel):
    updated: int


class DeviceBlockIn(BaseModel):
    """true: "I've blocked it" on the router (the scans then confirm it); false: Undo."""

    blocked: bool


class DevicePatch(BaseModel):
    """Only the fields you send change. Send `null` to clear a custom name or to make a device
    shared."""

    custom_name: Name | None = None
    device_type: DeviceType | None = None
    owner_user_id: uuid.UUID | None = None
    trusted: bool | None = None
