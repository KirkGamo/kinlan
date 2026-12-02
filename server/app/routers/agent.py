"""The agent API: pairing, ingest, the command long-poll and command results (Sections 1.1,
1.2, 3.6 and 4.3).

Every upload doubles as a heartbeat. A resent batch (same batch_id) is acknowledged but stored
only once, so the agent can retry freely after a dropped connection.
"""

import secrets
import time
import uuid
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Query, Request
from pydantic import ValidationError
from sqlalchemy import insert, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert

from app import alerts, checkup, ports
from app import device_identity as identity
from app.agent_auth import CurrentAgent, GzipRoute, check_version
from app.agent_schemas import (
    CommandBatch,
    CommandOut,
    CommandResultIn,
    IngestIn,
    IngestOut,
    PairIn,
    PairOut,
    PortCheckIn,
    SecurityCheckResult,
)
from app.commands import expire_stale, to_out
from app.deps import DB
from app.device_types import infer_type
from app.errors import ApiError
from app.models import (
    Agent,
    Command,
    CommandStatus,
    DetectedBy,
    Device,
    IngestBatch,
    Outage,
    PairingCode,
    PingSample,
    PingTest,
    Site,
    SiteStatus,
)
from app.ratelimit import (
    INGEST_LIMIT,
    count_pairing_failure,
    ip_key,
    limiter,
    pairing_failures_left,
)
from app.schemas import ErrorOut
from app.security import keyed_hash, sha256_hex

FUTURE_TOLERANCE = timedelta(minutes=5)
# The agent's outbox keeps 7 days; anything older (or further ahead than FUTURE_TOLERANCE) is a
# broken clock. Out-of-range samples, new outages and diagnoses are dropped, not the batch;
# an outage end in the future is clamped to now (the outage is real, its end can't be later).
MAX_AGE = timedelta(days=8)
DEFAULT_SCAN_INTERVAL = timedelta(minutes=5)  # for agents that don't report their own
MAX_WAIT = 25

router = APIRouter(
    prefix="/agent",
    tags=["agent"],
    route_class=GzipRoute,
    responses={401: {"model": ErrorOut}, 426: {"model": ErrorOut}},
)


# ---------------------------------------------------------------- pairing


@router.post(
    "/pair", response_model=PairOut, responses={404: {"model": ErrorOut}, 429: {"model": ErrorOut}}
)
@limiter.limit("10/minute", key_func=ip_key)
def pair(request: Request, body: PairIn, db: DB) -> PairOut:
    """Swap a 6-digit pairing code for this agent's token. Re-pairing a site replaces its agent."""
    check_version(body.agent_version)
    if not pairing_failures_left():
        raise ApiError(
            429,
            "pairing_busy",
            "Too many wrong pairing codes were tried just now. Wait a minute and try again.",
        )
    now = datetime.now(UTC)
    code = db.scalar(
        select(PairingCode)
        .where(
            PairingCode.code_hash == keyed_hash(body.code),
            PairingCode.used_at.is_(None),
            PairingCode.expires_at > now,
        )
        .with_for_update()
    )
    if code is None:
        count_pairing_failure()
        raise ApiError(
            404,
            "pairing_code_invalid",
            "That code is wrong or expired. Make a new one in the app (codes last 10 minutes).",
        )
    code.used_at = now
    site = db.get(Site, code.site_id)
    db.execute(
        update(Agent)
        .where(Agent.site_id == site.id, Agent.revoked_at.is_(None))
        .values(revoked_at=now)
    )
    token = secrets.token_urlsafe(32)  # 32 random bytes, base64url
    agent = Agent(
        site_id=site.id,
        token_hash=sha256_hex(token),
        hostname=body.hostname,
        os=body.os,
        version=body.agent_version,
        last_seen_at=now,
    )
    db.add(agent)
    if body.network_cidr:
        site.cidr = body.network_cidr
    db.commit()
    return PairOut(agent_id=agent.id, agent_token=token, site_id=site.id, site_name=site.name)


# ---------------------------------------------------------------- ingest


