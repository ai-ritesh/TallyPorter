"""Store product GST rates and sale tax snapshots."""
from alembic import op
import sqlalchemy as sa

revision = "0010_product_gst"
down_revision = "0009_product_qr_gst"
branch_labels = None
depends_on = None

def upgrade():
    op.add_column("products", sa.Column("gst_rate", sa.Numeric(5, 2), nullable=False, server_default="0"))
    op.add_column("retail_transactions", sa.Column("tax_type", sa.String(16), nullable=True))
    op.add_column("retail_transaction_items", sa.Column("gst_rate", sa.Numeric(5, 2), nullable=True))
    op.add_column("retail_transaction_items", sa.Column("tax_amount", sa.Numeric(20, 2), nullable=True))

def downgrade():
    op.drop_column("retail_transaction_items", "tax_amount")
    op.drop_column("retail_transaction_items", "gst_rate")
    op.drop_column("retail_transactions", "tax_type")
    op.drop_column("products", "gst_rate")
