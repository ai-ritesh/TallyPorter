from alembic import op
import sqlalchemy as sa

revision = "0015_admin_totp"
down_revision = "0014_refund_requests"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("users", sa.Column("last_totp_counter", sa.BigInteger(), nullable=True))


def downgrade():
    op.drop_column("users", "last_totp_counter")
