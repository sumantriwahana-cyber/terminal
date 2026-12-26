from __future__ import annotations
from datetime import datetime
from typing import Any, Literal
from pydantic import BaseModel, EmailStr, Field

class RegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=10, max_length=128)
    full_name: str = ""

class LoginRequest(BaseModel):
    email: EmailStr
    password: str
    totp_code: str = ""

class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"

class RefreshRequest(BaseModel):
    refresh_token: str

class UserOut(BaseModel):
    id: str
    email: str
    full_name: str
    role: str
    is_active: bool
    totp_enabled: bool

class AccountCreate(BaseModel):
    alias: str = Field(min_length=1, max_length=128)
    broker_name: str = ""
    broker_server: str = ""
    gateway_url: str = ""
    gateway_token: str = ""
    account_login_masked: str = ""
    account_type: Literal["DEMO", "REAL"] = "DEMO"
    margin_mode: Literal["HEDGING", "NETTING"] = "HEDGING"
    currency: str = "USD"
    leverage: int = 100
    group_name: str = "Default"
    trading_mode: Literal["MANUAL", "AI_SIGNAL_ONLY", "SEMI_AUTO", "FULL_AUTO"] = "MANUAL"

class AccountUpdate(BaseModel):
    alias: str | None = None
    group_name: str | None = None
    trading_mode: Literal["MANUAL", "AI_SIGNAL_ONLY", "SEMI_AUTO", "FULL_AUTO"] | None = None
    execution_enabled: bool | None = None

class AccountOut(BaseModel):
    id: str
    alias: str
    broker_name: str
    broker_server: str
    gateway_url: str
    account_login_masked: str
    account_type: str
    margin_mode: str
    currency: str
    leverage: int
    group_name: str
    trading_mode: str
    execution_enabled: bool
    status: str
    last_error: str | None
    last_sync_at: datetime | None

class SymbolMappingIn(BaseModel):
    canonical: str
    broker_symbol: str

class OrderRequestIn(BaseModel):
    account_id: str
    symbol: str
    side: Literal["BUY", "SELL"]
    order_type: Literal["MARKET", "BUY_LIMIT", "SELL_LIMIT", "BUY_STOP", "SELL_STOP"] = "MARKET"
    volume: float = Field(default=0.0, ge=0, le=10000)  # 0 = risk-engine sized
    price: float | None = None
    sl: float = 0.0
    tp: float = 0.0
    magic_number: int = 0
    comment: str = ""
    idempotency_key: str = Field(min_length=8, max_length=128)
    source: Literal["MANUAL", "AI", "AUTO"] = "MANUAL"
    strategy_name: str = ""

class ModifyPositionIn(BaseModel):
    sl: float = 0.0
    tp: float = 0.0

class PartialCloseIn(BaseModel):
    fraction: float = Field(default=1.0, gt=0, le=1.0)
    reason: str = "MANUAL_CLOSE"

class RiskSettingsIn(BaseModel):
    risk_per_trade_pct: float = Field(default=1.0, gt=0, le=20)
    capital_base: Literal["EQUITY", "BALANCE"] = "EQUITY"
    max_daily_loss_pct: float = 3.0
    max_weekly_loss_pct: float = 6.0
    max_monthly_loss_pct: float = 10.0
    max_drawdown_pct: float = 15.0
    max_open_positions: int = 5
    max_exposure_pct: float = 50.0
    max_lot: float = 5.0
    max_spread_points: float = 300.0
    max_slippage_points: float = 50.0
    max_consecutive_losses: int = 5
    max_risk_per_symbol_pct: float = 2.0
    min_margin_level_pct: float = 150.0

class AutomationIn(BaseModel):
    account_id: str
    action: Literal["start", "stop", "pause", "resume", "emergency-stop"]

class BacktestIn(BaseModel):
    symbol: str
    timeframe: str = "M15"
    strategy_name: str = "trend_following"
    parameters: dict[str, Any] = {}
    candles: list[dict[str, Any]] = Field(default_factory=list)
    initial_balance: float = 10000.0
    spread_points: float = 20.0
    commission_per_lot: float = 0.0
    slippage_points: float = 0.0

class AlertOut(BaseModel):
    id: str
    alert_type: str
    title: str
    message: str
    severity: str
    is_read: bool
    created_at: datetime
