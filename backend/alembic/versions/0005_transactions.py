"""Create purchases and sales."""

from alembic import op
import sqlalchemy as sa

revision = "0005_transactions"
down_revision = "0004_inventory"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "retail_transactions",
        sa.Column("id", sa.String(40), primary_key=True),
        sa.Column("business_id", sa.String(128), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("supplier_id", sa.String(40), sa.ForeignKey("suppliers.id")),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("total", sa.Numeric(20, 2), nullable=False),
        sa.Column("payment_method", sa.String(16)),
        sa.Column("note", sa.Text()),
    )
    op.create_index("ix_transactions_business_kind_date", "retail_transactions", ["business_id", "kind", "occurred_at"])
    op.create_table(
        "retail_transaction_items",
        sa.Column("id", sa.String(40), primary_key=True),
        sa.Column("business_id", sa.String(128), nullable=False),
        sa.Column("transaction_id", sa.String(40), sa.ForeignKey("retail_transactions.id"), nullable=False),
        sa.Column("product_id", sa.String(40), sa.ForeignKey("products.id"), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("quantity", sa.Numeric(20, 3), nullable=False),
        sa.Column("unit", sa.String(24), nullable=False),
        sa.Column("unit_price", sa.Numeric(20, 2), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("retail_transaction_items")
    op.drop_index("ix_transactions_business_kind_date", table_name="retail_transactions")
    op.drop_table("retail_transactions")
