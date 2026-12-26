from __future__ import annotations
import uuid
from datetime import datetime, timezone
from sqlalchemy import (Boolean, Column, DateTime, Float, ForeignKey, Index,
                        Integer, JSON, String, Text, UniqueConstraint)
from sqlalchemy.orm import relationship
from .database import Base

def _uuid() -> str:
    return str(uuid.uuid4())

def _now() -> datetime:
    return datetime.now(timezone.utc)

class User(Base):
    __tablename__ = "users"
    id = Column(String(36), primary_key=True, default=_uuid)
    email = Column(String(255), unique=True, nullable=False, index=True)
    hashed_password = Column(String(512), nullable=False)
    full_name = Column(String(255), default="")
    role = Column(String(32), default="trader")  # trader | admin
    is_active = Column(Boolean, default=True)
    totp_secret = Column(String(128), nullable=True)
    totp_enabled = Column(Boolean, default=False)
    created_at = Column(DateTime(timezone=True), default=_now)
    updated_at = Column(DateTime(timezone=True), default=_now, onupdate=_now)
    sessions = relationship("UserSession", back_populates="user", cascade="all, delete-orphan")
    accounts = relationship("BrokerAccount", back_populates="user", cascade="all, delete-orphan")

class UserSession(Base):
    __tablename__ = "user_sessions"
    id = Column(String(36), primary_key=True, default=_uuid)
    user_id = Column(String(36), ForeignKey("users.id"), nullable=False, index=True)
    refresh_token_hash = Column(String(512), nullable=False)
    user_agent = Column(String(512), default="")
    ip_address = Column(String(64), default="")
    expires_at = Column(DateTime(timezone=True), nullable=False)
    revoked = Column(Boolean, default=False)
    created_at = Column(DateTime(timezone=True), default=_now)
    user = relationship("User", back_populates="sessions")

class BrokerAccount(Base):
    __tablename__ = "broker_accounts"
    __table_args__ = (UniqueConstraint("user_id", "alias", name="uq_user_alias"),)
    id = Column(String(36), primary_key=True, default=_uuid)
    user_id = Column(String(36), ForeignKey("users.id"), nullable=False, index=True)
    alias = Column(String(128), nullable=False)
    broker_name = Column(String(128), default="")
    broker_server = Column(String(255), default="")
    gateway_url = Column(String(512), default="")
    gateway_token_enc = Column(Text, nullable=True)  # encrypted at rest (Fernet); never returned by API
    account_login_masked = Column(String(64), default="")
    account_type = Column(String(32), default="DEMO")  # DEMO | REAL
    margin_mode = Column(String(16), default="HEDGING")  # HEDGING | NETTING
    currency = Column(String(16), default="USD")
    leverage = Column(Integer, default=100)
    group_name = Column(String(128), default="Default")
    trading_mode = Column(String(16), default="MANUAL")  # MANUAL | AI_SIGNAL_ONLY | SEMI_AUTO | FULL_AUTO
    execution_enabled = Column(Boolean, default=True)
    status = Column(String(32), default="DISCONNECTED")
    last_error = Column(Text, nullable=True)
    last_sync_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=_now)
    user = relationship("User", back_populates="accounts")
    settings = relationship("BrokerAccountSettings", back_populates="account", cascade="all, delete-orphan", uselist=False)
    risk = relationship("RiskSettings", back_populates="account", cascade="all, delete-orphan", uselist=False)
    symbol_mappings = relationship("SymbolMapping", back_populates="account", cascade="all, delete-orphan")

class BrokerAccountSettings(Base):
    __tablename__ = "broker_account_settings"
    id = Column(String(36), primary_key=True, default=_uuid)
    account_id = Column(String(36), ForeignKey("broker_accounts.id"), nullable=False, unique=True)
    strategy_config = Column(JSON, default=dict)
    automation_enabled = Column(Boolean, default=False)
    automation_paused = Column(Boolean, default=False)
    emergency_stop = Column(Boolean, default=False)
    max_daily_trades = Column(Integer, default=50)
    account = relationship("BrokerAccount", back_populates="settings")

