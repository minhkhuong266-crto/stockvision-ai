"""Portfolio AI: giá vốn bình quân, lãi lỗ, hiệu suất, Sharpe/Sortino/MaxDD/Profit Factor, Portfolio Health Score."""
from __future__ import annotations

from datetime import date

import numpy as np
import pandas as pd

from ..services.store import MarketStore
from .risk import beta as _beta


def build_positions(transactions: list, fee_rate: float, tax_rate: float) -> dict:
    """Tính vị thế theo giá vốn bình quân gia quyền, xử lý cổ tức tiền/cp, chia tách, nạp/rút tiền."""
    pos: dict[str, dict] = {}
    cash = 0.0
    realized = 0.0
    dividends = 0.0
    fees = 0.0
    trades = []  # giao dịch bán đã chốt: pnl
    for t in sorted(transactions, key=lambda x: (x.trade_date, x.id)):
        p = pos.setdefault(t.ticker, {"qty": 0.0, "cost": 0.0, "realized": 0.0, "pending_qty": 0.0, "pending_date": None})
        if t.side == "deposit":
            cash += t.quantity * (t.price or 1)
        elif t.side == "withdraw":
            cash -= t.quantity * (t.price or 1)
        elif t.side == "buy":
            fee = t.fee if t.fee else t.quantity * t.price * fee_rate
            total = t.quantity * t.price + fee
            p["cost"] = p["cost"] + total
            p["qty"] += t.quantity
            cash -= total
            fees += fee
        elif t.side == "sell":
            if p["qty"] <= 0:
                continue
            avg = p["cost"] / p["qty"]
            fee = t.fee if t.fee else t.quantity * t.price * fee_rate
            tax = t.tax if t.tax else t.quantity * t.price * tax_rate
            proceeds = t.quantity * t.price - fee - tax
            pnl = proceeds - avg * t.quantity
            p["realized"] += pnl
            realized += pnl
            p["cost"] -= avg * t.quantity
            p["qty"] -= t.quantity
            cash += proceeds
            fees += fee + tax
            trades.append({"ticker": t.ticker, "date": t.trade_date, "pnl": pnl, "pnl_pct": pnl / (avg * t.quantity) * 100 if avg else 0})
        elif t.side == "dividend_cash":
            amt = t.quantity * t.price  # quantity = số cp, price = tiền/cp
            cash += amt
            dividends += amt
        elif t.side == "dividend_stock":
            p["qty"] += t.quantity  # giá vốn không đổi -> giá vốn bình quân giảm
        elif t.side == "split":
            # price = tỷ lệ (vd 1.1 cho thưởng 10%)
            p["qty"] *= t.price
        if p["qty"] <= 1e-9:
            p["qty"], p["cost"] = 0.0, 0.0
    return {"positions": {k: v for k, v in pos.items() if v["qty"] > 0}, "cash": cash, "realized": realized, "dividends": dividends, "fees": fees, "trades": trades}


def equity_curve(transactions: list, store: MarketStore, fee_rate: float, tax_rate: float, days: int = 250) -> pd.DataFrame:
    """Đường tài sản theo ngày (tiền + giá trị cổ phiếu theo giá đóng cửa)."""
    idx = store.raw("VNINDEX")
    dates = list(idx["date"].tail(days))
    txs = sorted(transactions, key=lambda x: (x.trade_date, x.id))
    rows = []
    for d in dates:
        upto = [t for t in txs if t.trade_date <= d]
        b = build_positions(upto, fee_rate, tax_rate)
        mv = 0
        for tk, p in b["positions"].items():
            df = store.raw(tk)
            if df is None:
                continue
            px = df.loc[df["date"] <= d, "close"]
            if len(px):
                mv += p["qty"] * float(px.iloc[-1])
        rows.append({"date": d, "equity": b["cash"] + mv, "cash": b["cash"], "stock_value": mv})
    ec = pd.DataFrame(rows)
    if len(ec):
        # Bắt đầu đường tài sản từ phiên có giao dịch đầu tiên (tránh chuỗi số 0 làm hỏng chỉ số hiệu suất)
        nz = ec.index[ec["equity"] > 0]
        if len(nz):
            ec = ec.loc[nz[0]:].reset_index(drop=True)
        ec = ec.merge(idx[["date", "close"]].rename(columns={"close": "vnindex"}), on="date", how="left")
    return ec


def perf_metrics(ec: pd.DataFrame, trades: list[dict]) -> dict:
    out = {}
    if len(ec) > 1 and ec["equity"].iloc[0] > 0:
        eq = ec["equity"]
        years = max(len(eq) / 250, 1 / 250)
        out["cagr_pct"] = round(((eq.iloc[-1] / eq.iloc[0]) ** (1 / years) - 1) * 100, 2) if eq.iloc[-1] > 0 else None
        out["sessions"] = int(len(eq))
        r = eq.pct_change().dropna()
        out["total_return_pct"] = round((eq.iloc[-1] / eq.iloc[0] - 1) * 100, 2)
        vn = ec["vnindex"]
        out["vnindex_return_pct"] = round((vn.iloc[-1] / vn.iloc[0] - 1) * 100, 2)
        for name, n in (("day", 1), ("week", 5), ("month", 21), ("year", 250)):
            if len(eq) > n:
                out[f"ret_{name}_pct"] = round((eq.iloc[-1] / eq.iloc[-1 - n] - 1) * 100, 2)
        dd = eq / eq.cummax() - 1
        out["max_drawdown_pct"] = round(float(dd.min()) * 100, 2)
        rf = 0.045 / 250
        ex = r - rf
        out["sharpe"] = round(float(ex.mean() / r.std() * np.sqrt(250)), 2) if r.std() > 0 else None
        downside = r[r < 0].std()
        out["sortino"] = round(float(ex.mean() / downside * np.sqrt(250)), 2) if downside and downside > 0 else None
        out["volatility_pct"] = round(float(r.std() * np.sqrt(250)) * 100, 2)
    if trades:
        pnls = np.array([t["pnl"] for t in trades])
        wins, losses = pnls[pnls > 0], pnls[pnls <= 0]
        out["trades"] = len(trades)
        out["win_rate_pct"] = round(float((pnls > 0).mean()) * 100, 1)
        out["avg_win"] = round(float(wins.mean()), 0) if len(wins) else 0
        out["avg_loss"] = round(float(losses.mean()), 0) if len(losses) else 0
        out["profit_factor"] = round(float(wins.sum() / abs(losses.sum())), 2) if len(losses) and losses.sum() != 0 else None
    return out


