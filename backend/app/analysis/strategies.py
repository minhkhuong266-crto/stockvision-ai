"""Các chiến lược giao dịch: mỗi chiến lược là bộ điều kiện độc lập, kiểm thử được, chạy trên mảng numpy tại chỉ số i.

Trả về dict: {strategy, kind('buy'|'sell'), entry_low, entry_high, stop, target1, target2, horizon, reasons[], strength(0-1)}
"""
from __future__ import annotations

import numpy as np
import pandas as pd


class Arr:
    """Gói DataFrame thành mảng numpy để truy cập nhanh trong vòng lặp."""

    def __init__(self, df: pd.DataFrame):
        self.n = len(df)
        self.date = df["date"].values
        for c in ("open", "high", "low", "close", "volume", "value", "ma10", "ma20", "ma50", "ma200", "rsi", "macd_hist", "adx", "atr",
                  "bb_up", "bb_lo", "bb_width", "cmf", "mfi", "obv", "vol_ma20", "vol_ratio", "hi20", "lo20", "hi52", "range20",
                  "ma20_slope", "ma50_slope", "ret5", "ret20", "ret60", "stoch_k", "ichi_a", "ichi_b", "ema20"):
            setattr(self, c, df[c].values.astype(float) if c in df else np.full(self.n, np.nan))


def _ok(*vals) -> bool:
    return all(v is not None and not np.isnan(v) for v in vals)


def _targets(entry: float, stop: float, r1: float = 2.0, r2: float = 3.5):
    risk = entry - stop
    return entry + risk * r1, entry + risk * r2


def breakout(a: Arr, i: int, fund: dict, ctx: dict) -> dict | None:
    """Vượt nền: đóng cửa vượt đỉnh 20 phiên sau nền ≥15 phiên, KL > 1.5x TB20."""
    if i < 60 or not _ok(a.hi20[i - 1], a.vol_ratio[i], a.ma50[i]):
        return None
    base_tight = np.nanmax(a.range20[i - 15:i]) < 0.14
    if a.close[i] > a.hi20[i - 1] and a.vol_ratio[i] >= 1.5 and a.close[i] > a.ma50[i] and base_tight and a.close[i] > a.open[i]:
        entry = a.close[i]
        stop = max(a.lo20[i] * 1.0, entry - 2.2 * a.atr[i])
        stop = min(stop, entry * 0.95)
        t1, t2 = _targets(entry, stop)
        return {"strategy": "breakout", "kind": "buy", "entry_low": round(a.hi20[i - 1], 0), "entry_high": round(entry * 1.015, 0), "stop": stop,
                "target1": t1, "target2": t2, "horizon": "5–20 phiên", "strength": min(1.0, (a.vol_ratio[i] - 1) / 1.5),
                "reasons": [f"Đóng cửa vượt đỉnh 20 phiên {a.hi20[i - 1]:,.0f} sau nền tích lũy chặt",
                            f"Khối lượng cao hơn {(a.vol_ratio[i] - 1) * 100:.0f}% so với trung bình 20 phiên",
                            "Giá nằm trên MA50"]}
    return None


def pullback(a: Arr, i: int, fund: dict, ctx: dict) -> dict | None:
    """Điều chỉnh trong xu hướng tăng: MA20>MA50, giá chạm MA20 (±2%), KL cạn khi điều chỉnh rồi nến tăng."""
    if i < 60 or not _ok(a.ma20[i], a.ma50[i], a.vol_ma20[i]):
        return None
    uptrend = a.ma20[i] > a.ma50[i] and a.ma50_slope[i] > 0
    near = abs(a.close[i] / a.ma20[i] - 1) < 0.02 or (a.low[i] <= a.ma20[i] <= a.close[i])
    dry = np.mean(a.volume[i - 3:i]) < a.vol_ma20[i] * 0.9
    bull = a.close[i] > a.open[i] and a.close[i] > a.close[i - 1]
    if uptrend and near and dry and bull and a.rsi[i] > 40:
        entry = a.close[i]
        stop = min(a.ma50[i], np.min(a.low[i - 5:i + 1])) * 0.99
        t1, t2 = _targets(entry, stop, 2.0, 3.0)
        return {"strategy": "pullback", "kind": "buy", "entry_low": round(a.ma20[i] * 0.99, 0), "entry_high": round(entry * 1.01, 0), "stop": stop,
                "target1": t1, "target2": t2, "horizon": "5–15 phiên", "strength": 0.6,
                "reasons": ["Xu hướng tăng (MA20 > MA50, MA50 dốc lên)", "Giá điều chỉnh về MA20 với khối lượng cạn kiệt", "Xuất hiện nến tăng xác nhận"]}
    return None