class SymbolMapping(Base):
    __tablename__ = "broker_symbol_mappings"
    id = Column(String(36), primary_key=True, default=_uuid)
    account_id = Column(String(36), ForeignKey("broker_accounts.id"), nullable=False, index=True)
    canonical = Column(String(32), nullable=False)
    broker_symbol = Column(String(32), nullable=False)
    __table_args__ = (UniqueConstraint("account_id", "canonical", name="uq_account_canonical"),)
    account = relationship("BrokerAccount", back_populates="symbol_mappings")

class RiskSettings(Base):
    __tablename__ = "risk_settings"
    id = Column(String(36), primary_key=True, default=_uuid)
    account_id = Column(String(36), ForeignKey("broker_accounts.id"), nullable=False, unique=True)
    risk_per_trade_pct = Column(Float, default=1.0)
    capital_base = Column(String(16), default="EQUITY")  # EQUITY | BALANCE
    max_daily_loss_pct = Column(Float, default=3.0)
    max_weekly_loss_pct = Column(Float, default=6.0)
    max_monthly_loss_pct = Column(Float, default=10.0)
    max_drawdown_pct = Column(Float, default=15.0)
    max_open_positions = Column(Integer, default=5)
    max_exposure_pct = Column(Float, default=50.0)
    max_lot = Column(Float, default=5.0)
    max_spread_points = Column(Float, default=300.0)
    max_slippage_points = Column(Float, default=50.0)
    max_consecutive_losses = Column(Integer, default=5)
    max_risk_per_symbol_pct = Column(Float, default=2.0)
    min_margin_level_pct = Column(Float, default=150.0)
    account = relationship("BrokerAccount", back_populates="risk")

class TradingOrder(Base):
    __tablename__ = "trading_orders"
    id = Column(String(36), primary_key=True, default=_uuid)
    idempotency_key = Column(String(128), unique=True, nullable=False, index=True)
    account_id = Column(String(36), ForeignKey("broker_accounts.id"), nullable=False, index=True)
    client_order_id = Column(String(128), default="")
    broker_order_id = Column(String(64), default="")
    broker_deal_id = Column(String(64), default="")
    symbol = Column(String(32), nullable=False)
    side = Column(String(8), nullable=False)  # BUY | SELL
    order_type = Column(String(24), default="MARKET")
    requested_volume = Column(Float, nullable=False)
    executed_volume = Column(Float, default=0.0)
    requested_price = Column(Float, nullable=True)
    execution_price = Column(Float, nullable=True)
    sl = Column(Float, default=0.0)
    tp = Column(Float, default=0.0)
    magic_number = Column(Integer, default=0)
    comment = Column(String(255), default="")
    status = Column(String(24), default="CREATED", index=True)
    retcode = Column(Integer, nullable=True)
    error_message = Column(Text, nullable=True)
    source = Column(String(16), default="MANUAL")  # MANUAL | AI | AUTO
    strategy_name = Column(String(128), default="")
    created_at = Column(DateTime(timezone=True), default=_now)
    updated_at = Column(DateTime(timezone=True), default=_now, onupdate=_now)
    executed_at = Column(DateTime(timezone=True), nullable=True)

class TradingPosition(Base):
    __tablename__ = "trading_positions"
    id = Column(String(36), primary_key=True, default=_uuid)
    account_id = Column(String(36), ForeignKey("broker_accounts.id"), nullable=False, index=True)
    broker_ticket = Column(String(64), nullable=False, index=True)
    symbol = Column(String(32), nullable=False)
    side = Column(String(8), nullable=False)
    volume = Column(Float, nullable=False)
    entry_price = Column(Float, nullable=False)
    current_price = Column(Float, default=0.0)
    sl = Column(Float, default=0.0)
    tp = Column(Float, default=0.0)
    floating_pnl = Column(Float, default=0.0)
    swap = Column(Float, default=0.0)
    commission = Column(Float, default=0.0)
    magic_number = Column(Integer, default=0)
    strategy_name = Column(String(128), default="")
    risk_amount = Column(Float, default=0.0)
    opened_at = Column(DateTime(timezone=True), nullable=True)
    last_sync_at = Column(DateTime(timezone=True), default=_now)

