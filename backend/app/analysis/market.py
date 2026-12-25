"""Market AI: Market Health Score, chu kỳ 9 giai đoạn, cảnh báo đảo chiều sớm, độ rộng thị trường."""
from __future__ import annotations

import numpy as np
import pandas as pd

from ..services.store import MarketStore

DEFAULT_WEIGHTS = {"trend": 25, "breadth": 20, "money_flow": 20, "liquidity": 15, "sector": 10, "risk": 10}

HEALTH_BANDS = [
    (0, 20, "Rủi ro rất cao", "#8B0000"), (21, 40, "Tiêu cực", "#FF4560"), (41, 55, "Trung tính", "#F5C542"),
    (56, 70, "Tích cực", "#7FDDB0"), (71, 85, "Tăng trưởng mạnh", "#00C878"), (86, 100, "Tăng rất mạnh, cần kiểm tra quá nhiệt", "#00835A"),
]

CYCLE_PHASES = {1: "Giảm mạnh", 2: "Tìm đáy", 3: "Tích lũy", 4: "Hồi phục", 5: "Xác nhận xu hướng tăng", 6: "Tăng tốc",
                7: "Có dấu hiệu phân phối", 8: "Suy yếu", 9: "Xác nhận xu hướng giảm"}


def _clip(x, lo=0, hi=100):
    return float(max(lo, min(hi, x)))


def health_band(score: float):
    for lo, hi, label, color in HEALTH_BANDS:
        if lo <= round(score) <= hi:
            return label, color
    return HEALTH_BANDS[-1][2], HEALTH_BANDS[-1][3]


def breadth(store: MarketStore, i: int = -1) -> dict:
    adv = dec = unch = above20 = above50 = above200 = n = 0
    new_high = new_low = 0
    for inst in store.stocks():
        df = store.df(inst.ticker)
        if df is None or len(df) < abs(i) + 1:
            continue
        r = df.iloc[i]
        n += 1
        if r["ret1"] > 0.0005:
            adv += 1
        elif r["ret1"] < -0.0005:
            dec += 1
        else:
            unch += 1
        above20 += int(r["close"] > r["ma20"])
        above50 += int(r["close"] > r["ma50"])
        above200 += int(r["close"] > r["ma200"]) if not np.isnan(r["ma200"]) else 0
        new_high += int(r["close"] >= r["hi52"] * 0.995) if not np.isnan(r["hi52"]) else 0
        new_low += int(r["close"] <= r["lo52"] * 1.005) if not np.isnan(r["lo52"]) else 0
    return {"advancers": adv, "decliners": dec, "unchanged": unch, "total": n, "pct_above_ma20": above20 / max(n, 1) * 100,
            "pct_above_ma50": above50 / max(n, 1) * 100, "pct_above_ma200": above200 / max(n, 1) * 100,
            "new_52w_high": new_high, "new_52w_low": new_low}


def compute_health(store: MarketStore, sector_table: pd.DataFrame | None, weights: dict | None = None, i: int = -1) -> dict:
    w = {**DEFAULT_WEIGHTS, **(weights or {})}
    tot = sum(w.values()) or 100
    idx = store.df("VNINDEX")
    r = idx.iloc[i]
    br = breadth(store, i)

    # 1) Xu hướng chỉ số: vị trí so với MA, độ dốc, ADX hướng
    trend = 50
    trend += 15 if r["close"] > r["ma20"] else -15
    trend += 15 if r["close"] > r["ma50"] else -15
    trend += 10 if (not np.isnan(r["ma200"]) and r["close"] > r["ma200"]) else -10
    trend += _clip(r["ma20_slope"] * 1000, -10, 10)
    trend = _clip(trend)
    # 2) Độ rộng
    bsc = _clip(0.5 * br["pct_above_ma20"] + 0.5 * br["pct_above_ma50"] + (br["advancers"] - br["decliners"]) / max(br["total"], 1) * 25)
    # 3) Dòng tiền
    mf = _clip(50 + (r["cmf"] * 150 if not np.isnan(r["cmf"]) else 0) + ((r["mfi"] - 50) * 0.6 if not np.isnan(r["mfi"]) else 0)
               + np.sign(idx["foreign_net"].iloc[i - 4:i + 1 if i != -1 else None].sum()) * 8)
    # 4) Thanh khoản so với trung bình 20 phiên
    val_ma20 = idx["val_ma20"].iloc[i]
    liq_ratio = idx["value"].iloc[i] / val_ma20 if not np.isnan(val_ma20) and val_ma20 > 0 else 1   # chưa có số -> trung tính
    liq = _clip(50 + (liq_ratio - 1) * 120)
    # 5) Sức mạnh nhóm ngành: trung bình top 5 ngành theo điểm
    sec = _clip(float(sector_table["score"].head(5).mean())) if sector_table is not None and len(sector_table) else 50
    # 6) Biến động và rủi ro: ATR%, drawdown
    atrp = r["atr_pct"] * 100 if not np.isnan(r["atr_pct"]) else 1
    dd = r["dd_from_high"] * 100 if not np.isnan(r["dd_from_high"]) else 0
    risk = _clip(100 - min(50, max(0, atrp - 0.7) * 20) - min(45, max(0, -dd) * 1.2))

    comps = {"trend": trend, "breadth": bsc, "money_flow": mf, "liquidity": liq, "sector": sec, "risk": risk}
    score = sum(comps[k] * w[k] for k in comps) / tot
    label, color = health_band(score)
    names = {"trend": "Xu hướng chỉ số", "breadth": "Độ rộng thị trường", "money_flow": "Sức mạnh dòng tiền", "liquidity": "Thanh khoản",
             "sector": "Sức mạnh nhóm ngành", "risk": "Biến động và rủi ro"}
    return {"score": round(score, 1), "label": label, "color": color, "weights": w,
            "components": [{"key": k, "name": names[k], "score": round(v, 1), "weight": w[k]} for k, v in comps.items()],
            "breadth": br, "liquidity_vs_avg20": round((liq_ratio - 1) * 100, 1), "overheated": bool(score >= 86 and r["rsi"] > 75),
            "date": str(idx["date"].iloc[i])}


