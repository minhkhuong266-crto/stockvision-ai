"""Danh mục, giao dịch (nhập tay / CSV), thống kê hiệu quả, sức khỏe danh mục, quản trị vốn & rủi ro."""
from __future__ import annotations

import csv
import io
from datetime import date

import pandas as pd
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import get_db
from ..models import User, Portfolio, Transaction
from ..security import get_current_user
from ..services.store import store
from ..analysis import portfolio as P
from ..analysis import risk as RK
from .common import wrap, analysis, need_ticker

router = APIRouter(prefix="/api", tags=["portfolio"])


class PortfolioIn(BaseModel):
    name: str
    kind: str = "real"
    cash: float = 0
    margin_debt: float = 0


class TxIn(BaseModel):
    ticker: str
    side: str
    quantity: float
    price: float
    trade_date: date
    fee: float = 0
    tax: float = 0
    note: str = ""


def _own(db: Session, user: User, pid: int) -> Portfolio:
    pf = db.get(Portfolio, pid)
    if not pf or pf.user_id != user.id:
        raise HTTPException(404, "Không có danh mục")
    return pf


def _summary(pf: Portfolio) -> dict:
    s = get_settings()
    b = P.build_positions(pf.transactions, s.fee_rate, s.sell_tax_rate)
    ft = analysis("features")
    positions = []
    mv_total = 0
    for t, p in b["positions"].items():
        df = store.raw(t)
        px = float(df["close"].iloc[-1]) if df is not None else 0
        mv = p["qty"] * px
        mv_total += mv
        f = ft.loc[t] if t in ft.index else None
        positions.append({"ticker": t, "name": f["name"] if f is not None else t, "sector": f["sector"] if f is not None else "", "quantity": p["qty"], "avg_cost": round(p["cost"] / p["qty"], 0),
                          "price": px, "market_value": mv, "unrealized": round(mv - p["cost"], 0), "unrealized_pct": round((mv / p["cost"] - 1) * 100, 2) if p["cost"] else 0,
                          "realized": round(p["realized"], 0), "ai_score": f["ai_score"] if f is not None else None, "signal_type": f["signal_type"] if f is not None else None,
                          "above_ma20": bool(f["above_ma20"]) if f is not None else None, "change_pct": f["change_pct"] if f is not None else None})
    cash = b["cash"] + pf.cash
    equity = cash + mv_total
    for p in positions:
        p["weight_pct"] = round(p["market_value"] / equity * 100, 2) if equity else 0
    invested = sum(p["quantity"] * p["avg_cost"] for p in positions)
    return {"portfolio": {"id": pf.id, "name": pf.name, "kind": pf.kind, "cash_adjust": pf.cash, "margin_debt": pf.margin_debt, "created_at": pf.created_at.isoformat()},
            "positions": sorted(positions, key=lambda x: -x["market_value"]), "cash": cash, "stock_value": mv_total, "equity": equity, "invested": invested,
            "unrealized": round(mv_total - invested, 0), "realized": round(b["realized"], 0), "dividends": b["dividends"], "fees": b["fees"],
            "cash_pct": round(cash / equity * 100, 1) if equity else 0, "trades": b["trades"]}


@router.get("/portfolios")
def list_portfolios(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(Portfolio).where(Portfolio.user_id == user.id).order_by(Portfolio.id)).all()
    out = []
    for pf in rows:
        s = _summary(pf)
        out.append({**s["portfolio"], "equity": s["equity"], "cash": s["cash"], "positions": len(s["positions"]), "unrealized": s["unrealized"], "realized": s["realized"]})
    return wrap(out)


