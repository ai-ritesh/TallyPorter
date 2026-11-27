"""Track sale payment status and manual UPI confirmation."""

from alembic import op
import sqlalchemy as sa


revision = "0017_sale_payment_status"
down_revision = "0016_remove_admin_totp"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("retail_transactions", sa.Column("payment_status", sa.String(20), nullable=True))
    op.add_column("retail_transactions", sa.Column("payment_confirmed_at", sa.DateTime(timezone=True), nullable=True))
    op.execute("UPDATE retail_transactions SET payment_status = 'unverified' WHERE kind = 'sale'")


def downgrade() -> None:
    op.drop_column("retail_transactions", "payment_confirmed_at")
    op.drop_column("retail_transactions", "payment_status")
