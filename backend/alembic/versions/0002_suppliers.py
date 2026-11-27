"""Create tenant-scoped suppliers."""

from alembic import op
import sqlalchemy as sa

revision = "0002_suppliers"
down_revision = "0001_phase1_baseline"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "suppliers",
        sa.Column("id", sa.String(40), primary_key=True),
        sa.Column("business_id", sa.String(128), nullable=False),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("phone", sa.String(24), nullable=True),
        sa.Column("opening_balance", sa.Numeric(20, 2), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
    )
    op.create_index("ix_suppliers_business_id", "suppliers", ["business_id"])


def downgrade() -> None:
    op.drop_index("ix_suppliers_business_id", table_name="suppliers")
    op.drop_table("suppliers")
