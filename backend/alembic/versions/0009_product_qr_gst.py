"""Add product expiry and GST details for receipts."""

from alembic import op
import sqlalchemy as sa

revision = "0009_product_qr_gst"
down_revision = "0008_sale_customer_details"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("products", sa.Column("expiry_date", sa.Date(), nullable=True))
    op.add_column("businesses", sa.Column("gstin", sa.String(15), nullable=True))
    op.add_column("retail_transactions", sa.Column("customer_gstin", sa.String(15), nullable=True))
    op.add_column("retail_transactions", sa.Column("seller_gstin", sa.String(15), nullable=True))


def downgrade() -> None:
    op.drop_column("retail_transactions", "seller_gstin")
    op.drop_column("retail_transactions", "customer_gstin")
    op.drop_column("businesses", "gstin")
    op.drop_column("products", "expiry_date")
