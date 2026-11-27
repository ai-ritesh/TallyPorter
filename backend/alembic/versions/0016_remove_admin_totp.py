from alembic import op

revision = "0016_remove_admin_totp"
down_revision = "0015_admin_totp"
branch_labels = None
depends_on = None


def upgrade():
    op.drop_column("users", "last_totp_counter")


def downgrade():
    # The counter was only used by the removed authenticator flow.
    import sqlalchemy as sa

    op.add_column("users", sa.Column("last_totp_counter", sa.BigInteger(), nullable=True))
