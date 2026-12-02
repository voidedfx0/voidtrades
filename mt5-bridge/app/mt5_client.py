from typing import Any
import MetaTrader5 as mt5
from .config import settings


class MT5Unavailable(RuntimeError):
    pass


def connect() -> None:
    settings.validate_security()
    path = settings.mt5_terminal_path.strip()
    initialized = mt5.initialize(path=path) if path else mt5.initialize()
    if not initialized:
        code, message = mt5.last_error()
        raise MT5Unavailable(f"MetaTrader 5 initialization failed ({code}): {message}")


def account_snapshot() -> dict[str, Any]:
    connect()
    try:
        info = mt5.account_info()
        if info is None:
            raise MT5Unavailable(f"Account information unavailable: {mt5.last_error()}")
        return {
            "login": int(info.login),
            "server": str(info.server),
            "company": str(info.company),
            "currency": str(info.currency),
            "balance": float(info.balance),
            "equity": float(info.equity),
            "profit": float(info.profit),
            "margin": float(info.margin),
            "margin_free": float(info.margin_free),
            "leverage": int(info.leverage),
            "trade_allowed": bool(info.trade_allowed),
            "trade_expert": bool(info.trade_expert),
        }
    finally:
        mt5.shutdown()


def positions_snapshot() -> list[dict[str, Any]]:
    connect()
    try:
        positions = mt5.positions_get()
        if positions is None:
            raise MT5Unavailable(f"Positions unavailable: {mt5.last_error()}")
        return [
            {
                "ticket": int(p.ticket),
                "symbol": str(p.symbol),
                "type": "buy" if p.type == mt5.POSITION_TYPE_BUY else "sell",
                "volume": float(p.volume),
                "price_open": float(p.price_open),
                "price_current": float(p.price_current),
                "stop_loss": float(p.sl),
                "take_profit": float(p.tp),
                "profit": float(p.profit),
                "swap": float(p.swap),
                "time": int(p.time),
                "comment": str(p.comment),
            }
            for p in positions
        ]
    finally:
        mt5.shutdown()


def symbols_snapshot() -> list[str]:
    connect()
    try:
        symbols = mt5.symbols_get()
        if symbols is None:
            raise MT5Unavailable(f"Symbols unavailable: {mt5.last_error()}")
        return [str(s.name) for s in symbols if s.visible]
    finally:
        mt5.shutdown()
