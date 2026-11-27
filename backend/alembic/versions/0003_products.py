"""Create tenant-scoped products."""

from alembic import op
import sqlalchemy as sa

revision = "0003_products"
down_revision = "0002_suppliers"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "products",
        sa.Column("id", sa.String(40), primary_key=True),
        sa.Column("business_id", sa.String(128), nullable=False),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("sku", sa.String(64)),
        sa.Column("unit", sa.String(24), nullable=False),
        sa.Column("selling_price", sa.Numeric(20, 2), nullable=False),
        sa.Column("reorder_level", sa.Numeric(20, 3), nullable=False),
        sa.Column("current_stock", sa.Numeric(20, 3), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
    )
    op.create_index("ix_products_business_id", "products", ["business_id"])


def downgrade() -> None:
    op.drop_index("ix_products_business_id", table_name="products")
    op.drop_table("products")
