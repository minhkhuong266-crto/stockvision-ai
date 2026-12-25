"""Risk AI: quy mô vị thế, giải ngân nhiều lần, trailing stop/ATR stop, tỷ trọng theo sức khỏe thị trường, stress test, phân bổ theo mức rủi ro."""
from __future__ import annotations

import math

import numpy as np
import pandas as pd


def position_size(total_equity: float, risk_pct: float, entry: float, stop: float, fee_rate: float = 0.0015, sell_tax: float = 0.001,
                  slippage_pct: float = 0.003, lot: int = 100, cash_available: float | None = None, max_position_pct: float = 0.25) -> dict:
    if entry <= stop:
        return {"error": "Giá cắt lỗ phải thấp hơn giá mua"}
    risk_amount = total_equity * risk_pct
    # Rủi ro mỗi cổ phiếu gồm chênh lệch giá + phí mua + phí/thuế bán + trượt giá
    risk_per_share_raw = entry - stop
    cost_per_share = entry * fee_rate + stop * (fee_rate + sell_tax) + entry * slippage_pct
    risk_per_share = risk_per_share_raw + cost_per_share
    qty_raw = risk_amount / risk_per_share
    qty = int(math.floor(qty_raw / lot) * lot)
    cap_by_pct = int(math.floor(total_equity * max_position_pct / entry / lot) * lot)
    reasons = []
    if qty > cap_by_pct:
        qty = cap_by_pct
        reasons.append(f"Giới hạn tỷ trọng tối đa {max_position_pct * 100:.0f}% tài sản")
    if cash_available is not None:
        cap_cash = int(math.floor(cash_available / (entry * (1 + fee_rate)) / lot) * lot)
        if qty > cap_cash:
            qty = cap_cash
            reasons.append("Giới hạn bởi tiền mặt khả dụng")
    capital = qty * entry
    stages = [
        {"stage": "Mua thăm dò", "pct": 0.4, "qty": int(math.floor(qty * 0.4 / lot) * lot), "condition": "Khi tín hiệu kích hoạt"},
        {"stage": "Mua xác nhận", "pct": 0.4, "qty": int(math.floor(qty * 0.4 / lot) * lot), "condition": "Khi giá giữ trên vùng mua 2–3 phiên hoặc kiểm định thành công"},
    ]
    stages.append({"stage": "Mua gia tăng", "pct": 0.2, "qty": qty - stages[0]["qty"] - stages[1]["qty"], "condition": "Khi vượt đỉnh gần nhất với khối lượng tăng, lãi > 3%"})
    return {"risk_amount": risk_amount, "risk_per_share_raw": risk_per_share_raw, "cost_per_share": round(cost_per_share, 0),
            "risk_per_share": round(risk_per_share, 0), "quantity_raw": round(qty_raw, 0), "quantity": qty, "capital": capital,
            "capital_pct": round(capital / total_equity * 100, 2) if total_equity else 0, "max_loss_if_stop": round(qty * risk_per_share, 0),
            "gap_risk_note": "Nếu giá mở cửa giảm sàn vượt ngưỡng cắt lỗ, mức lỗ thực tế có thể lớn hơn tính toán.", "constraints": reasons,
            "stages": stages, "formula": "Số lượng = (Tổng tài sản × Tỷ lệ rủi ro) / (Giá mua − Giá cắt lỗ + phí, thuế, trượt giá), làm tròn theo lô 100."}


def stop_plans(df: pd.DataFrame, entry: float) -> dict:
    last = df.iloc[-1]
    atr = float(last["atr"])
    return {"atr": round(atr, 0), "atr_stop_2x": round(entry - 2 * atr, 0), "atr_stop_3x": round(entry - 3 * atr, 0),
            "ma20_stop": round(float(last["ma20"]) * 0.98, 0), "swing_low_stop": round(float(df["low"].tail(10).min()) * 0.99, 0),
            "trailing": [{"profit_pct": 5, "action": "Dời dừng lỗ về giá vào (hòa vốn)"}, {"profit_pct": 10, "action": "Chốt 1/3, trailing 2×ATR"},
                         {"profit_pct": 20, "action": "Chốt thêm 1/3, trailing theo MA20"}]}


