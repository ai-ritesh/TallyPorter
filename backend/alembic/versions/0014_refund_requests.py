"""Add refund request tracking."""
from alembic import op
import sqlalchemy as sa

revision = '0014_refund_requests'
down_revision = '0013_business_upi_id'
branch_labels = None
depends_on = None

def upgrade():
    op.create_table('refund_requests', sa.Column('id', sa.String(40), primary_key=True), sa.Column('business_id', sa.String(128), nullable=False), sa.Column('sale_id', sa.String(40), sa.ForeignKey('retail_transactions.id'), nullable=False), sa.Column('product_id', sa.String(40), sa.ForeignKey('products.id'), nullable=False), sa.Column('quantity', sa.Numeric(20, 3), nullable=False), sa.Column('reason', sa.String(300), nullable=False), sa.Column('status', sa.String(20), nullable=False), sa.Column('requested_by', sa.String(40), nullable=False), sa.Column('created_at', sa.DateTime(timezone=True), nullable=False))
    op.create_index('ix_refund_requests_business_id', 'refund_requests', ['business_id'])

def downgrade():
    op.drop_table('refund_requests')
