"""databases: properties, rows and views

Revision ID: d7e1f4a5b6c7
Revises: c6d0e3f4a5b6
Create Date: 2026-12-05 09:00:00.000000

"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "d7e1f4a5b6c7"
down_revision: Union[str, Sequence[str], None] = "c6d0e3f4a5b6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _timestamps() -> list[sa.Column]:
    return [
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    ]


def upgrade() -> None:
    """Upgrade schema."""
    op.execute("ALTER TYPE usage_kind ADD VALUE IF NOT EXISTS 'ai_column'")
    for table, extra in (
        ("db_properties", [sa.Column("type", sa.String(length=20), nullable=False)]),
        ("db_views", [sa.Column("type", sa.String(length=20), nullable=False)]),
    ):
        op.create_table(
            table,
            sa.Column("id", sa.Uuid(), nullable=False),
            sa.Column("workspace_id", sa.Uuid(), nullable=False),
            sa.Column("database_id", sa.Uuid(), nullable=False),
            sa.Column("name", sa.String(length=200), nullable=False),
            *extra,
            sa.Column("config", postgresql.JSONB(astext_type=sa.Text()), server_default="{}", nullable=False),
            sa.Column("position", sa.String(length=128), nullable=False),
            *_timestamps(),
            sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
            sa.ForeignKeyConstraint(["database_id"], ["pages.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index(f"ix_{table}_database_position", table, ["database_id", "position"])

    op.create_table(
        "db_rows",
        sa.Column("page_id", sa.Uuid(), nullable=False),
        sa.Column("database_id", sa.Uuid(), nullable=False),
        sa.Column("workspace_id", sa.Uuid(), nullable=False),
        sa.Column("values", postgresql.JSONB(astext_type=sa.Text()), server_default="{}", nullable=False),
        sa.Column("ai_meta", postgresql.JSONB(astext_type=sa.Text()), server_default="{}", nullable=False),
        sa.ForeignKeyConstraint(["page_id"], ["pages.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["database_id"], ["pages.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("page_id"),
    )
    op.create_index("ix_db_rows_database_id", "db_rows", ["database_id"])


def downgrade() -> None:
    """Downgrade schema. (Postgres can't drop an enum value; 'ai_column' stays, unused.)"""
    op.drop_index("ix_db_rows_database_id", table_name="db_rows")
    op.drop_table("db_rows")
    for table in ("db_views", "db_properties"):
        op.drop_index(f"ix_{table}_database_position", table_name=table)
        op.drop_table(table)
