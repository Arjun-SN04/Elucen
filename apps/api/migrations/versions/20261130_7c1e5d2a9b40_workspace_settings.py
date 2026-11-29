"""workspace description, starter questions and answer settings

Revision ID: 7c1e5d2a9b40
Revises: 41aa9c214224
Create Date: 2026-11-30 10:00:00.000000

"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "7c1e5d2a9b40"
down_revision: Union[str, Sequence[str], None] = "41aa9c214224"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column("workspaces", sa.Column("description", sa.Text(), nullable=True))
    op.add_column(
        "workspaces",
        sa.Column(
            "starter_questions", postgresql.JSONB(astext_type=sa.Text()), server_default="[]", nullable=False
        ),
    )
    op.add_column(
        "workspaces",
        sa.Column(
            "answer_settings", postgresql.JSONB(astext_type=sa.Text()), server_default="{}", nullable=False
        ),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column("workspaces", "answer_settings")
    op.drop_column("workspaces", "starter_questions")
    op.drop_column("workspaces", "description")
