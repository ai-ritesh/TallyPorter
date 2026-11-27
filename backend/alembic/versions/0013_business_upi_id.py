"""Add a per-business UPI payment address."""
from alembic import op
import sqlalchemy as sa

revision = '0013_business_upi_id'
down_revision = '0012_purchase_documents'
branch_labels = None
depends_on = None

def upgrade():
    op.add_column('businesses', sa.Column('upi_id', sa.String(128), nullable=True))

def downgrade():
    op.drop_column('businesses', 'upi_id')