@router.post("/portfolios")
def create_portfolio(body: PortfolioIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    pf = Portfolio(user_id=user.id, name=body.name, kind=body.kind, cash=0, margin_debt=body.margin_debt)
    db.add(pf)
    db.commit()
    db.refresh(pf)
    if body.cash:
        db.add(Transaction(portfolio_id=pf.id, ticker="CASH", side="deposit", quantity=1, price=body.cash, trade_date=store.as_of, note="Nạp tiền ban đầu"))
        db.commit()
    return {"id": pf.id}


@router.delete("/portfolios/{pid}")
def delete_portfolio(pid: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    pf = _own(db, user, pid)
    db.delete(pf)
    db.commit()
    return {"ok": True}


@router.get("/portfolios/{pid}")
def get_portfolio(pid: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    pf = _own(db, user, pid)
    s = get_settings()
    summ = _summary(pf)
    ec = P.equity_curve(pf.transactions, store, s.fee_rate, s.sell_tax_rate)
    metrics = P.perf_metrics(ec, summ["trades"])
    b = P.build_positions(pf.transactions, s.fee_rate, s.sell_tax_rate)
    health = P.health_score(b["positions"], store, summ["cash"], pf.margin_debt, analysis("health")["score"], analysis("features"))
    txs = [{"id": t.id, "ticker": t.ticker, "side": t.side, "quantity": t.quantity, "price": t.price, "fee": t.fee, "tax": t.tax, "trade_date": str(t.trade_date), "note": t.note} for t in sorted(pf.transactions, key=lambda x: (x.trade_date, x.id), reverse=True)]
    curve = [{"date": str(r.date), "equity": float(r.equity), "cash": float(r.cash), "vnindex": float(r.vnindex)} for r in ec.itertuples()] if len(ec) else []
    holdings = [{"ticker": p["ticker"], "market_value": p["market_value"]} for p in summ["positions"]]
    stress = RK.stress_test(holdings, P.holding_betas(b["positions"], store), summ["cash"])
    return wrap({**summ, "metrics": metrics, "health": health, "transactions": txs, "equity_curve": curve, "stress": stress,
                 "exposure_guide": RK.exposure_by_health(analysis("health")["score"])})


@router.post("/portfolios/{pid}/transactions")
def add_tx(pid: int, body: TxIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    pf = _own(db, user, pid)
    if body.side not in ("buy", "sell", "dividend_cash", "dividend_stock", "split", "deposit", "withdraw"):
        raise HTTPException(400, "Loại giao dịch không hợp lệ")
    t = body.ticker.upper() if body.side not in ("deposit", "withdraw") else "CASH"
    if t != "CASH":
        need_ticker(t)
    db.add(Transaction(portfolio_id=pf.id, ticker=t, side=body.side, quantity=body.quantity, price=body.price, fee=body.fee, tax=body.tax, trade_date=body.trade_date, note=body.note))
    db.commit()
    return {"ok": True}


@router.delete("/portfolios/{pid}/transactions/{tid}")
def del_tx(pid: int, tid: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    _own(db, user, pid)
    tx = db.get(Transaction, tid)
    if tx and tx.portfolio_id == pid:
        db.delete(tx)
        db.commit()
    return {"ok": True}


@router.post("/portfolios/{pid}/import")
async def import_csv(pid: int, file: UploadFile = File(...), user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """CSV/Excel cột: ticker, side(buy/sell), quantity, price, trade_date(YYYY-MM-DD), fee, tax, note"""
    pf = _own(db, user, pid)
    raw = await file.read()
    if file.filename.lower().endswith((".xlsx", ".xls")):
        df = pd.read_excel(io.BytesIO(raw))
    else:
        df = pd.read_csv(io.StringIO(raw.decode("utf-8-sig")))
    df.columns = [c.strip().lower() for c in df.columns]
    n = 0
    for r in df.to_dict(orient="records"):
        try:
            t = str(r["ticker"]).upper().strip()
            side = str(r["side"]).lower().strip()
            side = {"mua": "buy", "bán": "sell", "ban": "sell"}.get(side, side)
            db.add(Transaction(portfolio_id=pf.id, ticker=t, side=side, quantity=float(r["quantity"]), price=float(r["price"]), fee=float(r.get("fee") or 0), tax=float(r.get("tax") or 0),
                               trade_date=pd.to_datetime(r["trade_date"]).date(), note=str(r.get("note") or "")))
            n += 1
        except Exception:
            continue
    db.commit()
    return {"imported": n}


# ----------------------------------------------------------------- quản trị vốn
class SizeIn(BaseModel):
    total_equity: float
    risk_pct: float = 0.01
    entry: float
    stop: float
    ticker: str | None = None
    cash_available: float | None = None
    max_position_pct: float = 0.25


@router.post("/risk/position-size")
def position_size(body: SizeIn):
    s = get_settings()
    res = RK.position_size(body.total_equity, body.risk_pct, body.entry, body.stop, s.fee_rate, s.sell_tax_rate, lot=s.lot_size, cash_available=body.cash_available, max_position_pct=body.max_position_pct)
    if body.ticker and store.df(body.ticker.upper()) is not None:
        res["stop_plans"] = RK.stop_plans(store.df(body.ticker.upper()), body.entry)
    res["exposure_guide"] = RK.exposure_by_health(analysis("health")["score"])
    return wrap(res)


class StressIn(BaseModel):
    holdings: list[dict]  # [{ticker, market_value}]
    cash: float = 0
    shocks: list[float] = [-3, -5, -10, -20]


@router.post("/risk/stress")
def stress(body: StressIn):
    pos = {h["ticker"].upper(): {} for h in body.holdings}
    betas = P.holding_betas(pos, store)
    return wrap(RK.stress_test([{"ticker": h["ticker"].upper(), "market_value": float(h["market_value"])} for h in body.holdings], betas, body.cash, tuple(body.shocks)))


class AllocIn(BaseModel):
    amount: float = 100_000_000


@router.post("/risk/allocate")
def allocate(body: AllocIn):
    return wrap(RK.allocation_plans(body.amount, analysis("features"), analysis("health")["score"]))
