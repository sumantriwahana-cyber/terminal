"""Initial schema: users, sessions, broker accounts, risk, orders, positions,
deals, signals, risk events, equity snapshots, alerts, audit, backtests.
Revision ID: 0001_initial
"""
from alembic import op
import sqlalchemy as sa
from app.database import Base
from app import models  # noqa: F401

revision = "0001_initial"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Declarative create keeps this migration in lock-step with models.py.
    bind = op.get_bind()
    Base.metadata.create_all(bind=bind)


def downgrade() -> None:
    bind = op.get_bind()
    Base.metadata.drop_all(bind=bind)