def _store_devices(db: DB, site: Site, body: IngestIn, now: datetime) -> tuple[int, list[Device]]:
    """Upsert scanned devices. The site's first scan is its baseline (no alerts, no penalty)."""
    if not body.devices:
        return 0, []
    first_scan = db.scalar(select(Device.id).where(Device.site_id == site.id).limit(1)) is None
    existing = {
        d.mac: d
        for d in db.scalars(
            select(Device).where(
                Device.site_id == site.id, Device.mac.in_([d.mac for d in body.devices])
            )
        )
    }
    # A private MAC that changed is the same device (alias history, then hostname): it keeps
    # its name, owner and trust, and it isn't new (app/device_identity.py).
    for mac, device in identity.match_unknown(db, site.id, body.devices, existing).items():
        identity.switch_mac(db, device, mac, now)
        existing[mac] = device
    gateway = str(body.netinfo.gateway) if body.netinfo and body.netinfo.gateway else None
    scan_every = (
        timedelta(seconds=body.scan_interval_s) if body.scan_interval_s else DEFAULT_SCAN_INTERVAL
    )
    offline_after = 2 * scan_every + timedelta(minutes=1)  # two missed scans
    new: list[Device] = []
    for item in body.devices:
        ip = str(item.ip) if item.ip else None
        device = existing.get(item.mac)
        if device is None:
            device = Device(
                site_id=site.id,
                mac=item.mac,
                baseline=first_scan,
                device_type=infer_type(item.vendor, item.hostname, is_gateway=ip == gateway),
                first_seen_at=now,
            )
            db.add(device)
            existing[item.mac] = device
            if not first_scan:
                new.append(device)
        device.ip = ip or device.ip
        device.hostname = item.hostname or device.hostname
        device.vendor = item.vendor or device.vendor
        device.last_seen_at, device.online = now, True
    db.flush()
    db.execute(
        update(Device)
        .where(Device.site_id == site.id, Device.last_seen_at < now - offline_after)
        .values(online=False)
    )
    site.last_scan_at = now
    if body.scan_interval_s:
        site.scan_interval_s = body.scan_interval_s
    checkup.count_block_scans(db, site.id, {d.mac for d in body.devices}, body.sent_at, now)
    return len(body.devices), new


def _in_window(ts: datetime, now: datetime) -> bool:
    return now - MAX_AGE <= ts <= now + FUTURE_TOLERANCE


def _store_outages(db: DB, site: Site, body: IngestIn, now: datetime) -> tuple[int, list[Outage]]:
    """Outages the agent recorded while it couldn't reach us; matched by start time.
    Also returns the ones that closed in this batch, for the back-online alert."""
    stored, closed = 0, []
    for item in body.outages:
        ended_at = item.ended_at
        if ended_at is not None and ended_at > now:
            ended_at = max(now, item.started_at)
        row = db.scalar(
            select(Outage).where(Outage.site_id == site.id, Outage.started_at == item.started_at)
        )
        if row is None and not _in_window(item.started_at, now):
            continue  # a broken clock; an outage we already have can still be closed
        if row is None:
            row = Outage(
                site_id=site.id,
                started_at=item.started_at,
                ended_at=ended_at,
                cause=item.cause,
                detected_by=DetectedBy.agent,
            )
            db.add(row)
            stored += 1
            if ended_at is not None:
                closed.append(row)
        elif row.ended_at is None and ended_at is not None:
            row.ended_at, row.cause = ended_at, item.cause
            stored += 1
            closed.append(row)
    return stored, closed


def _store_diagnoses(db: DB, site: Site, body: IngestIn, now: datetime) -> int:
    """Diagnoses the agent ran by itself join the site's diagnose history like any other run."""
    kept = [item for item in body.diagnoses if _in_window(item.finished_at, now)]
    for item in kept:
        db.add(
            Command(
                site_id=site.id,
                type="diagnose",
                params={"auto": True},
                status=CommandStatus.done,
                result=item.result,
                created_at=item.finished_at,
                finished_at=item.finished_at,
            )
        )
    return len(kept)


