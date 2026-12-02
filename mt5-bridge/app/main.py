from contextlib import asynccontextmanager
from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from .config import settings, token_matches
from . import mt5_client
from .mt5_client import MT5Unavailable


@asynccontextmanager
async def lifespan(_: FastAPI):
    settings.validate_security()
    yield


app = FastAPI(
    title="VoidTrades MT5 Bridge",
    version="0.1.0",
    description="Read-only MT5 account bridge. Trade execution is intentionally not exposed.",
    lifespan=lifespan,
)

if settings.allowed_origin:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[settings.allowed_origin],
        allow_credentials=False,
        allow_methods=["GET"],
        allow_headers=["Authorization", "Content-Type"],
    )


def require_bridge_token(authorization: str | None = Header(default=None)) -> None:
    scheme, _, token = (authorization or "").partition(" ")
    if scheme.lower() != "bearer" or not token_matches(token):
        raise HTTPException(status_code=401, detail="Unauthorized")


@app.get("/health")
def health() -> dict[str, str]:
    # Deliberately public and does not reveal terminal or account details.
    return {"service": "voidtrades-mt5-bridge", "status": "online", "mode": "read-only"}


@app.get("/v1/mt5/account", dependencies=[Depends(require_bridge_token)])
def account() -> dict:
    try:
        return {"connected": True, "account": mt5_client.account_snapshot()}
    except MT5Unavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get("/v1/mt5/positions", dependencies=[Depends(require_bridge_token)])
def positions() -> dict:
    try:
        return {"connected": True, "positions": mt5_client.positions_snapshot()}
    except MT5Unavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get("/v1/mt5/symbols", dependencies=[Depends(require_bridge_token)])
def symbols() -> dict:
    try:
        return {"connected": True, "symbols": mt5_client.symbols_snapshot()}
    except MT5Unavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Cache-Control"] = "no-store"
    return response
