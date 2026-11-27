"""Employer boards + portal publish fields on jobs

Revision ID: 20260327_0005
Revises: 20260327_0004
Create Date: 2026-03-27

"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "20260327_0005"
down_revision: Union[str, None] = "20260327_0004"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "employer_boards",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("company_name", sa.String(length=255), nullable=False),
        sa.Column("ats_type", sa.String(length=40), nullable=False),
        sa.Column("board_token", sa.String(length=500), nullable=False),
        sa.Column("career_url", sa.String(length=1000), nullable=True),
        sa.Column("region_hint", sa.String(length=80), nullable=False),
        sa.Column("enabled", sa.Boolean(), nullable=False),
        sa.Column("last_crawled_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_status", sa.String(length=40), nullable=False),
        sa.Column("last_error", sa.Text(), nullable=False),
        sa.Column("jobs_found_last_run", sa.Integer(), nullable=False),
        sa.Column("crawl_priority", sa.Integer(), nullable=False),
        sa.Column("metadata_json", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("ats_type", "board_token", name="uq_employer_ats_token"),
    )
    op.create_index("ix_employer_boards_ats_type", "employer_boards", ["ats_type"])

    op.add_column(
        "jobs",
        sa.Column("portal_status", sa.String(length=40), nullable=False, server_default="discovered"),
    )
    op.add_column(
        "jobs",
        sa.Column("extracted_json", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default=sa.text("'{}'::jsonb")),
    )
    op.add_column(
        "jobs",
        sa.Column("qc_json", postgresql.JSONB(astext_type=sa.Text()), nullable=False, server_default=sa.text("'{}'::jsonb")),
    )
    op.add_column("jobs", sa.Column("employer_board_id", postgresql.UUID(as_uuid=True), nullable=True))
    op.add_column("jobs", sa.Column("published_at", sa.DateTime(timezone=True), nullable=True))
    op.create_index("ix_jobs_portal_status", "jobs", ["portal_status"])


def downgrade() -> None:
    op.drop_index("ix_jobs_portal_status", table_name="jobs")
    op.drop_column("jobs", "published_at")
    op.drop_column("jobs", "employer_board_id")
    op.drop_column("jobs", "qc_json")
    op.drop_column("jobs", "extracted_json")
    op.drop_column("jobs", "portal_status")
    op.drop_index("ix_employer_boards_ats_type", table_name="employer_boards")
    op.drop_table("employer_boards")
