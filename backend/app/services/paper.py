"""Phòng giao dịch giả lập: khớp lệnh theo giá đóng cửa gần nhất (hoặc giá giới hạn nếu nằm trong biên độ phiên), phí, thuế, T+2."""
from __future__ import annotations

from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import PaperAccount, PaperOrder
from .store import store


def positions(db: Session, acc: PaperAccount) -> dict:
    pos: dict[str, dict] = {}
    for o in db.scalars(select(PaperOrder).where(PaperOrder.account_id == acc.id, PaperOrder.status == "filled").order_by(PaperOrder.id)).all():
        p = pos.setdefault(o.ticker, {"qty": 0.0, "cost": 0.0, "last_buy": None})
        if o.side == "buy":
            p["cost"] += o.quantity * o.fill_price + o.fee
            p["qty"] += o.quantity
            p["last_buy"] = o.trade_date
        else:
            avg = p["cost"] / p["qty"] if p["qty"] else 0
            p["cost"] -= avg * o.quantity
            p["qty"] -= o.quantity
    out = {}
    for t, p in pos.items():
        if p["qty"] <= 0:
            continue
        df = store.raw(t)
        px = float(df["close"].iloc[-1]) if df is not None else 0
        mv = p["qty"] * px
        out[t] = {"ticker": t, "quantity": p["qty"], "avg_cost": round(p["cost"] / p["qty"], 0), "price": px, "market_value": mv,
                  "pnl": round(mv - p["cost"], 0), "pnl_pct": round((mv / p["cost"] - 1) * 100, 2) if p["cost"] else 0, "last_buy": p["last_buy"],
                  "sellable": (store.as_of - p["last_buy"]).days >= 2 if p["last_buy"] else True}
    return out


def place_order(db: Session, acc: PaperAccount, ticker: str, side: str, qty: float, order_type: str = "MP", limit_price: float | None = None) -> PaperOrder:
    s = get_settings()
    ticker = ticker.upper()
    df = store.raw(ticker)
    today = store.as_of
    o = PaperOrder(account_id=acc.id, ticker=ticker, side=side, quantity=qty, order_type=order_type, limit_price=limit_price, trade_date=today)
    if df is None:
        o.status, o.reason = "rejected", "Mã không tồn tại"
        db.add(o); db.commit(); return o
    if qty <= 0 or qty % s.lot_size != 0:
        o.status, o.reason = "rejected", f"Khối lượng phải là bội số của {s.lot_size}"
        db.add(o); db.commit(); return o
    last = df.iloc[-1]
    px = float(last["close"])
    if order_type == "LO" and limit_price:
        if side == "buy" and limit_price < last["low"]:
            o.status, o.reason = "rejected", "Giá giới hạn thấp hơn giá thấp nhất phiên: không khớp"
            db.add(o); db.commit(); return o
        if side == "sell" and limit_price > last["high"]:
            o.status, o.reason = "rejected", "Giá giới hạn cao hơn giá cao nhất phiên: không khớp"
            db.add(o); db.commit(); return o
        px = min(limit_price, px) if side == "buy" else max(limit_price, px)
    fee = qty * px * s.fee_rate
    tax = qty * px * s.sell_tax_rate if side == "sell" else 0
    if side == "buy":
        need = qty * px + fee
        if need > acc.cash:
            o.status, o.reason = "rejected", f"Không đủ tiền (cần {need:,.0f}, có {acc.cash:,.0f})"
            db.add(o); db.commit(); return o
        acc.cash -= need
    else:
        pos = positions(db, acc).get(ticker)
        if not pos or pos["quantity"] < qty:
            o.status, o.reason = "rejected", "Không đủ cổ phiếu"
            db.add(o); db.commit(); return o
        if not pos["sellable"]:
            o.status, o.reason = "rejected", "Cổ phiếu chưa về tài khoản (T+2)"
            db.add(o); db.commit(); return o
        acc.cash += qty * px - fee - tax
    o.fill_price, o.fee, o.tax, o.status = px, fee, tax, "filled"
    db.add(o)
    db.commit()
    db.refresh(o)
    return o


def summary(db: Session, acc: PaperAccount) -> dict:
    pos = positions(db, acc)
    mv = sum(p["market_value"] for p in pos.values())
    equity = acc.cash + mv
    idx = store.raw("VNINDEX")
    start_idx = idx.loc[idx["date"] >= acc.created_at.date(), "close"]
    idx_ret = (idx["close"].iloc[-1] / start_idx.iloc[0] - 1) * 100 if len(start_idx) else 0
    return {"account": {"id": acc.id, "name": acc.name, "initial_cash": acc.initial_cash, "cash": acc.cash, "created_at": acc.created_at.isoformat()},
            "positions": list(pos.values()), "equity": equity, "stock_value": mv, "pnl": equity - acc.initial_cash,
            "return_pct": round((equity / acc.initial_cash - 1) * 100, 2), "vnindex_return_pct": round(float(idx_ret), 2)}