def retest(a: Arr, i: int, fund: dict, ctx: dict) -> dict | None:
    """Kiểm định lại vùng phá vỡ: có breakout trong 3–12 phiên trước, giá quay về kiểm định đỉnh cũ rồi bật lên."""
    if i < 60:
        return None
    for k in range(3, 13):
        j = i - k
        if j < 21 or not _ok(a.hi20[j - 1]):
            continue
        if a.close[j] > a.hi20[j - 1] and a.vol_ratio[j] >= 1.4:
            level = a.hi20[j - 1]
            if a.low[i] <= level * 1.02 and a.close[i] > level and a.close[i] > a.open[i] and np.min(a.low[j + 1:i + 1]) >= level * 0.97:
                entry = a.close[i]
                stop = level * 0.965
                t1, t2 = _targets(entry, stop)
                return {"strategy": "retest", "kind": "buy", "entry_low": round(level, 0), "entry_high": round(entry * 1.01, 0), "stop": stop,
                        "target1": t1, "target2": t2, "horizon": "5–20 phiên", "strength": 0.65,
                        "reasons": [f"Đã vượt nền {level:,.0f} cách đây {k} phiên", "Quay lại kiểm định vùng phá vỡ và giữ được", "Nến tăng xác nhận hỗ trợ mới"]}
    return None


def trend_following(a: Arr, i: int, fund: dict, ctx: dict) -> dict | None:
    """Theo xu hướng: MA20>MA50>MA200, ADX>25, giá vượt đỉnh 10 phiên."""
    if i < 210 or not _ok(a.ma200[i], a.adx[i]):
        return None
    aligned = a.ma20[i] > a.ma50[i] > a.ma200[i] and a.close[i] > a.ma20[i]
    hi10 = np.max(a.high[i - 10:i])
    if aligned and a.adx[i] > 25 and a.close[i] >= hi10 and a.close[i - 1] < hi10:
        entry = a.close[i]
        stop = a.ma50[i] if a.ma50[i] < entry * 0.97 else entry - 2.5 * a.atr[i]
        t1, t2 = _targets(entry, stop, 1.8, 3.0)
        return {"strategy": "trend_following", "kind": "buy", "entry_low": round(entry * 0.99, 0), "entry_high": round(entry * 1.01, 0), "stop": stop,
                "target1": t1, "target2": t2, "horizon": "10–40 phiên", "strength": min(1.0, (a.adx[i] - 20) / 30),
                "reasons": ["MA20 > MA50 > MA200 (xu hướng tăng dài hạn)", f"ADX {a.adx[i]:.0f} cho thấy xu hướng mạnh", "Giá vượt đỉnh 10 phiên"]}
    return None


def momentum(a: Arr, i: int, fund: dict, ctx: dict) -> dict | None:
    """Động lượng: RS 20 phiên cao, RSI 55–75, MACD dương mở rộng, KL tăng."""
    if i < 60 or not _ok(a.rsi[i], a.macd_hist[i]):
        return None
    rs = a.ret20[i] - ctx.get("idx_ret20", 0)
    if rs > 0.05 and 55 <= a.rsi[i] <= 75 and a.macd_hist[i] > a.macd_hist[i - 1] > 0 and a.vol_ratio[i] > 1.1 and a.close[i] > a.ma20[i]:
        entry = a.close[i]
        stop = entry - 2.0 * a.atr[i]
        t1, t2 = _targets(entry, stop, 1.5, 2.5)
        return {"strategy": "momentum", "kind": "buy", "entry_low": round(entry * 0.99, 0), "entry_high": round(entry * 1.015, 0), "stop": stop,
                "target1": t1, "target2": t2, "horizon": "3–15 phiên", "strength": min(1.0, rs / 0.15),
                "reasons": [f"Mạnh hơn VN-Index {rs * 100:.1f} điểm % trong 20 phiên", f"RSI {a.rsi[i]:.0f} trong vùng động lượng", "MACD histogram dương và mở rộng"]}
    return None


