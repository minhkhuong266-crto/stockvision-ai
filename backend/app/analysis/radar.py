"""Radar săn cổ phiếu trước khi bùng nổ, AI phát hiện bẫy giá, Smart Money Score."""
from __future__ import annotations

import numpy as np
import pandas as pd

from ..services.store import MarketStore
from .indicators import support_resistance


def _lin(x, lo, hi, pts):
    if x is None or (isinstance(x, float) and np.isnan(x)):
        return 0.0
    return float(np.clip((x - lo) / (hi - lo), 0, 1) * pts)


def readiness_label(score: float) -> str:
    if score >= 90:
        return "Ưu tiên theo dõi"
    if score >= 80:
        return "Gần đạt điều kiện"
    if score >= 60:
        return "Đang hình thành"
    if score >= 40:
        return "Theo dõi"
    return "Chưa đủ điều kiện"


def radar_score(df: pd.DataFrame, frow: pd.Series, sector_score: float, quality_points: float) -> dict:
    last = df.iloc[-1]
    comps = {}
    comps["thoi_gian_tich_luy"] = _lin(frow.get("consolidation_days"), 5, 40, 12)
    comps["do_chat_nen"] = _lin(-(frow.get("range20") or 30), -25, -6, 12)
    atr_now = df["atr_pct"].iloc[-1]
    atr_prev = df["atr_pct"].iloc[-40:-20].mean()
    comps["co_hep_bien_dong"] = _lin(-(atr_now / atr_prev if atr_prev else 1), -1.3, -0.6, 10)
    comps["cai_thien_dong_tien"] = _lin(frow.get("cmf"), -0.1, 0.2, 8) + _lin(frow.get("obv_slope"), -0.05, 0.15, 6)
    # cạn kiệt thanh khoản khi điều chỉnh: KL các phiên giảm / KL các phiên tăng (20 phiên)
    seg = df.tail(20)
    up_v = seg.loc[seg["ret1"] > 0, "volume"].mean()
    dn_v = seg.loc[seg["ret1"] <= 0, "volume"].mean()
    ratio = (dn_v / up_v) if up_v and not np.isnan(up_v) and not np.isnan(dn_v) else 1
    comps["can_kiet_khi_dieu_chinh"] = _lin(-ratio, -1.4, -0.6, 10)
    comps["suc_manh_tuong_doi"] = _lin(frow.get("rs20"), -5, 10, 7) + _lin(frow.get("rs60"), -10, 15, 5)
    comps["suc_manh_nganh"] = _lin(sector_score, 30, 85, 10)
    sr = support_resistance(df)
    res = sr["resistance"][0]["price"] if sr["resistance"] else None
    dist = (res / last["close"] - 1) * 100 if res else 0
    comps["khoang_cach_khang_cu"] = _lin(-(dist if res else 0), -12, -1, 8)
    comps["chat_luong_doanh_nghiep"] = _lin(quality_points, 3, 14, 10)
    score = sum(comps.values())
    names = {"thoi_gian_tich_luy": "Thời gian tích lũy", "do_chat_nen": "Độ chặt nền giá", "co_hep_bien_dong": "Mức co hẹp biến động",
             "cai_thien_dong_tien": "Cải thiện dòng tiền", "can_kiet_khi_dieu_chinh": "Cạn kiệt thanh khoản khi điều chỉnh",
             "suc_manh_tuong_doi": "Sức mạnh tương đối", "suc_manh_nganh": "Sức mạnh ngành", "khoang_cach_khang_cu": "Khoảng cách tới kháng cự",
             "chat_luong_doanh_nghiep": "Chất lượng doanh nghiệp"}
    return {"score": round(score, 1), "label": readiness_label(score), "resistance": res, "dist_to_resistance_pct": round(dist, 2) if res else None,
            "components": [{"key": k, "name": names[k], "points": round(v, 1)} for k, v in comps.items()]}