def health_score(positions: dict, store: MarketStore, cash: float, margin_debt: float, market_health: float, features: pd.DataFrame) -> dict:
    mv = {}
    for tk, p in positions.items():
        df = store.raw(tk)
        if df is not None:
            mv[tk] = p["qty"] * float(df["close"].iloc[-1])
    total = sum(mv.values()) + cash
    if total <= 0:
        return {"score": 0, "components": [], "risks": ["Danh mục trống"]}
    weights = {k: v / total for k, v in mv.items()}
    risks = []
    comps = {}
    # 1) Tập trung cổ phiếu (HHI)
    hhi = sum(w * w for w in weights.values())
    comps["tap_trung_co_phieu"] = max(0, 20 - (hhi - 0.1) * 60) if weights else 20
    if max(weights.values(), default=0) > 0.35:
        risks.append(f"Một cổ phiếu chiếm hơn 35% tài sản ({max(weights, key=weights.get)})")
    # 2) Tập trung ngành
    sec_w: dict[str, float] = {}
    for tk, w in weights.items():
        inst = store.instrument(tk)
        sec_w[inst.sector if inst else "?"] = sec_w.get(inst.sector if inst else "?", 0) + w
    top_sec = max(sec_w.values(), default=0)
    comps["tap_trung_nganh"] = max(0, 15 - max(0, top_sec - 0.4) * 40)
    if top_sec > 0.5:
        risks.append(f"Ngành {max(sec_w, key=sec_w.get)} chiếm {top_sec * 100:.0f}% danh mục")
    # 3) Tương quan
    rets = {}
    for tk in weights:
        df = store.df(tk)
        if df is not None:
            rets[tk] = df.set_index("date")["ret1"].tail(120)
    if len(rets) >= 2:
        corr = pd.DataFrame(rets).corr().values
        avg_corr = float((corr.sum() - len(corr)) / (len(corr) * (len(corr) - 1)))
    else:
        avg_corr = 1.0 if rets else 0
    comps["tuong_quan"] = max(0, 15 - max(0, avg_corr - 0.3) * 30)
    if avg_corr > 0.6:
        risks.append(f"Tương quan trung bình giữa các mã cao ({avg_corr:.2f}): đa dạng hóa kém")
    # 4) Thanh khoản
    liq_pen = 0
    for tk, w in weights.items():
        f = features.loc[tk] if tk in features.index else None
        if f is not None and f["val_ma20"] and mv[tk] > f["val_ma20"] * 0.05:
            liq_pen += 5
            risks.append(f"{tk}: giá trị nắm giữ lớn hơn 5% GTGD bình quân, khó thoát nhanh")
    comps["thanh_khoan"] = max(0, 10 - liq_pen)
    # 5) Đòn bẩy
    lev = margin_debt / total if total else 0
    comps["don_bay"] = max(0, 10 - lev * 25)
    if lev > 0.3:
        risks.append(f"Dư nợ margin {lev * 100:.0f}% tài sản")
    # 6) Suy giảm xu hướng của các mã nắm giữ
    weak = [tk for tk in weights if tk in features.index and not features.loc[tk]["above_ma50"]]
    comps["xu_huong"] = max(0, 15 - 15 * sum(weights[t] for t in weak))
    if weak:
        risks.append(f"Các mã dưới MA50: {', '.join(weak)}")
    # 7) Rủi ro đảo chiều thị trường
    comps["thi_truong"] = 15 * min(1, market_health / 70)
    if market_health < 41:
        risks.append(f"Sức khỏe thị trường thấp ({market_health:.0f}/100)")
    score = sum(comps.values())
    names = {"tap_trung_co_phieu": "Tập trung cổ phiếu", "tap_trung_nganh": "Tập trung ngành", "tuong_quan": "Tương quan", "thanh_khoan": "Rủi ro thanh khoản",
             "don_bay": "Đòn bẩy", "xu_huong": "Xu hướng các mã", "thi_truong": "Rủi ro thị trường"}
    return {"score": round(score, 1), "components": [{"key": k, "name": names[k], "points": round(v, 1)} for k, v in comps.items()], "risks": risks,
            "weights": {k: round(v * 100, 1) for k, v in weights.items()}, "sector_weights": {k: round(v * 100, 1) for k, v in sec_w.items()},
            "cash_pct": round(cash / total * 100, 1), "avg_correlation": round(avg_corr, 2)}


def holding_betas(positions: dict, store: MarketStore) -> dict[str, float]:
    idx = store.df("VNINDEX")["ret1"]
    out = {}
    for tk in positions:
        df = store.df(tk)
        out[tk] = _beta(df["ret1"], idx) if df is not None else 1.0
    return out
