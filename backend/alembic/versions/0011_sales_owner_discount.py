"""Track salesperson and product discounts."""
from alembic import op
import sqlalchemy as sa
revision = "0011_sales_owner_discount"
down_revision = "0010_product_gst"
branch_labels = None
depends_on = None

def upgrade():
    op.add_column("retail_transactions", sa.Column("salesperson_id", sa.String(40), nullable=True))
    op.create_index("ix_salesperson_sales", "retail_transactions", ["business_id", "salesperson_id", "occurred_at"])
    op.add_column("products", sa.Column("discount_rate", sa.Numeric(5, 2), nullable=False, server_default="0"))

def downgrade():
    op.drop_column("products", "discount_rate")
    op.drop_index("ix_salesperson_sales", table_name="retail_transactions")
    op.drop_column("retail_transactions", "salesperson_id")
