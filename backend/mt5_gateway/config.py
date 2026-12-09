from __future__ import annotations

import hmac
import os
import re
from dataclasses import dataclass, field


SYMBOL_PATTERN = re.compile(r"^[A-Za-z0-9._\-]{1,24}$")
TICKET_PATTERN = re.compile(r"^[A-Za-z0-9_\-]{1,64}$")
VALID_TIMEFRAMES = ("M1", "M5", "M15", "M30", "H1", "H4", "D1", "W1", "MN1")
VALID_MODES = ("DEMO", "LIVE")


@dataclass(frozen=True)
class GatewayConfig:
    host: str = "127.0.0.1"
    port: int = 8765
    gateway_token: str = ""
    mt5_login: str = ""
    mt5_password: str = ""
    mt5_server: str = ""
    mt5_terminal_path: str = ""
    allowed_origins: tuple[str, ...] = field(default_factory=tuple)
    allow_upstream_market_feed: bool = True
    mcp_allow_order_execution: bool = False
    heartbeat_interval_sec: float = 5.0
    heartbeat_timeout_sec: float = 15.0
    tick_poll_interval_sec: float = 0.5
    max_reconnect_backoff_sec: float = 15.0
    max_spread_pct: float = 5.0
    max_tick_jump_pct: float = 15.0

    @classmethod
    def from_env(cls) -> GatewayConfig:
        origins_raw = os.environ.get("MT5_ALLOWED_ORIGINS", "")
        origins = tuple(o.strip() for o in origins_raw.split(",") if o.strip())
        port_raw = os.environ.get("MT5_PORT", "8765").strip()
        try:
            port = max(1, min(65535, int(port_raw)))
        except ValueError:
            port = 8765

        allow_feed_raw = os.environ.get("MT5_ALLOW_UPSTREAM_MARKET_FEED", "true").strip().lower()
        allow_feed = allow_feed_raw in ("1", "true", "yes", "on")

        mcp_exec_raw = os.environ.get("MCP_ALLOW_ORDER_EXECUTION", "false").strip().lower()
        mcp_exec = mcp_exec_raw in ("1", "true", "yes", "on")

        return cls(
            host=os.environ.get("MT5_HOST", "127.0.0.1").strip() or "127.0.0.1",
            port=port,
            gateway_token=os.environ.get("MT5_GATEWAY_TOKEN", "").strip(),
            mt5_login=os.environ.get("MT5_ACCOUNT_LOGIN", "").strip(),
            mt5_password=os.environ.get("MT5_ACCOUNT_PASSWORD", ""),
            mt5_server=os.environ.get("MT5_SERVER", "").strip(),
            mt5_terminal_path=os.environ.get("MT5_TERMINAL_PATH", "").strip(),
            allowed_origins=origins,
            allow_upstream_market_feed=allow_feed,
            mcp_allow_order_execution=mcp_exec,
        )

    def verify_bearer_token(self, provided_token: str | None) -> bool:
        if not self.gateway_token or not provided_token:
            return False
        return hmac.compare_digest(self.gateway_token.encode("utf-8"), provided_token.strip().encode("utf-8"))

    def is_origin_allowed(self, origin: str | None) -> bool:
        # Non-browser native clients (Android OkHttp) do not send an Origin header.
        if not origin:
            return True
        if not self.allowed_origins:
            return False
        return origin.strip() in self.allowed_origins


def sanitize_symbol(symbol: str) -> str:
    cleaned = symbol.strip().upper()
    if not SYMBOL_PATTERN.match(cleaned):
        raise ValueError(f"Invalid trading symbol: {symbol!r}")
    return cleaned


def sanitize_timeframe(tf: str) -> str:
    cleaned = tf.strip().upper()
    if cleaned not in VALID_TIMEFRAMES:
        raise ValueError(f"Unsupported timeframe: {tf!r}")
    return cleaned


def sanitize_ticket(ticket: str) -> str:
    cleaned = ticket.strip()
    if not TICKET_PATTERN.match(cleaned):
        raise ValueError(f"Invalid ticket identifier: {ticket!r}")
    return cleaned