def health_history(store: MarketStore, sector_table, weights, days: int = 60) -> list[dict]:
    out = []
    n = len(store.df("VNINDEX"))
    for k in range(days, 0, -1):
        i = n - k
        if i < 60:
            continue
        h = compute_health(store, sector_table, weights, i=i - n)
        out.append({"date": h["date"], "score": h["score"]})
    return out


def detect_cycle(store: MarketStore, br: dict) -> dict:
    idx = store.df("VNINDEX")
    r = idx.iloc[-1]
    c, ma20, ma50, ma200 = r["close"], r["ma20"], r["ma50"], r["ma200"]
    ret20, ret60 = r["ret20"], r["ret60"]
    dd = r["dd_from_high"]
    slope20, slope50 = r["ma20_slope"], r["ma50_slope"]
    rsi = r["rsi"]
    vol_trend = idx["volume"].tail(10).mean() / idx["volume"].tail(60).mean()
    distribution_days = int(((idx["ret1"].tail(25) < -0.002) & (idx["volume"].tail(25) > idx["volume"].shift(1).tail(25))).sum())
    pa20 = br["pct_above_ma20"]
    reasons = []
    if c < ma50 and slope50 < -0.01 and ret20 < -0.06:
        phase = 1 if ret20 < -0.10 or rsi < 30 else 9
        reasons.append("Giá dưới MA50, MA50 dốc xuống, giảm hơn 6% trong 20 phiên")
    elif c < ma50 and ret20 < 0 and rsi < 40 and vol_trend > 1.1 and ret20 > -0.10:
        phase = 2
        reasons.append("Giá dưới MA50, RSI thấp nhưng khối lượng tăng: dấu hiệu tìm đáy")
    elif abs(ret20) < 0.03 and r["range20"] < 0.06 and c < ma50 * 1.03:
        phase = 3
        reasons.append("Biên độ 20 phiên hẹp, giá quanh MA50: tích lũy")
    elif c > ma20 and c < ma50 * 1.02 and ret20 > 0:
        phase = 4
        reasons.append("Giá vượt MA20, tiếp cận MA50: hồi phục")
    elif c > ma20 > ma50 and slope50 > 0 and ret60 > 0 and ret20 > 0.06 and (rsi > 70 or distribution_days >= 4):
        phase = 7 if distribution_days >= 4 else 6
        reasons.append(f"Xu hướng tăng mạnh, RSI {rsi:.0f}, {distribution_days} phiên phân phối trong 25 phiên")
    elif c > ma20 > ma50 and slope50 > 0:
        phase = 5
        reasons.append("Giá > MA20 > MA50 và MA50 dốc lên: xu hướng tăng được xác nhận")
    elif c < ma20 and ma20 > ma50 and ret20 < 0:
        phase = 8
        reasons.append("Giá rơi dưới MA20 trong xu hướng tăng, độ rộng thu hẹp: suy yếu")
    else:
        phase = 3 if ret20 > -0.03 else 8
        reasons.append("Trạng thái trung gian, phân loại theo động lượng 20 phiên")
    if pa20 < 30 and phase in (5, 6):
        reasons.append(f"Cảnh báo: chỉ {pa20:.0f}% cổ phiếu trên MA20, chỉ số tăng nhờ ít mã trụ")
    return {"phase": phase, "name": CYCLE_PHASES[phase], "phases": CYCLE_PHASES, "reasons": reasons,
            "metrics": {"close": round(float(c), 2), "ma20": round(float(ma20), 2), "ma50": round(float(ma50), 2), "ma200": round(float(ma200), 2) if not np.isnan(ma200) else None,
                        "ret20": round(float(ret20) * 100, 2), "ret60": round(float(ret60) * 100, 2), "rsi": round(float(rsi), 1),
                        "drawdown_from_52w_high": round(float(dd) * 100, 2), "distribution_days_25": distribution_days, "pct_above_ma20": round(pa20, 1)}}


