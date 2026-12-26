from __future__ import annotations
import logging
import time
from collections import defaultdict

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .config import get_settings
from .database import init_db
from .routers import accounts, ai, alerts, analytics, auth, automation, backtest, bridge, market, risk, trading
from .ws_hub import ws_endpoint

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger("quantum.api")
settings = get_settings()

app = FastAPI(title=settings.app_name, version="5.0.0",
              description="QUANTUM AI Broker Trading Terminal Level 5 API. Live data/execution come only from a real MT5 gateway; SIMULATED mode is always labeled. No profit guarantees.")
app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origin_list,
                   allow_credentials=True, allow_methods=["*"], allow_headers=["*"])

# Simple per-IP rate limiter for auth endpoints (defense in depth; put a real
# edge limiter / WAF in front in production — see docs/SECURITY.md).
_rate: dict[str, list[float]] = defaultdict(list)

@app.middleware("http")
async def rate_limit_middleware(request: Request, call_next):
    if request.url.path.startswith("/api/v1/auth/") and request.method == "POST":
        key = request.client.host if request.client else "unknown"
        now = time.time()
        bucket = [t for t in _rate[key] if now - t < 60]
        if len(bucket) >= 20:
            return JSONResponse({"detail": "Rate limit exceeded. Try again in a minute."}, status_code=429)
        bucket.append(now); _rate[key] = bucket
    return await call_next(request)

@app.on_event("startup")
def _startup() -> None:
    init_db()
    log.info("QUANTUM API started (env=%s, db=%s)", settings.environment, settings.database_url.split("@")[-1])

@app.get("/health")
def health():
    return {"status": "ok", "service": "quantum-api", "version": "5.0.0"}

@app.get("/")
def root():
    return {"name": settings.app_name, "version": "5.0.0",
            "note": "Live trading requires a connected MT5 gateway (Windows host). Unconnected features report NOT CONNECTED."}

app.include_router(auth.router, prefix="/api/v1")
app.include_router(accounts.router, prefix="/api/v1")
app.include_router(market.router, prefix="/api/v1")
app.include_router(trading.router, prefix="/api/v1")
app.include_router(risk.router, prefix="/api/v1")
app.include_router(ai.router, prefix="/api/v1")
app.include_router(automation.router, prefix="/api/v1")
app.include_router(analytics.router, prefix="/api/v1")
app.include_router(backtest.router, prefix="/api/v1")
app.include_router(alerts.router, prefix="/api/v1")
app.include_router(bridge.router, prefix="/api/v1")
app.add_api_websocket_route("/ws", ws_endpoint)
