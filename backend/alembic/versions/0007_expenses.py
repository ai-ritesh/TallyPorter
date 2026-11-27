"""Create the expense ledger."""

from alembic import op
import sqlalchemy as sa

revision = "0007_expenses"
down_revision = "0006_authentication"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "expenses",
        sa.Column("id", sa.String(40), primary_key=True),
        sa.Column("business_id", sa.String(128), nullable=False),
        sa.Column("category", sa.String(80), nullable=False),
        sa.Column("description", sa.String(500), nullable=False),
        sa.Column("amount", sa.Numeric(20, 2), nullable=False),
        sa.Column("expense_date", sa.Date(), nullable=False),
    )
    op.create_index("ix_expenses_business_date", "expenses", ["business_id", "expense_date"])


def downgrade() -> None:
    op.drop_index("ix_expenses_business_date", table_name="expenses")
    op.drop_table("expenses")