def mean_reversion(a: Arr, i: int, fund: dict, ctx: dict) -> dict | None:
    """Hồi quy về trung bình: RSI<30 hoặc chạm dải BB dưới trong xu hướng dài hạn không xấu, nến đảo chiều."""
    if i < 60 or not _ok(a.rsi[i], a.bb_lo[i]):
        return None
    oversold = a.rsi[i - 1] < 30 or a.low[i - 1] <= a.bb_lo[i - 1]
    reversal = a.close[i] > a.open[i] and a.close[i] > a.high[i - 1] * 0.995
    longterm_ok = np.isnan(a.ma200[i]) or a.close[i] > a.ma200[i] * 0.85
    if oversold and reversal and longterm_ok:
        entry = a.close[i]
        stop = np.min(a.low[i - 3:i + 1]) * 0.98
        t1 = a.ma20[i] if a.ma20[i] > entry * 1.03 else entry * 1.05
        t2 = entry + (t1 - entry) * 1.8
        return {"strategy": "mean_reversion", "kind": "buy", "entry_low": round(entry * 0.985, 0), "entry_high": round(entry * 1.005, 0), "stop": stop,
                "target1": t1, "target2": t2, "horizon": "3–10 phiên", "strength": 0.5,
                "reasons": [f"RSI {a.rsi[i - 1]:.0f} / chạm dải Bollinger dưới", "Nến đảo chiều vượt đỉnh phiên trước", "Mục tiêu hồi về MA20"]}
    return None


def canslim(a: Arr, i: int, fund: dict, ctx: dict) -> dict | None:
    """CANSLIM giản lược: tăng trưởng LN quý >20%, ROE>15%, giá trong 15% đỉnh 52 tuần, breakout KL lớn, thị trường thuận lợi."""
    if i < 60 or not fund or not _ok(a.hi52[i]):
        return None
    growth = (fund.get("yoy_profit_growth") or 0) > 0.20
    roe = (fund.get("roe") or 0) > 0.15
    near_high = a.close[i] >= a.hi52[i] * 0.85
    bo = a.close[i] > a.hi20[i - 1] and a.vol_ratio[i] > 1.4
    if growth and roe and near_high and bo and ctx.get("market_ok", True):
        entry = a.close[i]
        stop = entry * 0.925
        return {"strategy": "canslim", "kind": "buy", "entry_low": round(a.hi20[i - 1], 0), "entry_high": round(entry * 1.05, 0), "stop": stop,
                "target1": entry * 1.20, "target2": entry * 1.30, "horizon": "20–60 phiên", "strength": 0.7,
                "reasons": [f"LN quý tăng {fund.get('yoy_profit_growth', 0) * 100:.0f}% (C), ROE {fund.get('roe', 0) * 100:.0f}%", "Giá gần đỉnh 52 tuần (N)", "Vượt điểm mua với khối lượng lớn (S, L)", "Thị trường thuận lợi (M)"]}
    return None


