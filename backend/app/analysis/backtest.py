"""Backtesting theo sự kiện, từng phiên: vào lệnh theo chiến lược, thoát theo stop/target/trailing/hết hạn,
có phí, thuế, trượt giá, giới hạn thanh khoản, quy tắc T+2 (chỉ bán từ phiên T+2 chiều -> xấp xỉ T+2), kiểm soát rò rỉ dữ liệu
(chỉ dùng dữ liệu tới phiên hiện tại, BCTC đã công bố), so sánh VN-Index.
"""
from __future__ import annotations

from datetime import date

import numpy as np
import pandas as pd

from ..services.store import MarketStore
from .strategies import Arr, evaluate_all, STRATEGIES


def _fund_asof(funds: list[dict], d) -> dict:
    """BCTC đã công bố tại ngày d (tránh nhìn trước tương lai)."""
    pub = [f for f in funds if f["published_at"] <= d]
    return pub[-1]["data"] if pub else {}


def run_backtest(store: MarketStore, params: dict) -> dict:
    tickers = params.get("tickers") or [i.ticker for i in store.stocks()]
    strategies = params.get("strategies") or ["breakout", "pullback", "trend_following"]
    capital0 = float(params.get("initial_capital", 500_000_000))
    start = pd.to_datetime(params.get("start")).date() if params.get("start") else None
    end = pd.to_datetime(params.get("end")).date() if params.get("end") else None
    fee = float(params.get("fee_rate", 0.0015))
    tax = float(params.get("sell_tax_rate", 0.001))
    slip = float(params.get("slippage_pct", 0.003))
    pos_pct = float(params.get("position_pct", 0.15))
    max_pos = int(params.get("max_positions", 6))
    stop_mult = params.get("stop_atr_mult")  # nếu đặt, ghi đè stop chiến lược
    trail_atr = params.get("trailing_atr_mult")
    max_hold = int(params.get("max_hold_days", 30))
    liq_cap = float(params.get("max_volume_share", 0.05))
    require_market_ok = bool(params.get("require_market_ok", True))
    settlement_days = int(params.get("settlement_days", 2))

    idx = store.df("VNINDEX")
    dates = [d for d in idx["date"].tolist() if (start is None or d >= start) and (end is None or d <= end)]
    if len(dates) < 30:
        return {"error": "Khoảng thời gian quá ngắn"}
    idx_pos = {d: i for i, d in enumerate(idx["date"].tolist())}
    mok = ((idx["close"] > idx["ma50"]) | ((idx["close"] > idx["ma20"]) & (idx["ma20_slope"] > 0))).fillna(True).values
    arrs: dict[str, Arr] = {}
    dpos: dict[str, dict] = {}
    funds = {}
    for t in tickers:
        df = store.df(t)
        if df is None or len(df) < 100:
            continue
        arrs[t] = Arr(df)
        dpos[t] = {d: i for i, d in enumerate(df["date"].tolist())}
        funds[t] = store.fundamentals(t)
    sector_scores = {k: 60.0 for k in store.sectors()}  # trung tính trong backtest (tránh dùng điểm ngành hiện tại cho quá khứ)

    cash = capital0
    positions: dict[str, dict] = {}
    trades: list[dict] = []
    curve = []
    for d in dates:
        gi = idx_pos[d]
        market_ok = bool(mok[gi])
        # 1) Thoát lệnh
        for t in list(positions):
            p = positions[t]
            a = arrs[t]
            i = dpos[t].get(d)
            if i is None:
                continue
            p["days"] += 1
            if trail_atr:
                p["stop"] = max(p["stop"], a.close[i - 1] - trail_atr * a.atr[i - 1])
            reason, px = None, None
            can_sell = p["days"] >= settlement_days
            if can_sell and a.low[i] <= p["stop"]:
                reason, px = "stop", min(a.open[i], p["stop"]) if a.open[i] < p["stop"] else p["stop"]
            elif can_sell and a.high[i] >= p["target"]:
                reason, px = "target", p["target"] if a.open[i] < p["target"] else a.open[i]
            elif can_sell and p["days"] >= max_hold:
                reason, px = "time", a.close[i]
            elif can_sell and require_market_ok and not market_ok and a.close[i] < a.ma20[i]:
                reason, px = "market", a.close[i]
            if reason:
                px = px * (1 - slip)
                proceeds = p["qty"] * px * (1 - fee - tax)
                pnl = proceeds - p["cost"]
                cash += proceeds
                trades.append({"ticker": t, "strategy": p["strategy"], "entry_date": str(p["entry_date"]), "exit_date": str(d), "entry": round(p["entry"], 0),
                               "exit": round(px, 0), "qty": p["qty"], "pnl": round(pnl, 0), "pnl_pct": round(pnl / p["cost"] * 100, 2), "days": p["days"], "reason": reason})
                del positions[t]
        # 2) Vào lệnh (tín hiệu của phiên d, khớp giá mở cửa phiên sau để tránh nhìn trước)
        if len(positions) < max_pos and (market_ok or not require_market_ok):
            cands = []
            for t, a in arrs.items():
                if t in positions:
                    continue
                i = dpos[t].get(d)
                if i is None or i < 60 or i + 1 >= a.n:
                    continue
                ctx = {"market_ok": market_ok, "idx_ret20": float(idx["ret20"].iloc[gi]) if not np.isnan(idx["ret20"].iloc[gi]) else 0,
                       "idx_ret60": float(idx["ret60"].iloc[gi]) if not np.isnan(idx["ret60"].iloc[gi]) else 0,
                       "sector_score": sector_scores.get(store.instrument(t).sector, 60), "sector": store.instrument(t).sector}
                res = evaluate_all(a, i, _fund_asof(funds[t], d), ctx, strategies)
                if res:
                    best = max(res, key=lambda r: r["strength"])
                    cands.append((t, i, best))
            cands.sort(key=lambda x: -x[2]["strength"])
            for t, i, best in cands[: max_pos - len(positions)]:
                a = arrs[t]
                entry = a.open[i + 1] * (1 + slip)
                if entry > best["entry_high"] * 1.03:  # gap quá xa vùng mua -> bỏ qua
                    continue
                equity = cash + sum(p["qty"] * arrs[k].close[dpos[k][d]] for k, p in positions.items() if d in dpos[k])
                budget = min(cash, equity * pos_pct)
                qty = int(budget / (entry * (1 + fee)) / 100) * 100
                vol_cap = int(a.vol_ma20[i] * liq_cap / 100) * 100 if not np.isnan(a.vol_ma20[i]) else qty
                qty = min(qty, vol_cap)
                if qty <= 0:
                    continue
                cost = qty * entry * (1 + fee)
                cash -= cost
                stop = entry - stop_mult * a.atr[i] if stop_mult else best["stop"]
                positions[t] = {"qty": qty, "entry": entry, "cost": cost, "stop": stop, "target": best["target2"], "entry_date": a.date[i + 1],
                                "strategy": best["strategy"], "days": 0}
        mv = sum(p["qty"] * arrs[k].close[dpos[k][d]] for k, p in positions.items() if d in dpos[k])
        curve.append({"date": str(d), "equity": round(cash + mv, 0), "cash": round(cash, 0), "vnindex": float(idx["close"].iloc[gi]), "positions": len(positions)})
    # Đóng vị thế cuối kỳ (đánh giá theo giá đóng cửa)
    last_d = dates[-1]
    for t, p in positions.items():
        i = dpos[t].get(last_d)
        if i is None:
            continue
        px = arrs[t].close[i]
        proceeds = p["qty"] * px * (1 - fee - tax)
        trades.append({"ticker": t, "strategy": p["strategy"], "entry_date": str(p["entry_date"]), "exit_date": str(last_d), "entry": round(p["entry"], 0),
                       "exit": round(px, 0), "qty": p["qty"], "pnl": round(proceeds - p["cost"], 0), "pnl_pct": round((proceeds - p["cost"]) / p["cost"] * 100, 2), "days": p["days"], "reason": "open_at_end"})
    return {"params": params, "equity_curve": curve, "trades": trades, "summary": summarize(curve, trades, capital0),
            "bias_controls": ["Không dùng dữ liệu tương lai: tín hiệu phiên T, khớp giá mở cửa T+1", "BCTC chỉ dùng khi đã công bố trước ngày tín hiệu",
                              f"Phí {fee * 100:.2f}%, thuế bán {tax * 100:.2f}%, trượt giá {slip * 100:.2f}%", f"Giới hạn {liq_cap * 100:.0f}% KL trung bình 20 phiên",
                              f"Chỉ bán sau T+{settlement_days}", "Vũ trụ cố định theo danh mục hiện có (chưa loại trừ survivorship bias nếu dùng dữ liệu thật)"]}


