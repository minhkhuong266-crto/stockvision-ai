"""Bảng đặc trưng (một dòng / cổ phiếu) dùng cho bộ lọc, chấm điểm, radar và trợ lý AI."""
from __future__ import annotations

import numpy as np
import pandas as pd

from ..services.store import MarketStore

LIMIT = {"HOSE": 0.07, "HNX": 0.10, "UPCOM": 0.15}


def price_step(exchange: str, price: float) -> float:
    """Bước giá cổ phiếu (đồng). HOSE: dưới 10.000 là 10; 10.000–49.950 là 50; từ 50.000 là 100. HNX, UPCoM: 100."""
    if exchange == "HOSE":
        return 10.0 if price < 10_000 else 50.0 if price < 50_000 else 100.0
    return 100.0


def price_limits(exchange: str, ref: float) -> tuple[float, float]:
    """(giá trần, giá sàn) từ giá tham chiếu: biên độ theo sàn, trần làm tròn xuống và sàn làm tròn lên theo bước giá."""
    limit = LIMIT.get(exchange, 0.07)
    up, down = ref * (1 + limit), ref * (1 - limit)
    return (float(np.floor(up / price_step(exchange, up) + 1e-9) * price_step(exchange, up)),
            float(np.ceil(down / price_step(exchange, down) - 1e-9) * price_step(exchange, down)))


def _sign(x) -> bool | None:
    """Dương/âm của một chỉ tiêu; None khi nguồn không có số liệu (để nơi dùng không coi "thiếu" là "âm")."""
    if x is None or (isinstance(x, float) and np.isnan(x)):
        return None
    return bool(x > 0)


def _f(x, nd: int = 4):
    try:
        if x is None or (isinstance(x, float) and (np.isnan(x) or np.isinf(x))):
            return None
        return round(float(x), nd)
    except Exception:
        return None


def consolidation_days(df: pd.DataFrame, band: float = 0.12) -> int:
    """Số phiên liên tiếp gần nhất mà biên độ 20 phiên (hi20-lo20)/close nhỏ hơn `band`."""
    r = df["range20"].values
    n = 0
    for v in r[::-1]:
        if np.isnan(v) or v > band:
            break
        n += 1
    return n


def rsi_bullish_divergence(df: pd.DataFrame, lookback: int = 40) -> bool:
    seg = df.tail(lookback)
    if seg["rsi"].isna().any():
        return False
    lows = seg["low"].values
    rsi = seg["rsi"].values
    i2 = int(np.argmin(lows[-10:])) + len(lows) - 10
    i1 = int(np.argmin(lows[: len(lows) - 10]))
    return bool(lows[i2] < lows[i1] and rsi[i2] > rsi[i1] + 2)


def golden_cross_recent(df: pd.DataFrame, within: int = 10) -> bool:
    d = (df["ma50"] - df["ma200"]).tail(within + 1).values
    if np.isnan(d).any():
        return False
    return bool(d[0] < 0 and d[-1] > 0)


