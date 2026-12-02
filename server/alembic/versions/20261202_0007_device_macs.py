"""device_macs: the MACs a device has used, and a one-time merge of duplicated devices.

Phones with a private (randomised) MAC were stored as a new device each time the MAC changed.
The new table keeps a device's earlier MACs so the ingest recognises it; the data step merges
the devices already stored more than once (per site, private MAC, same non-generic hostname;
app/device_identity.py, merge_duplicates). It's idempotent: a second run finds no groups.

The downgrade drops the table; merged devices stay merged.

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-02 12:00:00

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0007"
down_revision: str | None = "0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "device_macs",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("device_id", sa.UUID(), nullable=False),
        sa.Column("site_id", sa.UUID(), nullable=False),
        sa.Column("mac", sa.String(length=17), nullable=False),
        sa.Column(
            "first_seen_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "last_seen_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["device_id"],
            ["devices.id"],
            name=op.f("fk_device_macs_device_id_devices"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["site_id"],
            ["sites.id"],
            name=op.f("fk_device_macs_site_id_sites"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_device_macs")),
        sa.UniqueConstraint("device_id", "mac", name="uq_device_macs_device_id_mac"),
        sa.UniqueConstraint("site_id", "mac", name="uq_device_macs_site_id_mac"),
    )
    from app.device_identity import merge_duplicates

    merge_duplicates(op.get_bind())


def downgrade() -> None:
    op.drop_table("device_macs")