def summarize(curve: list[dict], trades: list[dict], capital0: float) -> dict:
    if not curve:
        return {}
    eq = pd.Series([c["equity"] for c in curve])
    vn = pd.Series([c["vnindex"] for c in curve])
    years = max(len(eq) / 250, 1 / 250)
    total = eq.iloc[-1] / capital0 - 1
    cagr = (eq.iloc[-1] / capital0) ** (1 / years) - 1
    dd = eq / eq.cummax() - 1
    r = eq.pct_change().dropna()
    sharpe = float((r.mean() - 0.045 / 250) / r.std() * np.sqrt(250)) if r.std() > 0 else None
    downside = r[r < 0].std()
    sortino = float((r.mean() - 0.045 / 250) / downside * np.sqrt(250)) if downside and downside > 0 else None
    # Lợi suất theo tháng từ đường tài sản
    monthly = []
    if curve and "date" in curve[0]:
        s = pd.Series(eq.values, index=pd.to_datetime([c["date"] for c in curve]))
        m = s.resample("ME").last()
        prev = pd.concat([pd.Series([capital0]), m.iloc[:-1]]).values
        monthly = [{"month": d.strftime("%Y-%m"), "return_pct": round((v / p - 1) * 100, 2)} for d, v, p in zip(m.index, m.values, prev) if p > 0]
    pnls = np.array([t["pnl"] for t in trades]) if trades else np.array([])
    wins = pnls[pnls > 0]
    losses = pnls[pnls <= 0]
    streak = cur = 0
    for p in pnls:
        cur = cur + 1 if p <= 0 else 0
        streak = max(streak, cur)
    return {"total_return_pct": round(total * 100, 2), "cagr_pct": round(cagr * 100, 2), "vnindex_return_pct": round((vn.iloc[-1] / vn.iloc[0] - 1) * 100, 2),
            "max_drawdown_pct": round(float(dd.min()) * 100, 2), "sharpe": round(sharpe, 2) if sharpe else None,
            "sortino": round(sortino, 2) if sortino else None, "monthly_returns": monthly,
            "trades": int(len(trades)), "wins": int(len(wins)), "losses": int(len(losses)), "win_rate_pct": round(float(len(wins) / len(pnls) * 100), 1) if len(pnls) else 0,
            "profit_factor": round(float(wins.sum() / abs(losses.sum())), 2) if len(losses) and losses.sum() != 0 else None,
            "expectancy": round(float(pnls.mean()), 0) if len(pnls) else 0, "avg_win": round(float(wins.mean()), 0) if len(wins) else 0,
            "avg_loss": round(float(losses.mean()), 0) if len(losses) else 0, "max_losing_streak": int(streak),
            "final_equity": round(float(eq.iloc[-1]), 0), "total_pnl": round(float(eq.iloc[-1] - capital0), 0)}


def walk_forward(store: MarketStore, params: dict, folds: int = 3) -> dict:
    """Chia khoảng kiểm thử thành `folds` đoạn liên tiếp để xem hiệu quả có ổn định theo thời gian không."""
    idx = store.df("VNINDEX")["date"].tolist()
    start = pd.to_datetime(params.get("start")).date() if params.get("start") else idx[60]
    end = pd.to_datetime(params.get("end")).date() if params.get("end") else idx[-1]
    span = [d for d in idx if start <= d <= end]
    k = len(span) // folds
    out = []
    for f in range(folds):
        seg = span[f * k:(f + 1) * k if f < folds - 1 else None]
        p = {**params, "start": str(seg[0]), "end": str(seg[-1])}
        r = run_backtest(store, p)
        out.append({"fold": f + 1, "start": str(seg[0]), "end": str(seg[-1]), **(r.get("summary") or {})})
    return {"folds": out}