class TradingDeal(Base):
    __tablename__ = "trading_deals"
    id = Column(String(36), primary_key=True, default=_uuid)
    account_id = Column(String(36), ForeignKey("broker_accounts.id"), nullable=False, index=True)
    broker_deal_id = Column(String(64), index=True)
    order_id = Column(String(64), default="")
    symbol = Column(String(32), nullable=False)
    side = Column(String(8), nullable=False)
    volume = Column(Float, nullable=False)
    price = Column(Float, nullable=False)
    profit = Column(Float, default=0.0)
    commission = Column(Float, default=0.0)
    swap = Column(Float, default=0.0)
    magic_number = Column(Integer, default=0)
    strategy_name = Column(String(128), default="")
    deal_time = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=_now)

class StrategySignal(Base):
    __tablename__ = "strategy_signals"
    id = Column(String(36), primary_key=True, default=_uuid)
    account_id = Column(String(36), ForeignKey("broker_accounts.id"), nullable=True, index=True)
    symbol = Column(String(32), nullable=False, index=True)
    timeframe = Column(String(8), nullable=False)
    engine_scores = Column(JSON, default=dict)
    direction = Column(String(16), default="NEUTRAL")
    score = Column(Float, default=0.0)
    confidence = Column(Float, default=0.0)
    market_regime = Column(String(32), default="UNKNOWN")
    explanation = Column(Text, default="")
    valid_until = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=_now)

class RiskEvent(Base):
    __tablename__ = "risk_events"
    id = Column(String(36), primary_key=True, default=_uuid)
    account_id = Column(String(36), ForeignKey("broker_accounts.id"), nullable=True, index=True)
    rule_name = Column(String(128), nullable=False)
    reason = Column(Text, nullable=False)
    blocked = Column(Boolean, default=True)
    created_at = Column(DateTime(timezone=True), default=_now)

class EquitySnapshot(Base):
    __tablename__ = "account_equity_snapshots"
    id = Column(String(36), primary_key=True, default=_uuid)
    account_id = Column(String(36), ForeignKey("broker_accounts.id"), nullable=False, index=True)
    balance = Column(Float, default=0.0)
    equity = Column(Float, default=0.0)
    floating_pnl = Column(Float, default=0.0)
    margin = Column(Float, default=0.0)
    margin_free = Column(Float, default=0.0)
    margin_level = Column(Float, default=0.0)
    created_at = Column(DateTime(timezone=True), default=_now, index=True)

class AlertRecord(Base):
    __tablename__ = "alerts"
    id = Column(String(36), primary_key=True, default=_uuid)
    user_id = Column(String(36), ForeignKey("users.id"), nullable=True, index=True)
    alert_type = Column(String(64), nullable=False)
    title = Column(String(255), nullable=False)
    message = Column(Text, default="")
    severity = Column(String(16), default="INFO")
    is_read = Column(Boolean, default=False)
    created_at = Column(DateTime(timezone=True), default=_now)

class AuditLog(Base):
    __tablename__ = "audit_logs"
    id = Column(String(36), primary_key=True, default=_uuid)
    user_id = Column(String(36), ForeignKey("users.id"), nullable=True, index=True)
    action = Column(String(128), nullable=False)
    target = Column(String(255), default="")
    detail = Column(JSON, default=dict)
    ip_address = Column(String(64), default="")
    created_at = Column(DateTime(timezone=True), default=_now)

class BacktestRun(Base):
    __tablename__ = "backtest_runs"
    id = Column(String(36), primary_key=True, default=_uuid)
    user_id = Column(String(36), ForeignKey("users.id"), nullable=True, index=True)
    symbol = Column(String(32), nullable=False)
    timeframe = Column(String(8), nullable=False)
    strategy_name = Column(String(128), nullable=False)
    parameters = Column(JSON, default=dict)
    metrics = Column(JSON, default=dict)
    trades = Column(JSON, default=list)
    created_at = Column(DateTime(timezone=True), default=_now)

class SystemSetting(Base):
    __tablename__ = "system_settings"
    key = Column(String(128), primary_key=True)
    value = Column(JSON, default=dict)
    updated_at = Column(DateTime(timezone=True), default=_now, onupdate=_now)
