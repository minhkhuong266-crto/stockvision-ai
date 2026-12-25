from __future__ import annotations

from datetime import date, timedelta

import pandas as pd
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Signal
from ..analysis.signals import SIGNAL_TYPES, SIGNAL_MEANING, performance_report
from ..analysis.strategies import STRATEGIES
from ..analysis.screener import PRESETS, FIELD_LABELS, run_preset, evaluate, describe, parse_natural
from ..services.store import store
from .common import wrap, analysis
from .stocks import _sig_out, LIST_COLS

router = APIRouter(prefix="/api", tags=["signals"])


@router.get("/signals")
def list_signals(signal_type: str | None = None, status: str | None = None, strategy: str | None = None, days: int = 10, limit: int = 300, db: Session = Depends(get_db)):
    q = select(Signal).where(Signal.bar_date >= store.as_of - timedelta(days=days)).order_by(Signal.bar_date.desc(), Signal.score.desc().nullslast())
    if signal_type:
        q = q.where(Signal.signal_type == signal_type)
    if status:
        q = q.where(Signal.status == status)
    if strategy:
        q = q.where(Signal.strategy == strategy)
    rows = db.scalars(q.limit(limit)).all()
    ft = analysis("features")
    out = []
    for s in rows:
        d = _sig_out(s)
        if s.ticker in ft.index:
            r = ft.loc[s.ticker]
            d.update({"name": r["name"], "sector": r["sector"], "close": r["close"], "change_pct": r["change_pct"], "ai_score": r["ai_score"], "grade": r["grade"], "sector_score": r["sector_score"]})
        out.append(d)
    return wrap({"items": out, "types": [{"key": k, "name": v, "meaning": SIGNAL_MEANING[k]} for k, v in SIGNAL_TYPES.items()],
                 "strategies": [{"key": k, "name": v[0]} for k, v in STRATEGIES.items()],
                 "summary": {k: sum(1 for s in rows if s.signal_type == k) for k in SIGNAL_TYPES}, "market_ok": bool(analysis("health")["score"] >= 41)})


@router.get("/signals/open")
def open_signals(db: Session = Depends(get_db)):
    rows = db.scalars(select(Signal).where(Signal.status.in_(["open", "target1"])).order_by(Signal.bar_date.desc())).all()
    ft = analysis("features")
    out = []
    for s in rows:
        d = _sig_out(s)
        if s.ticker in ft.index:
            r = ft.loc[s.ticker]
            d.update({"name": r["name"], "close": r["close"], "pnl_pct": round((r["close"] / s.price - 1) * 100, 2), "ai_score": r["ai_score"]})
        out.append(d)
    return wrap(out)


@router.get("/signals/{signal_id}")
def signal_detail(signal_id: str, db: Session = Depends(get_db)):
    s = db.get(Signal, signal_id)
    if not s:
        raise HTTPException(404, "Không có tín hiệu")
    return wrap(_sig_out(s))


@router.get("/performance")
def performance(db: Session = Depends(get_db)):
    rep = performance_report(db)
    rep["forecast"] = analysis("forecast")
    return wrap(rep)


# ----------------------------------------------------------------- bộ lọc
@router.get("/screener/presets")
def presets():
    ft = analysis("features")
    out = []
    for pid, (name, group, fn) in PRESETS.items():
        try:
            n = int(fn(ft).fillna(False).sum())
        except Exception:
            n = 0
        out.append({"id": pid, "name": name, "group": group, "count": n})
    return wrap({"presets": out, "fields": [{"key": k, "label": v, "type": ("bool" if pd.api.types.is_bool_dtype(ft[k]) else "number" if pd.api.types.is_numeric_dtype(ft[k]) else "text") if k in ft.columns else "number"} for k, v in FIELD_LABELS.items()],
                 "sectors": sorted(ft["sector"].unique().tolist())})


@router.get("/screener/presets/{pid}")
def run_preset_api(pid: int, sort: str = "ai_score"):
    if pid not in PRESETS:
        raise HTTPException(404, "Không có bộ lọc")
    ft = analysis("features")
    rows = run_preset(ft, pid)
    if sort in rows.columns:
        rows = rows.sort_values(sort, ascending=False)
    return wrap({"id": pid, "name": PRESETS[pid][0], "items": rows[LIST_COLS + ["consolidation_days", "range20", "cmf", "profit_growth", "dividend_yield", "rr_ratio", "radar_label"]].to_dict(orient="records")})


from pydantic import BaseModel


class CustomScreen(BaseModel):
    conditions: dict
    sort: str = "ai_score"
    desc: bool = True
    limit: int = 100


@router.post("/screener/custom")
def custom(body: CustomScreen):
    ft = analysis("features")
    try:
        mask = evaluate(ft, body.conditions)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    rows = ft.loc[mask]
    if body.sort in rows.columns:
        rows = rows.sort_values(body.sort, ascending=not body.desc)
    cols = LIST_COLS + [c for c in ("consolidation_days", "range20", "cmf", "profit_growth", "revenue_growth", "dividend_yield", "rr_ratio", "radar_label", "ret5", "ret20", "ret60", "rs60", "adx", "debt_to_equity", "pe_vs_sector") if c in rows.columns]
    return wrap({"description": describe(body.conditions), "count": int(len(rows)), "items": rows[cols].head(body.limit).to_dict(orient="records")})


class NLScreen(BaseModel):
    query: str


@router.post("/screener/natural")
def natural(body: NLScreen):
    ft = analysis("features")
    parsed = parse_natural(body.query)
    try:
        mask = evaluate(ft, parsed["conditions"]) if parsed["conditions"]["children"] else pd.Series(True, index=ft.index)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    rows = ft.loc[mask]
    if parsed["sort"] in rows.columns:
        rows = rows.sort_values(parsed["sort"], ascending=not parsed["sort_desc"])
    cols = LIST_COLS + [c for c in ("consolidation_days", "range20", "cmf", "profit_growth", "dividend_yield", "rr_ratio", "ret20") if c in rows.columns]
    return wrap({"understood": parsed["understood"], "conditions": parsed["conditions"], "notes": parsed["notes"], "count": int(len(rows)), "items": rows[cols].head(parsed["limit"]).to_dict(orient="records")})


# ----------------------------------------------------------------- radar
@router.get("/radar")
def radar(min_score: float = 40, limit: int = 50):
    ft = analysis("features")
    rd = analysis("radar")
    rows = ft[ft["radar_score"] >= min_score].sort_values("radar_score", ascending=False).head(limit)
    out = []
    for t, r in rows.iterrows():
        out.append({**r[LIST_COLS + ["consolidation_days", "range20", "cmf", "dist_to_resistance", "bb_width_pct", "radar_label"]].to_dict(), "components": rd[t]["components"], "traps": analysis("traps")[t]})
    bands = [{"range": "0–39", "label": "Chưa đủ điều kiện"}, {"range": "40–59", "label": "Theo dõi"}, {"range": "60–79", "label": "Đang hình thành"}, {"range": "80–89", "label": "Gần đạt điều kiện"}, {"range": "90–100", "label": "Ưu tiên theo dõi"}]
    traps_all = [{"ticker": t, **x} for t, lst in analysis("traps").items() for x in lst]
    return wrap({"items": out, "bands": bands, "traps": traps_all, "distribution": {b["label"]: int(((ft["radar_label"] == b["label"])).sum()) for b in bands}})
