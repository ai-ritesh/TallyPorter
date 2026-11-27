"""Add optional customer details to sale receipts."""

from alembic import op
import sqlalchemy as sa

revision = "0008_sale_customer_details"
down_revision = "0007_expenses"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("retail_transactions", sa.Column("customer_name", sa.String(120), nullable=True))
    op.add_column("retail_transactions", sa.Column("customer_phone", sa.String(24), nullable=True))


def downgrade() -> None:
    op.drop_column("retail_transactions", "customer_phone")
    op.drop_column("retail_transactions", "customer_name")
