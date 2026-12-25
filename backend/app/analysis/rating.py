"""Stock AI: StockVision Rating (0–100) với 8 tiêu chí, xếp hạng A+..E và giải thích từng thành phần."""
from __future__ import annotations

import numpy as np
import pandas as pd

MAX_POINTS = {"quality": 15, "growth": 15, "valuation": 10, "technical": 15, "money_flow": 15, "relative_strength": 10, "sector": 10, "safety": 10}
NAMES = {"quality": "Chất lượng doanh nghiệp", "growth": "Khả năng tăng trưởng", "valuation": "Định giá", "technical": "Xu hướng kỹ thuật",
         "money_flow": "Sức mạnh dòng tiền", "relative_strength": "Sức mạnh tương đối", "sector": "Sức mạnh ngành", "safety": "Mức độ an toàn"}


def grade_of(score: float) -> tuple[str, str]:
    if score >= 90:
        return "A+", "Rất nổi bật"
    if score >= 80:
        return "A", "Tốt"
    if score >= 70:
        return "B+", "Tích cực"
    if score >= 60:
        return "B", "Khá"
    if score >= 50:
        return "C", "Trung bình"
    if score >= 40:
        return "D", "Yếu"
    return "E", "Rủi ro cao"


def _lin(x, lo, hi, pts):
    """Nội suy tuyến tính x trong [lo, hi] -> [0, pts]."""
    if x is None or (isinstance(x, float) and np.isnan(x)):
        return pts * 0.4
    return float(np.clip((x - lo) / (hi - lo), 0, 1) * pts)