def vcp(a: Arr, i: int, fund: dict, ctx: dict) -> dict | None:
    """VCP (Volatility Contraction Pattern): 3 đợt co hẹp biên độ liên tiếp, KL cạn, breakout."""
    if i < 90 or not _ok(a.range20[i]):
        return None
    r1, r2, r3 = np.nanmax(a.range20[i - 60:i - 40]), np.nanmax(a.range20[i - 40:i - 20]), np.nanmax(a.range20[i - 20:i])
    contracting = r1 > r2 > r3 and r3 < 0.10
    dry = np.mean(a.volume[i - 10:i]) < a.vol_ma20[i - 1] * 0.8
    bo = a.close[i] > np.max(a.high[i - 20:i]) and a.vol_ratio[i] > 1.3
    if contracting and dry and bo and a.close[i] > a.ma50[i]:
        entry = a.close[i]
        stop = max(a.lo20[i], entry * 0.93)
        t1, t2 = _targets(entry, stop, 2.0, 3.0)
        return {"strategy": "vcp", "kind": "buy", "entry_low": round(np.max(a.high[i - 20:i]), 0), "entry_high": round(entry * 1.02, 0), "stop": stop,
                "target1": t1, "target2": t2, "horizon": "10–40 phiên", "strength": 0.75,
                "reasons": [f"Biên độ co hẹp dần: {r1 * 100:.0f}% → {r2 * 100:.0f}% → {r3 * 100:.0f}%", "Khối lượng cạn kiệt trước khi bứt phá", "Bứt phá khỏi điểm pivot với khối lượng tăng"]}
    return None


def sepa(a: Arr, i: int, fund: dict, ctx: dict) -> dict | None:
    """SEPA (Minervini Trend Template): giá > MA50 > MA200(dốc lên), cách đáy 52w ≥30%, trong 25% đỉnh, RS cao."""
    if i < 210 or not _ok(a.ma200[i], a.hi52[i]):
        return None
    lo52 = np.min(a.low[i - 250:i + 1]) if i >= 250 else np.min(a.low[:i + 1])
    tmpl = a.close[i] > a.ma50[i] > a.ma200[i] and a.ma200[i] > a.ma200[i - 20] and a.close[i] >= lo52 * 1.3 and a.close[i] >= a.hi52[i] * 0.75
    rs = a.ret60[i] - ctx.get("idx_ret60", 0)
    trigger = a.close[i] > a.hi20[i - 1] and a.vol_ratio[i] > 1.2
    if tmpl and rs > 0.05 and trigger:
        entry = a.close[i]
        stop = entry * 0.93
        return {"strategy": "sepa", "kind": "buy", "entry_low": round(a.hi20[i - 1], 0), "entry_high": round(entry * 1.03, 0), "stop": stop,
                "target1": entry * 1.15, "target2": entry * 1.25, "horizon": "20–60 phiên", "strength": 0.7,
                "reasons": ["Đạt mẫu xu hướng SEPA (giá > MA50 > MA200 dốc lên)", f"RS 60 phiên +{rs * 100:.0f} điểm %", "Vượt pivot 20 phiên"]}
    return None


def wyckoff(a: Arr, i: int, fund: dict, ctx: dict) -> dict | None:
    """Wyckoff tích lũy: nền dài ≥40 phiên, 'spring' xuyên thủng đáy nền rồi hồi phục trong 3 phiên với KL tăng, sau đó vượt MA20."""
    if i < 80 or not _ok(a.lo20[i]):
        return None
    base_lo = np.min(a.low[i - 45:i - 5])
    base_hi = np.max(a.high[i - 45:i - 5])
    if (base_hi / base_lo - 1) > 0.25:
        return None
    spring = np.min(a.low[i - 5:i]) < base_lo * 0.985 and a.close[i] > base_lo * 1.01
    confirm = a.close[i] > a.ma20[i] and a.vol_ratio[i] > 1.2 and a.close[i] > a.open[i]
    if spring and confirm:
        entry = a.close[i]
        stop = np.min(a.low[i - 5:i + 1]) * 0.985
        t1 = base_hi
        t2 = base_hi + (base_hi - base_lo)
        if t1 < entry * 1.04:
            return None
        return {"strategy": "wyckoff", "kind": "buy", "entry_low": round(entry * 0.985, 0), "entry_high": round(entry * 1.01, 0), "stop": stop,
                "target1": t1, "target2": t2, "horizon": "10–40 phiên", "strength": 0.6,
                "reasons": [f"Nền tích lũy {base_lo:,.0f}–{base_hi:,.0f} kéo dài hơn 40 phiên", "Spring: xuyên thủng đáy nền rồi hồi phục nhanh", "Vượt MA20 với khối lượng tăng (dấu hiệu sức mạnh)"]}
    return None


