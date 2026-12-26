"""MQL5 EA Bridge endpoints (polling transport).

The MT5 EA (mt5_ea/QuantumBridge.mq5) runs inside MetaTrader 5 on a Windows
host. MT5 cannot accept inbound HTTP connections, so the EA POLLS this API:
  1. POST /bridge/telemetry   EA -> backend: account, positions, ticks (broker truth)
  2. GET  /bridge/commands    EA <- backend: pending execution commands
  3. POST /bridge/results     EA -> backend: broker retcode confirmation per command
Authentication: X-Bridge-Token header must equal BRIDGE_TOKEN env (or fall back
to MT5_GATEWAY_TOKEN). Commands are single-delivery: once handed to an EA they
are removed from the queue; the result report closes the loop. The backend
execution service records the broker-confirmed outcome from /bridge/results.
"""
from __future__ import annotations
import os
import threading
import time
import uuid
from collections import deque

from fastapi import APIRouter, Header, HTTPException

router = APIRouter(prefix="/bridge", tags=["bridge-mt5-ea"])

_lock = threading.Lock()
_commands: deque[dict] = deque()
_telemetry: dict = {"account": None, "positions": [], "ticks": {}, "updated_at_ms": 0}
_results: dict[str, dict] = {}


def _expected_token() -> str:
    return os.environ.get("BRIDGE_TOKEN") or os.environ.get("MT5_GATEWAY_TOKEN", "")


def _check(token: str | None) -> None:
    expected = _expected_token()
    if not expected:
        raise HTTPException(503, "Bridge token not configured (set BRIDGE_TOKEN). Bridge disabled fail-closed.")
    if token != expected:
        raise HTTPException(401, "Invalid bridge token")


@router.post("/telemetry")
def ingest_telemetry(body: dict, x_bridge_token: str | None = Header(default=None)):
    _check(x_bridge_token)
    with _lock:
        _telemetry["account"] = body.get("account")
        _telemetry["positions"] = body.get("positions", [])
        _telemetry["ticks"] = body.get("ticks", {})
        _telemetry["updated_at_ms"] = int(time.time() * 1000)
    return {"ok": True, "received_at_ms": _telemetry["updated_at_ms"]}


@router.get("/telemetry")
def get_telemetry(x_bridge_token: str | None = Header(default=None)):
    _check(x_bridge_token)
    with _lock:
        return dict(_telemetry)


@router.get("/commands")
def poll_commands(x_bridge_token: str | None = Header(default=None), limit: int = 10):
    _check(x_bridge_token)
    out = []
    with _lock:
        for _ in range(min(limit, len(_commands))):
            out.append(_commands.popleft())  # single delivery
    return {"commands": out}


@router.post("/results")
def ingest_result(body: dict, x_bridge_token: str | None = Header(default=None)):
    _check(x_bridge_token)
    cid = str(body.get("command_id", ""))
    with _lock:
        _results[cid] = {**body, "received_at_ms": int(time.time() * 1000)}
    return {"ok": True}


@router.get("/results/{command_id}")
def get_result(command_id: str, x_bridge_token: str | None = Header(default=None)):
    _check(x_bridge_token)
    with _lock:
        r = _results.get(command_id)
    if r is None:
        raise HTTPException(404, "Result not reported yet (command may be in flight or lost — reconcile, do not resubmit blindly).")
    return r


def enqueue_command(command: dict) -> str:
    """Called by execution paths targeting EA-bridged accounts."""
    cid = str(uuid.uuid4())
    with _lock:
        _commands.append({"command_id": cid, "enqueued_at_ms": int(time.time() * 1000), **command})
    return cid