def rate(row: pd.Series, sector_score: float, weights: dict | None = None) -> dict:
    mp = {**MAX_POINTS, **(weights or {})}
    parts = {}
    why = {}
    # 1) Chất lượng
    q = _lin(row.get("roe"), 5, 25, mp["quality"] * 0.5) + _lin(row.get("net_margin"), 2, 20, mp["quality"] * 0.25)
    ocf = row.get("ocf_positive")
    ocf = None if ocf is None or (isinstance(ocf, float) and np.isnan(ocf)) else bool(ocf)
    # Chưa có số liệu dòng tiền: chấm mức trung tính như mọi chỉ tiêu thiếu khác, không coi là âm.
    q += mp["quality"] * 0.15 * (0.4 if ocf is None else 1.0 if ocf else 0.0)
    q += _lin(-(row.get("debt_to_equity") or 0.8), -2.0, 0, mp["quality"] * 0.10)
    parts["quality"] = q
    ocf_text = "chưa có số liệu dòng tiền KD" if ocf is None else f"dòng tiền KD {'dương' if ocf else 'âm'}"
    why["quality"] = f"ROE {row.get('roe')}%, biên ròng {row.get('net_margin')}%, {ocf_text}"
    # 2) Tăng trưởng
    g = _lin(row.get("profit_growth"), -10, 40, mp["growth"] * 0.65) + _lin(row.get("revenue_growth"), -10, 30, mp["growth"] * 0.35)
    parts["growth"] = g
    # profit_growth: lợi nhuận 4 quý gần nhất so với 4 quý liền trước; revenue_growth: doanh thu quý gần nhất so với cùng kỳ.
    signed = lambda v: "chưa có số liệu" if v is None or (isinstance(v, float) and np.isnan(v)) else f"{v:+.1f}%"  # noqa: E731
    why["growth"] = f"LNST 4 quý gần nhất {signed(row.get('profit_growth'))}, doanh thu quý gần nhất {signed(row.get('revenue_growth'))} so với cùng kỳ"
    # 3) Định giá
    v = _lin(-(row.get("pe_vs_sector") if row.get("pe_vs_sector") is not None else 0), -40, 30, mp["valuation"] * 0.5)
    v += _lin(-(row.get("pb_vs_sector") if row.get("pb_vs_sector") is not None else 0), -40, 30, mp["valuation"] * 0.3)
    peg = (row.get("pe") / row.get("profit_growth")) if row.get("pe") and row.get("profit_growth") and row.get("profit_growth") > 0 else None
    v += _lin(-(peg if peg is not None else 2.0), -3, -0.5, mp["valuation"] * 0.2)
    parts["valuation"] = v
    why["valuation"] = f"P/E {row.get('pe')} ({row.get('pe_vs_sector')}% so với trung vị ngành), P/B {row.get('pb')}, PEG {round(peg, 2) if peg else 'n/a'}"
    # 4) Kỹ thuật
    t = 0
    t += mp["technical"] * 0.25 if row.get("above_ma20") else 0
    t += mp["technical"] * 0.25 if row.get("above_ma50") else 0
    t += mp["technical"] * 0.15 if row.get("above_ma200") else 0
    t += mp["technical"] * 0.15 if row.get("ma20_gt_ma50") else 0
    t += _lin(row.get("adx"), 15, 40, mp["technical"] * 0.1) if row.get("above_ma20") else 0
    t += mp["technical"] * 0.1 if (row.get("macd_hist") or 0) > 0 else 0
    parts["technical"] = t
    why["technical"] = f"{'Trên' if row.get('above_ma20') else 'Dưới'} MA20, {'trên' if row.get('above_ma50') else 'dưới'} MA50, ADX {row.get('adx')}, MACD {'dương' if (row.get('macd_hist') or 0) > 0 else 'âm'}"
    # 5) Dòng tiền
    m = _lin(row.get("vol_ratio"), 0.6, 1.8, mp["money_flow"] * 0.3) + _lin(row.get("cmf"), -0.15, 0.2, mp["money_flow"] * 0.3)
    m += _lin(row.get("mfi"), 30, 75, mp["money_flow"] * 0.2) + _lin(row.get("obv_slope"), -0.1, 0.15, mp["money_flow"] * 0.1)
    m += mp["money_flow"] * 0.1 if (row.get("foreign_net_5d") or 0) > 0 else 0
    parts["money_flow"] = m
    why["money_flow"] = f"KL/TB20 {row.get('vol_ratio')}x, CMF {row.get('cmf')}, MFI {row.get('mfi')}, khối ngoại 5 phiên {'mua' if (row.get('foreign_net_5d') or 0) > 0 else 'bán'} ròng"
    # 6) Sức mạnh tương đối
    r = _lin(row.get("rs20"), -8, 10, mp["relative_strength"] * 0.6) + _lin(row.get("rs60"), -15, 20, mp["relative_strength"] * 0.4)
    parts["relative_strength"] = r
    why["relative_strength"] = f"Mạnh hơn VN-Index {row.get('rs20')} điểm % (20 phiên), {row.get('rs60')} điểm % (60 phiên)"
    # 7) Ngành
    parts["sector"] = _lin(sector_score, 20, 90, mp["sector"])
    why["sector"] = f"Điểm sức mạnh ngành {sector_score:.0f}/100"
    # 8) An toàn
    s = _lin(-(row.get("atr_pct") or 3), -5, -1.2, mp["safety"] * 0.4) + _lin(row.get("dd_from_high"), -40, -3, mp["safety"] * 0.3)
    s += _lin(np.log10(max(row.get("val_ma20") or 1, 1)), 9, 11.5, mp["safety"] * 0.3)
    parts["safety"] = s
    why["safety"] = f"Biến động ATR {row.get('atr_pct')}%/phiên, cách đỉnh 52 tuần {row.get('dd_from_high')}%, GTGD TB20 {((row.get('val_ma20') or 0) / 1e9):.0f} tỷ"
    total = float(sum(parts.values()) / sum(mp.values()) * 100)
    grade, label = grade_of(total)
    return {"score": round(total, 1), "grade": grade, "label": label,
            "components": [{"key": k, "name": NAMES[k], "points": round(parts[k], 1), "max": mp[k], "why": why[k]} for k in MAX_POINTS]}
