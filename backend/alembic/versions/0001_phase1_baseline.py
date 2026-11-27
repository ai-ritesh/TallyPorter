"""Establish the migration baseline for the Phase 1 foundation."""

revision = "0001_phase1_baseline"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Record the baseline before business tables are introduced."""


def downgrade() -> None:
    """Remove the baseline revision from Alembic's version history."""
