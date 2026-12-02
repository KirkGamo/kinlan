"""Per-member alert mutes: no push of a kind until a time (Alerts management, Plan A).

memberships gains mute_outages_until, mute_devices_until, mute_security_until and
mute_performance_until (timestamptz, null = not muted).

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-02 10:00:00

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0006"
down_revision: str | None = "0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

COLUMNS = (
    "mute_outages_until",
    "mute_devices_until",
    "mute_security_until",
    "mute_performance_until",
)


def upgrade() -> None:
    for name in COLUMNS:
        op.add_column("memberships", sa.Column(name, sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    for name in reversed(COLUMNS):
        op.drop_column("memberships", name)
