"""Store business-scoped purchase documents."""
from alembic import op
import sqlalchemy as sa

revision = "0012_purchase_documents"
down_revision = "0011_sales_owner_discount"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("purchase_documents", sa.Column("id", sa.String(40), primary_key=True),
        sa.Column("business_id", sa.String(128), nullable=False),
        sa.Column("purchase_id", sa.String(40), sa.ForeignKey("retail_transactions.id"), nullable=False),
        sa.Column("filename", sa.String(180), nullable=False), sa.Column("content_type", sa.String(32), nullable=False),
        sa.Column("content", sa.LargeBinary(), nullable=False), sa.Column("created_at", sa.DateTime(timezone=True), nullable=False))
    op.create_index("ix_purchase_documents_business_id", "purchase_documents", ["business_id"])
    op.create_index("ix_purchase_documents_purchase_id", "purchase_documents", ["purchase_id"])


def downgrade():
    op.drop_table("purchase_documents")
