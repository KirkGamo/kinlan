"""The Security Checkup: router check results, ticked manual items, reported and blocked devices.

- security_checks: the latest UPnP, router-HTTP-admin and DNS result per site (upserted).
- checkup_ticks: manual items an owner or admin marked as done.
- devices.reported_by / reported_at: "I don't recognise this"; devices.blocked_at: "I've
  blocked it" on the router, which the scans then confirm (block_misses, block_seen_at).
- sites.last_scan_at / scan_interval_s: the newest device scan and the agent's scan interval.

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-01 10:00:00

"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0005"
down_revision: str | None = "0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

KIND = postgresql.ENUM("upnp", "admin_http", "dns", name="security_check_kind", create_type=False)
KEY = postgresql.ENUM(
    "admin_password", "wifi_encryption", "wps", "firmware", name="checkup_key", create_type=False
)


def upgrade() -> None:
    bind = op.get_bind()
    KIND.create(bind, checkfirst=True)
    KEY.create(bind, checkfirst=True)
    op.create_table(
        "security_checks",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("site_id", sa.UUID(), nullable=False),
        sa.Column("kind", KIND, nullable=False),
        sa.Column("ok", sa.Boolean(), nullable=False),
        sa.Column("detail", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("checked_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["site_id"],
            ["sites.id"],
            name=op.f("fk_security_checks_site_id_sites"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_security_checks")),
        sa.UniqueConstraint("site_id", "kind", name="uq_security_checks_site_id_kind"),
    )
    op.create_table(
        "checkup_ticks",
        sa.Column("site_id", sa.UUID(), nullable=False),
        sa.Column("key", KEY, nullable=False),
        sa.Column("ticked_by", sa.UUID(), nullable=True),
        sa.Column(
            "ticked_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["site_id"],
            ["sites.id"],
            name=op.f("fk_checkup_ticks_site_id_sites"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["ticked_by"],
            ["users.id"],
            name=op.f("fk_checkup_ticks_ticked_by_users"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("site_id", "key", name=op.f("pk_checkup_ticks")),
    )
    op.add_column("devices", sa.Column("reported_by", sa.UUID(), nullable=True))
    op.add_column("devices", sa.Column("reported_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("devices", sa.Column("blocked_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column(
        "devices",
        sa.Column("block_misses", sa.Integer(), server_default=sa.text("0"), nullable=False),
    )
    op.add_column(
        "devices", sa.Column("block_seen_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column("sites", sa.Column("last_scan_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("sites", sa.Column("scan_interval_s", sa.Float(), nullable=True))
    op.create_index("ix_devices_reported_by", "devices", ["reported_by"])
    op.create_foreign_key(
        op.f("fk_devices_reported_by_users"),
        "devices",
        "users",
        ["reported_by"],
        ["id"],
        ondelete="SET NULL",
    )


def downgrade() -> None:
    op.drop_constraint(op.f("fk_devices_reported_by_users"), "devices", type_="foreignkey")
    op.drop_index("ix_devices_reported_by", table_name="devices")
    op.drop_column("sites", "scan_interval_s")
    op.drop_column("sites", "last_scan_at")
    op.drop_column("devices", "block_seen_at")
    op.drop_column("devices", "block_misses")
    op.drop_column("devices", "blocked_at")
    op.drop_column("devices", "reported_at")
    op.drop_column("devices", "reported_by")
    op.drop_table("checkup_ticks")
    op.drop_table("security_checks")
    bind = op.get_bind()
    KEY.drop(bind, checkfirst=True)
    KIND.drop(bind, checkfirst=True)
