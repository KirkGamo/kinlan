"""devices.owner_set: whether anyone said whose a device is (#96).

Without it, a device nobody has looked at and one marked "Shared" both had no owner, so the app
showed "Shared" as chosen for every new device.

Revision ID: 0004
Revises: 0003
Create Date: 2026-11-29 13:00:00

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0004"
down_revision: str | None = "0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "devices", sa.Column("owner_set", sa.Boolean(), server_default=sa.false(), nullable=False)
    )
    # A device with a person already had its question answered.
    op.execute("UPDATE devices SET owner_set = true WHERE owner_user_id IS NOT NULL")


def downgrade() -> None:
    op.drop_column("devices", "owner_set")
