from alembic import context
from sqlalchemy import create_engine, pool, text

from app.core.config import Settings
from app.database.base import Base
from app.modules.suppliers import models as supplier_models  # Register metadata.
from app.modules.products import models as product_models
from app.modules.inventory import models as inventory_models
from app.modules.transactions import models as transaction_models
from app.modules.auth import models as auth_models
from app.modules.expenses import models as expense_models
from app.database.session import require_database_url


def run_migrations_offline() -> None:
    context.configure(
        dialect_name="postgresql",
        target_metadata=Base.metadata,
        literal_binds=True,
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    engine = create_engine(
        require_database_url(Settings()),
        poolclass=pool.NullPool,
        hide_parameters=True,
    )
    try:
        # Own the outer transaction: the lock query starts a transaction before
        # Alembic configures its context, so Alembic will not commit it for us.
        with engine.begin() as connection:
            if connection.dialect.name == "postgresql":
                connection.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": 70811017})
            context.configure(connection=connection, target_metadata=Base.metadata)
            with context.begin_transaction():
                context.run_migrations()
    finally:
        engine.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