def _store_ports(
    db: DB, site: Site, body: IngestIn, now: datetime
) -> tuple[int, list[tuple[Device, int, str]]]:
    """Port findings from older agents (open ports only), then full port checks, which also
    resolve the ports that no longer answer. Returns the count and the risky newly open ports."""
    stored, newly_open = ports.apply(
        db, site, [ports.Open(f.mac, f.port, f.service) for f in body.port_findings], now
    )
    for check in body.port_checks:
        n, opened = port_check(db, site, check.macs, check.ports, check.open, now)
        stored, newly_open = stored + n, newly_open + opened
    return stored, newly_open


def _store_security_checks(db: DB, site: Site, body: IngestIn, now: datetime) -> int:
    """Router checks from the daily run (agent 1.4.0); older agents send none."""
    return checkup.upsert(
        db, site.id, [c for c in body.security_checks if _in_window(c.checked_at, now)]
    )


def port_check(db: DB, site: Site, macs, tried, found, now: datetime):
    """Apply one port check (from the outbox or a command result)."""
    return ports.apply(
        db,
        site,
        [ports.Open(f.mac, f.port, f.service) for f in found],
        now,
        checked={mac: set(tried) for mac in macs},
    )


@router.post("/ingest", response_model=IngestOut, responses={400: {"model": ErrorOut}})
@limiter.limit(INGEST_LIMIT)  # per agent (its token), not per IP
def ingest(request: Request, body: IngestIn, agent: CurrentAgent, db: DB) -> IngestOut:
    """One batch from the agent's outbox: ping samples, a device scan, closed outages and port
    findings. Also the heartbeat: the site becomes `online` and its last contact is updated."""
    check_version(body.agent_version)
    now = datetime.now(UTC)
    site = db.get(Site, agent.site_id)
    agent.version = body.agent_version

    fresh = db.scalar(
        pg_insert(IngestBatch)
        .values(batch_id=body.batch_id, agent_id=agent.id, received_at=now)
        .on_conflict_do_nothing()
        .returning(IngestBatch.batch_id)
    )
    was_unreachable = site.status == SiteStatus.unreachable
    site.last_seen_at = now
    site.status = SiteStatus.online
    if fresh is None:  # already stored; acknowledge so the agent deletes it from its outbox
        alerts.came_back(db, site, was_unreachable, [], now)
        db.commit()
        return IngestOut(status="duplicate")

    if body.netinfo:
        site.cidr = body.netinfo.cidr or site.cidr
        site.gateway_ip = str(body.netinfo.gateway) if body.netinfo.gateway else site.gateway_ip

    accepted = [s for s in body.samples if _in_window(s.ts, now)]
    if accepted:
        db.execute(
            insert(PingSample),
            [
                {
                    "site_id": site.id,
                    "target": s.target,
                    "ip": str(s.ip),
                    "ts": s.ts,
                    "rtt_ms": s.rtt_ms if s.ok else None,
                    "ok": s.ok,
                }
                for s in accepted
            ],
        )
    devices, new_devices = _store_devices(db, site, body, now)
    outages, closed = _store_outages(db, site, body, now)
    ports, newly_open = _store_ports(db, site, body, now)
    diagnoses = _store_diagnoses(db, site, body, now)
    security_checks = _store_security_checks(db, site, body, now)
    db.flush()
    alerts.new_devices(db, site, new_devices, now)
    alerts.risky_ports(db, site, newly_open, now)
    alerts.came_back(db, site, was_unreachable, closed, now)
    if accepted:
        alerts.thresholds(db, site, now)
    db.commit()
    return IngestOut(
        status="stored",
        samples=len(accepted),
        rejected_samples=len(body.samples) - len(accepted),
        devices=devices,
        new_devices=len(new_devices),
        outages=outages,
        port_findings=ports,
        diagnoses=diagnoses,
        security_checks=security_checks,
    )


# ---------------------------------------------------------------- commands