def reversal_warnings(store: MarketStore, br: dict, prev_br: dict, sector_table: pd.DataFrame) -> list[dict]:
    idx = store.df("VNINDEX")
    seg = idx.tail(30)
    w = []
    # 1) Phân kỳ giá - khối lượng, RSI, MACD
    price_up = seg["close"].iloc[-1] > seg["close"].iloc[-10]
    vol_dn = seg["volume"].tail(5).mean() < seg["volume"].iloc[-15:-5].mean() * 0.85
    if price_up and vol_dn:
        w.append({"type": "phan_ky_gia_khoi_luong", "severity": "medium", "title": "Giá tăng nhưng khối lượng giảm",
                  "detail": f"Khối lượng 5 phiên gần nhất thấp hơn {100 - seg['volume'].tail(5).mean() / seg['volume'].iloc[-15:-5].mean() * 100:.0f}% so với 10 phiên trước."})
    hi_now, hi_prev = seg["close"].iloc[-5:].max(), seg["close"].iloc[-20:-5].max()
    rsi_now, rsi_prev = seg["rsi"].iloc[-5:].max(), seg["rsi"].iloc[-20:-5].max()
    if hi_now > hi_prev and rsi_now < rsi_prev - 3:
        w.append({"type": "phan_ky_rsi", "severity": "high", "title": "Phân kỳ âm RSI", "detail": f"Chỉ số lập đỉnh cao hơn nhưng RSI thấp hơn ({rsi_now:.0f} so với {rsi_prev:.0f})."})
    if hi_now > hi_prev and seg["macd_hist"].iloc[-1] < seg["macd_hist"].iloc[-10]:
        w.append({"type": "phan_ky_macd", "severity": "medium", "title": "Phân kỳ âm MACD", "detail": "Đỉnh giá cao hơn nhưng MACD histogram suy giảm."})
    lo_now, lo_prev = seg["close"].iloc[-5:].min(), seg["close"].iloc[-20:-5].min()
    if lo_now < lo_prev and seg["rsi"].iloc[-5:].min() > seg["rsi"].iloc[-20:-5].min() + 3:
        w.append({"type": "phan_ky_duong", "severity": "info", "title": "Phân kỳ dương RSI", "detail": "Đáy giá thấp hơn nhưng RSI cao hơn: khả năng phục hồi."})
    # 2) Thanh khoản tăng nhưng chỉ số không tăng
    if seg["value"].tail(3).mean() > seg["val_ma20"].iloc[-1] * 1.2 and abs(seg["ret1"].tail(3).sum()) < 0.004:
        w.append({"type": "thanh_khoan_tang_gia_dung", "severity": "high", "title": "Thanh khoản tăng mạnh nhưng chỉ số đứng yên", "detail": "Dấu hiệu trao tay khối lượng lớn ở vùng giá cao (phân phối tiềm năng)."})
    # 3) Độ rộng thu hẹp, nhóm dẫn dắt suy yếu
    if br["decliners"] > br["advancers"] * 1.5 and idx["ret1"].iloc[-1] > -0.003:
        w.append({"type": "do_rong_xau", "severity": "medium", "title": "Số mã giảm áp đảo dù chỉ số giữ giá", "detail": f"{br['decliners']} mã giảm / {br['advancers']} mã tăng."})
    leaders = sector_table.head(3)
    if len(leaders) and (leaders["ret5"] < 0).sum() >= 2:
        w.append({"type": "dan_dat_suy_yeu", "severity": "medium", "title": "Nhóm dẫn dắt suy yếu", "detail": "2/3 ngành mạnh nhất giảm trong 5 phiên."})
    # 4) Phân phối và áp lực bán bất thường
    dist = int(((idx["ret1"].tail(25) < -0.002) & (idx["volume"].tail(25) > idx["volume"].shift(1).tail(25))).sum())
    if dist >= 4:
        w.append({"type": "phan_phoi", "severity": "high" if dist >= 6 else "medium", "title": f"{dist} phiên phân phối trong 25 phiên", "detail": "Phiên giảm với khối lượng cao hơn phiên trước lặp lại nhiều lần."})
    # 5) Chỉ số tăng nhờ ít mã trụ
    if idx["ret20"].iloc[-1] > 0.02 and br["pct_above_ma20"] < 40:
        w.append({"type": "keo_tru", "severity": "high", "title": "Chỉ số tăng nhờ số ít cổ phiếu trụ", "detail": f"Chỉ {br['pct_above_ma20']:.0f}% cổ phiếu nằm trên MA20 dù VN-Index tăng {idx['ret20'].iloc[-1] * 100:.1f}% trong 20 phiên."})
    # 6) Phục hồi sau bán mạnh
    if idx["ret20"].iloc[-1] < -0.07 and idx["ret1"].tail(2).sum() > 0.015 and idx["volume"].iloc[-1] > idx["vol_ma20"].iloc[-1]:
        w.append({"type": "hoi_phuc_sau_ban_manh", "severity": "info", "title": "Dấu hiệu phục hồi sau giai đoạn bán mạnh", "detail": "Hai phiên tăng với khối lượng trên trung bình sau khi giảm hơn 7%."})
    return w