def growth_invest(a: Arr, i: int, fund: dict, ctx: dict) -> dict | None:
    """Đầu tư tăng trưởng: LN TTM tăng >25%, doanh thu tăng >15%, ROE>18%, giá > MA50, kích hoạt khi vượt MA20 sau điều chỉnh."""
    if i < 60 or not fund:
        return None
    ok = (fund.get("yoy_profit_growth") or 0) > 0.25 and (fund.get("yoy_revenue_growth") or 0) > 0.12 and (fund.get("roe") or 0) > 0.18
    trig = a.close[i] > a.ma20[i] >= a.close[i - 1] and a.close[i] > a.ma50[i]
    if ok and trig:
        entry = a.close[i]
        stop = entry * 0.90
        return {"strategy": "growth", "kind": "buy", "entry_low": round(entry * 0.98, 0), "entry_high": round(entry * 1.03, 0), "stop": stop,
                "target1": entry * 1.18, "target2": entry * 1.35, "horizon": "40–120 phiên", "strength": 0.55,
                "reasons": [f"LN tăng {fund.get('yoy_profit_growth', 0) * 100:.0f}%, doanh thu tăng {fund.get('yoy_revenue_growth', 0) * 100:.0f}%", f"ROE {fund.get('roe', 0) * 100:.0f}%", "Giá lấy lại MA20 trong xu hướng trung hạn tăng"]}
    return None


def value_invest(a: Arr, i: int, fund: dict, ctx: dict) -> dict | None:
    """Đầu tư giá trị: P/E thấp hơn trung vị ngành ≥20%, P/B<1.5, ROE>12%, dòng tiền KD dương, giá tạo đáy (RSI>45 từ dưới 35 trong 15 phiên)."""
    if i < 60 or not fund:
        return None
    pe = ctx.get("pe")
    pe_sec = ctx.get("pe_sector_median")
    cheap = pe and pe_sec and pe < pe_sec * 0.8 and (ctx.get("pb") or 9) < 1.5
    # Nguồn không có số liệu dòng tiền (None): không kiểm được điều kiện này -> bỏ qua nó và nói rõ trong lý do, không ghi "dương".
    ocf = fund.get("operating_cash_flow")
    qual = (fund.get("roe") or 0) > 0.12 and (ocf is None or ocf > 0)
    bottoming = np.nanmin(a.rsi[i - 15:i]) < 35 and a.rsi[i] > 45 and a.close[i] > a.ma20[i]
    if cheap and qual and bottoming:
        entry = a.close[i]
        stop = np.min(a.low[i - 15:i + 1]) * 0.97
        ocf_text = "chưa kiểm được dòng tiền KD (nguồn không có số liệu)" if ocf is None else "dòng tiền KD dương"
        return {"strategy": "value", "kind": "buy", "entry_low": round(entry * 0.97, 0), "entry_high": round(entry * 1.02, 0), "stop": stop,
                "target1": entry * 1.15, "target2": entry * 1.30, "horizon": "60–250 phiên", "strength": 0.5 if ocf is not None else 0.4,
                "reasons": [f"P/E {pe:.1f} thấp hơn trung vị ngành {pe_sec:.1f}", f"P/B {ctx.get('pb')}, ROE {fund.get('roe', 0) * 100:.0f}%, {ocf_text}", "Giá có dấu hiệu tạo đáy và vượt MA20"]}
    return None