@router.get("/commands", response_model=CommandBatch)
def poll_commands(
    agent: CurrentAgent,
    db: DB,
    wait: int = Query(20, ge=0, le=MAX_WAIT, description="Seconds to hold the request open"),
) -> CommandBatch:
    """Long-poll: returns as soon as a command is waiting, or an empty list after `wait` s.
    Returned commands are marked `running`."""
    deadline = time.monotonic() + wait
    site_id = agent.site_id
    db.commit()  # save the heartbeat before waiting
    while True:
        expired = expire_stale(db, site_id)
        picked = list(
            db.scalars(
                select(Command)
                .where(Command.site_id == site_id, Command.status == CommandStatus.pending)
                .order_by(Command.created_at)
                .limit(5)
                .with_for_update(skip_locked=True)
            )
        )
        for cmd in picked:
            cmd.status = CommandStatus.running
        if picked or expired:
            db.commit()
        else:
            # Nothing changed: roll back instead, so this second's no-op UPDATE doesn't count
            # as a write and clear the summary cache. No rows were locked, so nothing is lost.
            db.rollback()
        if picked or time.monotonic() >= deadline:
            return CommandBatch(commands=[to_out(c) for c in picked])
        time.sleep(1)


@router.post(
    "/commands/{command_id}/result",
    response_model=CommandOut,
    responses={404: {"model": ErrorOut}, 409: {"model": ErrorOut}},
)
def command_result(
    command_id: uuid.UUID, body: CommandResultIn, agent: CurrentAgent, db: DB
) -> CommandOut:
    """Report how a command went. A ping test result is also kept in the device's history; a
    port check's and a security check's results are applied at once."""
    cmd = db.get(Command, command_id)
    if cmd is None or cmd.site_id != agent.site_id:
        raise ApiError(404, "command_not_found", "No such command for this agent.")
    if cmd.status != CommandStatus.running:
        raise ApiError(409, "command_not_running", f"That command is already {cmd.status.value}.")
    now = datetime.now(UTC)
    cmd.status = CommandStatus.done if body.ok else CommandStatus.failed
    cmd.result = (
        body.result if body.ok else {"error": body.error or "The agent reported a failure."}
    )
    cmd.finished_at = now
    if (
        cmd.type == "ping_test"
        and body.ok
        and body.result
        and db.get(Device, uuid.UUID(cmd.params["device_id"])) is not None  # not forgotten
    ):
        r = body.result
        db.add(
            PingTest(
                device_id=uuid.UUID(cmd.params["device_id"]),
                ts=now,
                sent=int(r.get("sent", 0)),
                received=int(r.get("received", 0)),
                loss_pct=float(r.get("loss_pct", 0)),
                min_ms=r.get("min_ms"),
                avg_ms=r.get("avg_ms"),
                max_ms=r.get("max_ms"),
                jitter_ms=r.get("jitter_ms"),
            )
        )
    if cmd.type == "port_check" and body.ok and body.result:
        # Stored now, so the app shows the result at once instead of after the next upload.
        try:
            check = PortCheckIn.model_validate({"checked_at": now, **body.result})
        except ValidationError as exc:
            raise ApiError(400, "validation_error", "That port check result isn't valid.") from exc
        site = db.get(Site, cmd.site_id)
        _, newly_open = port_check(db, site, check.macs, check.ports, check.open, now)
        db.flush()
        alerts.risky_ports(db, site, newly_open, now)
    if cmd.type == "security_check" and body.ok and body.result:
        # "Check again": the port check and the router checks, stored at once like port_check.
        try:
            run = SecurityCheckResult.model_validate(body.result)
        except ValidationError as exc:
            raise ApiError(
                400, "validation_error", "That security check result isn't valid."
            ) from exc
        site = db.get(Site, cmd.site_id)
        if run.port_check is not None:
            pc = run.port_check
            _, newly_open = port_check(db, site, pc.macs, pc.ports, pc.open, now)
            db.flush()
            alerts.risky_ports(db, site, newly_open, now)
        checkup.upsert(
            db, site.id, [c for c in run.security_checks if _in_window(c.checked_at, now)]
        )
    db.commit()
    return to_out(cmd)