def exposure_by_health(health_score: float) -> dict:
    if health_score < 21:
        return {"max_exposure_pct": 10, "note": "Rủi ro rất cao: ưu tiên tiền mặt, chỉ giữ vị thế phòng thủ."}
    if health_score < 41:
        return {"max_exposure_pct": 30, "note": "Tiêu cực: giải ngân thăm dò, tỷ trọng thấp."}
    if health_score < 56:
        return {"max_exposure_pct": 50, "note": "Trung tính: chọn lọc, mua thăm dò theo tín hiệu."}
    if health_score < 71:
        return {"max_exposure_pct": 75, "note": "Tích cực: tăng tỷ trọng theo xu hướng xác nhận."}
    if health_score < 86:
        return {"max_exposure_pct": 90, "note": "Tăng trưởng mạnh: có thể giải ngân gần tối đa, giữ kỷ luật cắt lỗ."}
    return {"max_exposure_pct": 70, "note": "Tăng rất mạnh: kiểm tra quá nhiệt, chốt lời từng phần."}


def beta(stock: pd.Series, index: pd.Series, n: int = 120) -> float:
    s = stock.tail(n).values
    m = index.tail(n).values
    if len(s) < 30 or np.nanstd(m) == 0:
        return 1.0
    mask = ~np.isnan(s) & ~np.isnan(m)
    cov = np.cov(s[mask], m[mask])
    return float(cov[0, 1] / cov[1, 1]) if cov[1, 1] else 1.0


def stress_test(holdings: list[dict], betas: dict[str, float], cash: float, shocks=(-3, -5, -10, -20)) -> list[dict]:
    """holdings: [{ticker, market_value}]"""
    total = cash + sum(h["market_value"] for h in holdings)
    out = []
    for s in shocks:
        loss = 0
        detail = []
        for h in holdings:
            b = betas.get(h["ticker"], 1.0)
            l = h["market_value"] * (s / 100) * b
            loss += l
            detail.append({"ticker": h["ticker"], "beta": round(b, 2), "pnl": round(l, 0)})
        out.append({"shock_pct": s, "portfolio_pnl": round(loss, 0), "portfolio_pct": round(loss / total * 100, 2) if total else 0,
                    "equity_after": round(total + loss, 0), "detail": detail})
    return out


def allocation_plans(amount: float, candidates: pd.DataFrame, health_score: float) -> list[dict]:
    """Ba phương án phân bổ theo mức rủi ro: thận trọng / cân bằng / tăng trưởng từ các cổ phiếu điểm cao."""
    exp = exposure_by_health(health_score)["max_exposure_pct"]
    plans = []
    specs = [("Thận trọng", 0.5, 4, ["safety", "dividend_yield"]), ("Cân bằng", 0.75, 5, ["ai_score"]), ("Tăng trưởng", 1.0, 6, ["radar_score", "rs20"])]
    for name, k, n, sort_cols in specs:
        invest_pct = min(exp * k, 100)
        pool = candidates.copy()
        if name == "Thận trọng":
            pool = pool[(pool["atr_pct"] < 3) & (pool["ai_score"] > 60)]
            pool = pool.sort_values(["ai_score"], ascending=False)
        elif name == "Cân bằng":
            pool = pool[pool["ai_score"] > 65].sort_values("ai_score", ascending=False)
        else:
            pool = pool[(pool["ai_score"] > 60)].sort_values(["radar_score", "rs20"], ascending=False)
        # tối đa 2 mã / ngành
        picked = []
        per_sector = {}
        for _, r in pool.iterrows():
            if per_sector.get(r["sector"], 0) >= 2:
                continue
            picked.append(r)
            per_sector[r["sector"]] = per_sector.get(r["sector"], 0) + 1
            if len(picked) >= n:
                break
        if not picked:
            continue
        w = 1 / len(picked)
        invest = amount * invest_pct / 100
        lines = []
        for r in picked:
            alloc = invest * w
            qty = int(alloc / r["close"] / 100) * 100
            lines.append({"ticker": r["ticker"], "sector": r["sector"], "price": r["close"], "weight_pct": round(w * invest_pct, 1), "quantity": qty,
                          "amount": qty * r["close"], "ai_score": r["ai_score"], "stop_suggest": round(r["close"] * (1 - 0.07), 0)})
        used = sum(l["amount"] for l in lines)
        plans.append({"name": name, "invest_pct": invest_pct, "cash_pct": round(100 - used / amount * 100, 1), "lines": lines,
                      "max_loss_at_stop": round(used * 0.07, 0), "note": f"Tỷ trọng tối đa theo sức khỏe thị trường {health_score:.0f}/100: {exp}%."})
    return plans