def build_feature_table(store: MarketStore) -> pd.DataFrame:
    idx = store.df("VNINDEX")
    rows = []
    for inst in store.stocks():
        df = store.df(inst.ticker)
        if df is None or len(df) < 60:
            continue
        last, prev = df.iloc[-1], df.iloc[-2]
        ttm = store.ttm(inst.ticker)
        cap = inst.shares_outstanding * last["close"]
        eps = ttm.get("eps")
        equity = ttm.get("equity")
        shares = inst.shares_outstanding or ttm.get("shares_outstanding") or 1
        bvps = equity / shares if equity else None
        pe = last["close"] / eps if eps and eps > 0 else None
        pb = last["close"] / bvps if bvps and bvps > 0 else None
        npat = ttm.get("net_profit")
        ebitda = (npat * 1.45) if npat else None  # xấp xỉ khi thiếu khấu hao/lãi vay chi tiết
        debt = (ttm.get("debt_to_equity") or 0) * (equity or 0)
        ev = cap + debt
        ev_ebitda = ev / ebitda if ebitda and ebitda > 0 else None
        dps = ttm.get("dividend_per_share")
        ceiling, floor = price_limits(inst.exchange, float(prev["close"]))
        rs20 = last["ret20"] - idx["ret20"].iloc[-1] if idx is not None else last["ret20"]
        rs60 = last["ret60"] - idx["ret60"].iloc[-1] if idx is not None else last["ret60"]
        obv_slope = (df["obv"].iloc[-1] - df["obv"].iloc[-20]) / (abs(df["obv"].iloc[-20]) + 1e-9)
        bbw = df["bb_width"].dropna()
        bb_pct = float((bbw.tail(120) <= last["bb_width"]).mean()) if len(bbw) > 20 else None
        hi52_prev = df["hi52"].iloc[-6]
        row = {
            "ticker": inst.ticker, "name": inst.name, "sector": inst.sector, "exchange": inst.exchange,
            "close": _f(last["close"], 0), "ref": _f(prev["close"], 0),
            "ceiling": _f(ceiling, 0), "floor": _f(floor, 0),
            "change": _f(last["close"] - prev["close"], 0), "change_pct": _f(last["ret1"] * 100, 2),
            "volume": _f(last["volume"], 0), "value": _f(last["value"], 0), "market_cap": _f(cap, 0),
            "ma20": _f(last["ma20"], 0), "ma50": _f(last["ma50"], 0), "ma200": _f(last["ma200"], 0),
            "above_ma20": bool(last["close"] > last["ma20"]), "above_ma50": bool(last["close"] > last["ma50"]),
            "above_ma200": bool(last["close"] > last["ma200"]) if not np.isnan(last["ma200"]) else False,
            "ma20_gt_ma50": bool(last["ma20"] > last["ma50"]),
            "rsi": _f(last["rsi"], 1), "macd_hist": _f(last["macd_hist"], 2), "macd_cross_up": bool(last["macd_hist"] > 0 and prev["macd_hist"] <= 0),
            "adx": _f(last["adx"], 1), "atr_pct": _f(last["atr_pct"] * 100, 2), "vol_ratio": _f(last["vol_ratio"], 2),
            "val_ma20": _f(last["val_ma20"], 0), "ret1": _f(last["ret1"] * 100, 2), "ret5": _f(last["ret5"] * 100, 2),
            "ret20": _f(last["ret20"] * 100, 2), "ret60": _f(last["ret60"] * 100, 2), "ret120": _f(last["ret120"] * 100, 2),
            "rs20": _f(rs20 * 100, 2), "rs60": _f(rs60 * 100, 2),
            "dd_from_high": _f(last["dd_from_high"] * 100, 2), "range20": _f(last["range20"] * 100, 2),
            "consolidation_days": consolidation_days(df), "bb_width_pct": _f(bb_pct, 2),
            "new_52w_high": bool(last["close"] >= hi52_prev * 0.995) if not np.isnan(hi52_prev) else False,
            "all_time_high": bool(last["close"] >= df["high"].max() * 0.995),
            "cmf": _f(last["cmf"], 3), "mfi": _f(last["mfi"], 1), "obv_slope": _f(obv_slope, 3),
            "foreign_net_5d": _f(df["foreign_net"].tail(5).sum(), 0), "foreign_net_20d": _f(df["foreign_net"].tail(20).sum(), 0),
            "golden_cross": golden_cross_recent(df), "rsi_bull_div": rsi_bullish_divergence(df),
            "above_ichimoku": bool(last["close"] > max(last["ichi_a"], last["ichi_b"])) if not np.isnan(last["ichi_a"]) else False,
            "near_ma20": bool(abs(last["close"] / last["ma20"] - 1) < 0.02 and last["close"] > last["ma50"]),
            "near_ma50": bool(abs(last["close"] / last["ma50"] - 1) < 0.025 and last["ma50"] > last["ma200"]) if not np.isnan(last["ma200"]) else False,
            "roe": _f((ttm.get("roe") or 0) * 100, 1), "roa": _f((ttm.get("roa") or 0) * 100, 1),
            "profit_growth": _f((ttm.get("ttm_profit_growth") or 0) * 100, 1),
            "revenue_growth": _f((ttm.get("yoy_revenue_growth") or 0) * 100, 1),
            "net_margin": _f((ttm.get("net_margin") or 0) * 100, 1), "pe": _f(pe, 1), "pb": _f(pb, 2), "ev_ebitda": _f(ev_ebitda, 1),
            # Nguồn không có cổ tức/dòng tiền -> để trống (None), không ghi 0 hay "âm" như thể đã có số liệu.
            "eps": _f(eps, 0), "dividend_yield": _f(dps / last["close"] * 100, 2) if dps is not None else None,
            "debt_to_equity": _f(ttm.get("debt_to_equity"), 2), "ocf_positive": _sign(ttm.get("operating_cash_flow")),
            "fcf_positive": _sign(ttm.get("free_cash_flow")),
            "current_ratio": _f(ttm.get("current_ratio"), 2),
            "dist_to_resistance": None,  # được điền ở engine (S/R)
        }
        rows.append(row)
    ft = pd.DataFrame(rows).set_index("ticker", drop=False)
    # định giá tương đối theo ngành
    for col in ("pe", "pb"):
        med = ft.groupby("sector")[col].transform("median")
        ft[f"{col}_vs_sector"] = (ft[col] / med - 1).round(3) * 100
    return ft