def dividend_invest(a: Arr, i: int, fund: dict, ctx: dict) -> dict | None:
    """Đầu tư cổ tức: tỷ suất cổ tức >5%, lợi nhuận ổn định (tăng trưởng > -5%), biến động thấp, giá quanh MA50 (±3%)."""
    if i < 60 or not fund:
        return None
    dy = (fund.get("dividend_per_share") or 0) * 4 / a.close[i]
    stable = (fund.get("yoy_profit_growth") or 0) > -0.05
    lowvol = a.atr[i] / a.close[i] < 0.02
    near = abs(a.close[i] / a.ma50[i] - 1) < 0.03
    if dy > 0.05 and stable and lowvol and near:
        entry = a.close[i]
        return {"strategy": "dividend", "kind": "buy", "entry_low": round(a.ma50[i] * 0.97, 0), "entry_high": round(entry * 1.02, 0), "stop": entry * 0.88,
                "target1": entry * 1.10, "target2": entry * 1.20, "horizon": "120–250 phiên", "strength": 0.45,
                "reasons": [f"Tỷ suất cổ tức {dy * 100:.1f}%/năm", "Lợi nhuận ổn định, biến động thấp", "Giá quanh MA50, vùng tích lũy dài hạn"]}
    return None


def sector_wave(a: Arr, i: int, fund: dict, ctx: dict) -> dict | None:
    """Giao dịch theo sóng ngành: ngành đang Khởi động/Vượt nền/Tăng tốc (điểm ≥65) và cổ phiếu vừa vượt MA20 với KL tăng."""
    if i < 60 or ctx.get("sector_score", 0) < 65:
        return None
    trig = a.close[i] > a.ma20[i] and a.close[i - 1] <= a.ma20[i - 1] and a.vol_ratio[i] > 1.2 and a.close[i] > a.ma50[i] * 0.97
    if trig:
        entry = a.close[i]
        stop = min(a.lo20[i], entry * 0.95)
        t1, t2 = _targets(entry, stop, 1.8, 3.0)
        return {"strategy": "sector_wave", "kind": "buy", "entry_low": round(a.ma20[i], 0), "entry_high": round(entry * 1.02, 0), "stop": stop,
                "target1": t1, "target2": t2, "horizon": "5–20 phiên", "strength": 0.6,
                "reasons": [f"Ngành {ctx.get('sector')} đang {ctx.get('sector_phase', 'mạnh')} (điểm {ctx.get('sector_score'):.0f})", "Cổ phiếu vượt MA20 với khối lượng tăng", "Dòng tiền ngành hỗ trợ"]}
    return None


STRATEGIES = {
    "breakout": ("Breakout – Vượt nền", breakout), "pullback": ("Pullback – Điều chỉnh trong xu hướng tăng", pullback),
    "retest": ("Retest – Kiểm định lại vùng phá vỡ", retest), "trend_following": ("Trend Following – Theo xu hướng", trend_following),
    "momentum": ("Momentum – Động lượng", momentum), "mean_reversion": ("Mean Reversion – Hồi quy về trung bình", mean_reversion),
    "canslim": ("CANSLIM", canslim), "sepa": ("SEPA", sepa), "vcp": ("VCP", vcp), "wyckoff": ("Wyckoff", wyckoff),
    "growth": ("Đầu tư tăng trưởng", growth_invest), "value": ("Đầu tư giá trị", value_invest),
    "dividend": ("Đầu tư cổ tức", dividend_invest), "sector_wave": ("Giao dịch theo sóng ngành", sector_wave),
}


def evaluate_all(a: Arr, i: int, fund: dict, ctx: dict, names: list[str] | None = None) -> list[dict]:
    out = []
    for key, (label, fn) in STRATEGIES.items():
        if names and key not in names:
            continue
        try:
            r = fn(a, i, fund, ctx)
        except Exception:
            r = None
        if r:
            r["strategy_name"] = label
            out.append(r)
    return out


def exit_checks(a: Arr, i: int, entry: float, stop: float, target1: float, target2: float, trailing_atr: float | None = None) -> dict | None:
    """Kiểm tra thoát lệnh tại phiên i (dùng cho theo dõi tín hiệu và backtest)."""
    if a.low[i] <= stop:
        return {"type": "stop", "price": min(a.open[i], stop) if a.open[i] < stop else stop}
    if a.high[i] >= target2:
        return {"type": "target2", "price": target2}
    if a.high[i] >= target1:
        return {"type": "target1", "price": target1}
    return None
