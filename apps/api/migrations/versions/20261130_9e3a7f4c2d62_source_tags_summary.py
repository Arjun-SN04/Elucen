"""source tags and summary

Revision ID: 9e3a7f4c2d62
Revises: 8d2f6e3b1c51
Create Date: 2026-11-30 14:00:00.000000

"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "9e3a7f4c2d62"
down_revision: Union[str, Sequence[str], None] = "8d2f6e3b1c51"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column(
        "sources",
        sa.Column("tags", postgresql.JSONB(astext_type=sa.Text()), server_default="[]", nullable=False),
    )
    op.add_column("sources", sa.Column("summary", sa.Text(), nullable=True))
    # Filtering by tag uses JSONB containment (tags @> '["x"]').
    op.create_index("ix_sources_tags", "sources", ["tags"], postgresql_using="gin")


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index("ix_sources_tags", table_name="sources")
    op.drop_column("sources", "summary")
    op.drop_column("sources", "tags")