def detect_traps(store: MarketStore, ticker: str) -> list[dict]:
    df = store.df(ticker)
    if df is None or len(df) < 60:
        return []
    out = []
    last, prev = df.iloc[-1], df.iloc[-2]
    seg = df.tail(10)
    hi20_prev = df["hi20"].shift(1)
    # Bull trap: trong 5 phiên có phiên đóng cửa vượt đỉnh 20 rồi 1-3 phiên sau đóng cửa dưới đỉnh đó
    for k in range(2, 6):
        j = len(df) - 1 - k
        if j < 21:
            continue
        lvl = hi20_prev.iloc[j]
        if df["close"].iloc[j] > lvl and last["close"] < lvl:
            lowvol = df["vol_ratio"].iloc[j] < 1.2
            out.append({"type": "bull_trap" if not lowvol else "false_breakout_low_volume", "severity": "high",
                        "title": "Bẫy tăng giá (Bull Trap)" if not lowvol else "Phá vỡ giả với thanh khoản thấp",
                        "evidence": f"Phiên {df['date'].iloc[j]} vượt {lvl:,.0f} (KL {df['vol_ratio'].iloc[j]:.1f}x TB20) nhưng hiện đóng cửa {last['close']:,.0f} dưới mức đó."})
            break
    # Bear trap
    lo20_prev = df["lo20"].shift(1)
    for k in range(2, 6):
        j = len(df) - 1 - k
        if j < 21:
            continue
        lvl = lo20_prev.iloc[j]
        if df["close"].iloc[j] < lvl and last["close"] > lvl * 1.01:
            out.append({"type": "bear_trap", "severity": "info", "title": "Bẫy giảm giá (Bear Trap)",
                        "evidence": f"Phiên {df['date'].iloc[j]} thủng đáy {lvl:,.0f} rồi hồi phục trở lại trên mức đó."})
            break
    # Tăng giá khi dòng tiền suy yếu
    if last["ret5"] > 0.04 and last["cmf"] < prev["cmf"] and last["cmf"] < 0 and last["vol_ratio"] < 1:
        out.append({"type": "price_up_flow_down", "severity": "medium", "title": "Giá tăng nhưng dòng tiền suy yếu",
                    "evidence": f"Tăng {last['ret5'] * 100:.1f}% trong 5 phiên nhưng CMF {last['cmf']:.2f} âm và khối lượng dưới trung bình."})
    # Kéo giá cuối phiên (dùng dữ liệu trong phiên)
    try:
        intra = store_intraday(store, ticker)
        if intra is not None and len(intra) > 30:
            tail = intra.tail(15)
            move = tail["close"].iloc[-1] / tail["close"].iloc[0] - 1
            vol_share = tail["volume"].sum() / intra["volume"].sum()
            if move > 0.02 and vol_share > 0.25:
                out.append({"type": "late_session_push", "severity": "medium", "title": "Kéo giá cuối phiên",
                            "evidence": f"15 phút cuối tăng {move * 100:.1f}% với {vol_share * 100:.0f}% khối lượng cả phiên."})
    except Exception:
        pass
    # Biến động bất thường
    z = (last["ret1"] - df["ret1"].tail(60).mean()) / (df["ret1"].tail(60).std() or 1e-9)
    if abs(z) > 3 or last["vol_ratio"] > 3.5:
        out.append({"type": "abnormal_move", "severity": "medium", "title": "Biến động giá/khối lượng bất thường",
                    "evidence": f"Biến động {last['ret1'] * 100:.1f}% (z={z:.1f}), khối lượng {last['vol_ratio']:.1f}x trung bình 20 phiên."})
    # Tăng nóng thiếu nền tảng
    if last["rsi"] > 78 and last["close"] / last["ma20"] > 1.2:
        out.append({"type": "overheated", "severity": "high", "title": "Tăng nóng thiếu nền tảng hỗ trợ",
                    "evidence": f"RSI {last['rsi']:.0f}, giá cao hơn MA20 {(last['close'] / last['ma20'] - 1) * 100:.0f}%."})
    for o in out:
        o["note"] = "Chỉ dựa trên bằng chứng giá/khối lượng quan sát được; không kết luận hành vi thao túng."
    return out


_intraday_cache: dict[str, pd.DataFrame] = {}


def store_intraday(store: MarketStore, ticker: str) -> pd.DataFrame | None:
    from ..providers import get_provider
    key = f"{ticker}:{store.as_of}"
    if key not in _intraday_cache:
        _intraday_cache.clear() if len(_intraday_cache) > 200 else None
        _intraday_cache[key] = get_provider().get_intraday(ticker, store.as_of)
    return _intraday_cache[key]


def smart_money(df: pd.DataFrame) -> dict:
    last = df.iloc[-1]
    seg = df.tail(20)
    clv = ((seg["close"] - seg["low"]) - (seg["high"] - seg["close"])) / (seg["high"] - seg["low"]).replace(0, np.nan)
    clv_m = float(clv.mean())
    obv_slope = (df["obv"].iloc[-1] - df["obv"].iloc[-20]) / (abs(df["obv"].iloc[-20]) + 1e-9)
    vwap_pos = last["close"] / last["vwap20"] - 1
    fnet = df["foreign_net"].tail(10).sum() / (df["value"].tail(10).sum() or 1)
    comps = {
        "vi_tri_dong_cua": _lin(clv_m, -0.4, 0.4, 20), "obv": _lin(obv_slope, -0.15, 0.2, 20), "mfi": _lin(last["mfi"], 25, 75, 15),
        "cmf": _lin(last["cmf"], -0.2, 0.25, 15), "vwap": _lin(vwap_pos, -0.05, 0.05, 10), "khoi_ngoai": _lin(fnet, -0.08, 0.08, 10),
        "bien_do_nen": _lin(float((seg["close"] > seg["open"]).mean()), 0.3, 0.7, 10),
    }
    score = sum(comps.values())
    rng = df["range20"].iloc[-1]
    vol_up = df["volume"].tail(5).mean() / df["vol_ma20"].iloc[-1]
    if score >= 70 and vol_up > 1.2 and last["ret5"] > 0.02:
        state = "Dòng tiền tăng tốc"
    elif score >= 60 and rng < 0.12:
        state = "Có dấu hiệu tích lũy"
    elif score >= 55 and last["ret5"] < 0 and clv_m > 0.1:
        state = "Có dấu hiệu hấp thụ lực bán"
    elif score < 40 and last["ret20"] > 0.05:
        state = "Có dấu hiệu phân phối"
    elif score < 45:
        state = "Dòng tiền suy yếu"
    else:
        state = "Trung tính"
    names = {"vi_tri_dong_cua": "Vị trí đóng cửa trong nến", "obv": "OBV", "mfi": "MFI", "cmf": "CMF", "vwap": "Giá so với VWAP20",
             "khoi_ngoai": "Khối ngoại ròng 10 phiên", "bien_do_nen": "Tỷ lệ nến tăng"}
    return {"score": round(score, 1), "state": state, "components": [{"key": k, "name": names[k], "points": round(v, 1)} for k, v in comps.items()],
            "note": "Suy luận từ giá, khối lượng và khối ngoại (dữ liệu công bố); chưa có dữ liệu lệnh chi tiết."}
