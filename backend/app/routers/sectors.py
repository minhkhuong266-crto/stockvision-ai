from __future__ import annotations

import pandas as pd
from fastapi import APIRouter, HTTPException

from ..services.store import store
from ..analysis.sectors import sector_index
from .common import wrap, analysis

router = APIRouter(prefix="/api/sectors", tags=["sectors"])


@router.get("")
def list_sectors():
    sec: pd.DataFrame = analysis("sectors")
    rows = sec.drop(columns=["tickers"]).to_dict(orient="records")
    for r in rows:
        for k in ("ret5", "ret20", "ret60", "rs20", "rs60", "above_ma20", "above_ma50", "val_change", "value_share", "share_change", "ma20_slope"):
            r[k] = round(float(r[k]) * 100, 2)
    return wrap(rows)


@router.get("/rrg")
def rrg():
    return wrap(analysis("rrg"))


@router.get("/waves")
def waves():
    return wrap(analysis("waves"))


@router.get("/{name}")
def detail(name: str):
    sec: pd.DataFrame = analysis("sectors")
    if name not in sec.index:
        raise HTTPException(404, "Không có ngành này")
    r = sec.loc[name]
    ft: pd.DataFrame = analysis("features")
    members = ft[ft["sector"] == name].sort_values("ai_score", ascending=False)
    si = sector_index(store, list(r["tickers"]))
    hist = [{"date": str(d), "close": round(float(c), 2), "value": float(v)} for d, c, v in zip(si["date"].tail(250), si["close"].tail(250), si["value"].tail(250))]
    cols = ["ticker", "name", "close", "change_pct", "volume", "value", "market_cap", "ai_score", "grade", "rs20", "rs60", "vol_ratio", "radar_score",
            "smart_money_score", "smart_money_state", "signal_type", "pe", "roe", "above_ma20", "above_ma50", "consolidation_days"]
    out = {k: (round(float(v) * 100, 2) if k in ("ret5", "ret20", "ret60", "rs20", "rs60", "above_ma20", "above_ma50", "val_change", "value_share", "share_change", "ma20_slope") else v)
           for k, v in r.drop("tickers").to_dict().items()}
    return wrap({"sector": out, "members": members[cols].to_dict(orient="records"), "history": hist})
