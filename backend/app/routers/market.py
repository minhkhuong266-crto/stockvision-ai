"""Thị trường: chỉ số, sức khỏe, bản đồ nhiệt, bản tin, chu kỳ, dự báo, cảnh báo đảo chiều, 'Hôm nay nên làm gì'."""
from __future__ import annotations

from datetime import timedelta

import numpy as np
import pandas as pd
from fastapi import APIRouter, Depends, Query
from sqlalchemy import select, func
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import User, Portfolio, AlertEvent
from ..security import get_optional_user
from ..services.store import store
from ..services.briefing import build_briefing, today_plan
from ..services.data_sync import data_freshness
from ..analysis import portfolio as P
from ..analysis.radar import store_intraday
from ..config import get_settings
from .common import wrap, analysis

router = APIRouter(prefix="/api/market", tags=["market"])
PERIODS = {"1d": 1, "1w": 5, "1m": 21, "3m": 63, "6m": 126, "1y": 250}


@router.get("/indices")
def indices():
    out = []
    for inst in store.indices():
        df = store.raw(inst.ticker)
        if df is None or len(df) < 25:
            continue
        last, prev = df.iloc[-1], df.iloc[-2]
        val20 = df["value"].iloc[-21:-1].mean()
        spark = df["close"].tail(30).round(2).tolist()
        try:
            intra = store_intraday(store, inst.ticker)
            intraday = [{"t": t.strftime("%H:%M"), "c": round(float(c), 2)} for t, c in zip(intra["time"], intra["close"])][::3]
        except Exception:
            intraday = []
        out.append({"code": inst.ticker, "name": inst.name, "value": round(float(last["close"]), 2), "change": round(float(last["close"] - prev["close"]), 2),
                    "change_pct": round(float(last["close"] / prev["close"] - 1) * 100, 2), "volume": float(last["volume"]), "turnover": float(last["value"]),
                    "liquidity_vs_avg20_pct": round(float(last["value"] / val20 - 1) * 100, 1) if val20 else None, "sparkline": spark, "intraday": intraday,
                    "updated_at": str(last["date"])})
    return wrap(out, freshness=None)


@router.get("/health")
def health():
    return wrap({"current": analysis("health"), "history": analysis("health_history")})


@router.get("/cycle")
def cycle():
    return wrap(analysis("cycle"))


@router.get("/forecast")
def forecast():
    return wrap(analysis("forecast"))


@router.get("/reversal")
def reversal():
    return wrap(analysis("reversal"))


@router.get("/breadth")
def breadth():
    return wrap(analysis("health")["breadth"])


@router.get("/heatmap")
def heatmap(period: str = Query("1d", pattern="^(intraday|1d|1w|1m|3m|6m|1y)$")):
    ft: pd.DataFrame = analysis("features")
    sectors = {}
    n = PERIODS.get(period, 1)
    for t, r in ft.iterrows():
        df = store.raw(t)
        if period == "intraday":
            chg = r["change_pct"]
        else:
            chg = (df["close"].iloc[-1] / df["close"].iloc[-1 - n] - 1) * 100 if len(df) > n else r["change_pct"]
        val = float(df["value"].tail(n).sum())
        fnet = float(df["foreign_net"].tail(n).sum())
        item = {"ticker": t, "name": r["name"], "market_cap": r["market_cap"], "value": val, "change_pct": round(float(chg), 2), "foreign_net": fnet,
                "ai_score": r["ai_score"], "close": r["close"]}
        sectors.setdefault(r["sector"], []).append(item)
    total_cap = float(ft["market_cap"].sum())
    out = []
    for s, items in sectors.items():
        cap = sum(i["market_cap"] for i in items)
        chg = sum(i["change_pct"] * i["market_cap"] for i in items) / cap if cap else 0
        for i in items:
            i["index_contribution"] = round(i["change_pct"] * i["market_cap"] / total_cap, 3)
        out.append({"sector": s, "market_cap": cap, "change_pct": round(chg, 2), "value": sum(i["value"] for i in items), "children": sorted(items, key=lambda x: -x["market_cap"])})
    out.sort(key=lambda x: -x["market_cap"])
    return wrap({"period": period, "sectors": out})


@router.get("/briefing")
def briefing(session: str | None = None):
    return wrap(build_briefing(session))


@router.get("/today")
def today(user: User | None = Depends(get_optional_user), db: Session = Depends(get_db)):
    ph, pending = None, 0
    if user:
        pf = db.scalars(select(Portfolio).where(Portfolio.user_id == user.id).order_by(Portfolio.id)).first()
        if pf:
            s = get_settings()
            b = P.build_positions(pf.transactions, s.fee_rate, s.sell_tax_rate)
            if b["positions"]:
                ph = P.health_score(b["positions"], store, b["cash"], pf.margin_debt, analysis("health")["score"], analysis("features"))["score"]
        pending = db.scalar(select(func.count()).select_from(AlertEvent).where(AlertEvent.user_id == user.id, AlertEvent.read == False)) or 0  # noqa: E712
    return wrap(today_plan(ph, pending))


@router.get("/status")
def status(db: Session = Depends(get_db)):
    return wrap({"freshness": data_freshness(db), "computed_at": store.get_analysis("computed_at"), "stocks": len(store.stocks()), "indices": len(store.indices())})
