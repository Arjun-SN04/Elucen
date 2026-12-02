"""more source types: pptx, xlsx, csv, epub, audio, video

Revision ID: b5c9d2e3f4a5
Revises: a4b8c1d2e3f4
Create Date: 2026-12-02 10:00:00.000000

"""

from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "b5c9d2e3f4a5"
down_revision: Union[str, Sequence[str], None] = "a4b8c1d2e3f4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

NEW_TYPES = ("pptx", "xlsx", "csv", "epub", "audio", "video")


def upgrade() -> None:
    """Upgrade schema."""
    with op.get_context().autocommit_block():
        for value in NEW_TYPES:
            op.execute(f"ALTER TYPE source_type ADD VALUE IF NOT EXISTS '{value}'")


def downgrade() -> None:
    """Postgres can't drop enum values; nothing to undo."""
