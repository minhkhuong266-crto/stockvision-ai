"""Chỉ báo kỹ thuật thuần pandas/numpy (không phụ thuộc TA-Lib)."""
from __future__ import annotations

import numpy as np
import pandas as pd


def sma(s: pd.Series, n: int) -> pd.Series:
    return s.rolling(n, min_periods=n).mean()


def ema(s: pd.Series, n: int) -> pd.Series:
    return s.ewm(span=n, adjust=False, min_periods=n).mean()


def wma(s: pd.Series, n: int) -> pd.Series:
    w = np.arange(1, n + 1)
    return s.rolling(n).apply(lambda x: np.dot(x, w) / w.sum(), raw=True)


def rsi(close: pd.Series, n: int = 14) -> pd.Series:
    d = close.diff()
    up = d.clip(lower=0)
    dn = -d.clip(upper=0)
    au = up.ewm(alpha=1 / n, adjust=False, min_periods=n).mean()
    ad = dn.ewm(alpha=1 / n, adjust=False, min_periods=n).mean()
    rs = au / ad.replace(0, np.nan)
    out = 100 - 100 / (1 + rs)
    # Không có phiên giảm nào trong cửa sổ -> RSI = 100 (không phải NaN); không biến động -> 50
    out = out.where(ad != 0, np.where(au > 0, 100.0, 50.0))
    out[au.isna() | ad.isna()] = np.nan
    return out


def macd(close: pd.Series, fast: int = 12, slow: int = 26, signal: int = 9):
    m = ema(close, fast) - ema(close, slow)
    sig = m.ewm(span=signal, adjust=False).mean()
    return m, sig, m - sig


def bollinger(close: pd.Series, n: int = 20, k: float = 2.0):
    mid = sma(close, n)
    sd = close.rolling(n).std()
    return mid + k * sd, mid, mid - k * sd


def true_range(df: pd.DataFrame) -> pd.Series:
    pc = df["close"].shift(1)
    return pd.concat([df["high"] - df["low"], (df["high"] - pc).abs(), (df["low"] - pc).abs()], axis=1).max(axis=1)


def atr(df: pd.DataFrame, n: int = 14) -> pd.Series:
    return true_range(df).ewm(alpha=1 / n, adjust=False, min_periods=n).mean()


def adx(df: pd.DataFrame, n: int = 14):
    up = df["high"].diff()
    dn = -df["low"].diff()
    plus_dm = np.where((up > dn) & (up > 0), up, 0.0)
    minus_dm = np.where((dn > up) & (dn > 0), dn, 0.0)
    tr = true_range(df).ewm(alpha=1 / n, adjust=False, min_periods=n).mean()
    plus_di = 100 * pd.Series(plus_dm, index=df.index).ewm(alpha=1 / n, adjust=False, min_periods=n).mean() / tr
    minus_di = 100 * pd.Series(minus_dm, index=df.index).ewm(alpha=1 / n, adjust=False, min_periods=n).mean() / tr
    dx = 100 * (plus_di - minus_di).abs() / (plus_di + minus_di).replace(0, np.nan)
    return dx.ewm(alpha=1 / n, adjust=False, min_periods=n).mean(), plus_di, minus_di


def stochastic(df: pd.DataFrame, k: int = 14, d: int = 3):
    ll = df["low"].rolling(k).min()
    hh = df["high"].rolling(k).max()
    kk = 100 * (df["close"] - ll) / (hh - ll).replace(0, np.nan)
    return kk, kk.rolling(d).mean()


def obv(df: pd.DataFrame) -> pd.Series:
    sign = np.sign(df["close"].diff().fillna(0))
    return (sign * df["volume"]).cumsum()


def mfi(df: pd.DataFrame, n: int = 14) -> pd.Series:
    tp = (df["high"] + df["low"] + df["close"]) / 3
    mf = tp * df["volume"]
    pos = mf.where(tp > tp.shift(1), 0.0)
    neg = mf.where(tp < tp.shift(1), 0.0)
    ratio = pos.rolling(n).sum() / neg.rolling(n).sum().replace(0, np.nan)
    return 100 - 100 / (1 + ratio)


def cmf(df: pd.DataFrame, n: int = 20) -> pd.Series:
    rng = (df["high"] - df["low"]).replace(0, np.nan)
    mfm = ((df["close"] - df["low"]) - (df["high"] - df["close"])) / rng
    mfv = mfm.fillna(0) * df["volume"]
    return mfv.rolling(n).sum() / df["volume"].rolling(n).sum()


def vwap(df: pd.DataFrame, n: int = 20) -> pd.Series:
    tp = (df["high"] + df["low"] + df["close"]) / 3
    return (tp * df["volume"]).rolling(n).sum() / df["volume"].rolling(n).sum()


def supertrend(df: pd.DataFrame, n: int = 10, mult: float = 3.0):
    a = atr(df, n)
    hl2 = (df["high"] + df["low"]) / 2
    upper = hl2 + mult * a
    lower = hl2 - mult * a
    st = pd.Series(np.nan, index=df.index)
    direction = pd.Series(1, index=df.index)
    fu, fl = upper.copy(), lower.copy()
    close = df["close"]
    for i in range(1, len(df)):
        # Các phiên đầu ATR chưa có (NaN): lấy giá trị thô, tránh NaN lan truyền suốt chuỗi
        if np.isnan(fu.iloc[i - 1]) or np.isnan(fl.iloc[i - 1]):
            fu.iloc[i], fl.iloc[i] = upper.iloc[i], lower.iloc[i]
            st.iloc[i] = fl.iloc[i]
            continue
        fu.iloc[i] = upper.iloc[i] if (upper.iloc[i] < fu.iloc[i - 1] or close.iloc[i - 1] > fu.iloc[i - 1]) else fu.iloc[i - 1]
        fl.iloc[i] = lower.iloc[i] if (lower.iloc[i] > fl.iloc[i - 1] or close.iloc[i - 1] < fl.iloc[i - 1]) else fl.iloc[i - 1]
        if direction.iloc[i - 1] == 1:
            direction.iloc[i] = -1 if close.iloc[i] < fl.iloc[i] else 1
        else:
            direction.iloc[i] = 1 if close.iloc[i] > fu.iloc[i] else -1
        st.iloc[i] = fl.iloc[i] if direction.iloc[i] == 1 else fu.iloc[i]
    return st, direction


def ichimoku(df: pd.DataFrame):
    conv = (df["high"].rolling(9).max() + df["low"].rolling(9).min()) / 2
    base = (df["high"].rolling(26).max() + df["low"].rolling(26).min()) / 2
    span_a = ((conv + base) / 2).shift(26)
    span_b = ((df["high"].rolling(52).max() + df["low"].rolling(52).min()) / 2).shift(26)
    lagging = df["close"].shift(-26)
    return conv, base, span_a, span_b, lagging


def fibonacci_levels(df: pd.DataFrame, lookback: int = 120) -> dict:
    seg = df.tail(lookback)
    hi, lo = float(seg["high"].max()), float(seg["low"].min())
    diff = hi - lo
    return {"high": hi, "low": lo, **{f"{int(r * 1000) / 10}%": hi - diff * r for r in (0.236, 0.382, 0.5, 0.618, 0.786)}}


def volume_profile(df: pd.DataFrame, bins: int = 24, lookback: int = 120) -> list[dict]:
    seg = df.tail(lookback)
    lo, hi = float(seg["low"].min()), float(seg["high"].max())
    edges = np.linspace(lo, hi, bins + 1)
    vols = np.zeros(bins)
    for _, r in seg.iterrows():
        idx = np.searchsorted(edges, r["close"], side="right") - 1
        idx = min(max(idx, 0), bins - 1)
        vols[idx] += r["volume"]
    poc = int(vols.argmax())
    return [{"price_from": float(edges[i]), "price_to": float(edges[i + 1]), "volume": float(vols[i]), "is_poc": i == poc} for i in range(bins)]


def support_resistance(df: pd.DataFrame, lookback: int = 120, window: int = 5, tol: float = 0.015) -> dict:
    """Tìm đỉnh/đáy cục bộ, gom cụm thành vùng hỗ trợ/kháng cự."""
    seg = df.tail(lookback).reset_index(drop=True)
    piv_h, piv_l = [], []
    for i in range(window, len(seg) - window):
        if seg["high"].iloc[i] == seg["high"].iloc[i - window:i + window + 1].max():
            piv_h.append(float(seg["high"].iloc[i]))
        if seg["low"].iloc[i] == seg["low"].iloc[i - window:i + window + 1].min():
            piv_l.append(float(seg["low"].iloc[i]))

    def cluster(levels):
        levels = sorted(levels)
        out = []
        for lv in levels:
            if out and abs(lv - out[-1][-1]) / lv < tol:
                out[-1].append(lv)
            else:
                out.append([lv])
        return [{"price": float(np.mean(c)), "touches": len(c)} for c in out]

    last = float(seg["close"].iloc[-1])
    res = [c for c in cluster(piv_h) if c["price"] > last]
    sup = [c for c in cluster(piv_l) if c["price"] < last]
    res.sort(key=lambda c: c["price"])
    sup.sort(key=lambda c: -c["price"])
    return {"support": sup[:4], "resistance": res[:4]}


def candlestick_patterns(df: pd.DataFrame) -> list[dict]:
    """Nhận diện vài mẫu nến đảo chiều phổ biến ở 3 phiên cuối."""
    out = []
    if len(df) < 3:
        return out
    o, h, l, c = (df[k].values for k in ("open", "high", "low", "close"))
    i = len(df) - 1
    body = abs(c[i] - o[i])
    rng = h[i] - l[i] or 1e-9
    lower = min(o[i], c[i]) - l[i]
    upper = h[i] - max(o[i], c[i])
    d = str(df["date"].iloc[i])
    if body / rng < 0.1:
        out.append({"pattern": "Doji", "date": d, "bias": "trung tính"})
    if lower > 2 * body and upper < body:
        out.append({"pattern": "Hammer / Pin bar", "date": d, "bias": "đảo chiều tăng" if c[i - 1] < o[i - 1] else "trung tính"})
    if upper > 2 * body and lower < body:
        out.append({"pattern": "Shooting star", "date": d, "bias": "đảo chiều giảm" if c[i - 1] > o[i - 1] else "trung tính"})
    if c[i] > o[i] and c[i - 1] < o[i - 1] and c[i] > o[i - 1] and o[i] < c[i - 1]:
        out.append({"pattern": "Bullish engulfing", "date": d, "bias": "đảo chiều tăng"})
    if c[i] < o[i] and c[i - 1] > o[i - 1] and c[i] < o[i - 1] and o[i] > c[i - 1]:
        out.append({"pattern": "Bearish engulfing", "date": d, "bias": "đảo chiều giảm"})
    if c[i - 2] < o[i - 2] and abs(c[i - 1] - o[i - 1]) / (h[i - 1] - l[i - 1] + 1e-9) < 0.3 and c[i] > o[i] and c[i] > (o[i - 2] + c[i - 2]) / 2:
        out.append({"pattern": "Morning star", "date": d, "bias": "đảo chiều tăng"})
    return out


def enrich(df: pd.DataFrame) -> pd.DataFrame:
    """Thêm toàn bộ cột chỉ báo dùng chung cho các mô-đun phân tích."""
    df = df.copy().reset_index(drop=True)
    c = df["close"]
    for n in (10, 20, 50, 100, 200):
        df[f"ma{n}"] = sma(c, n)
    df["ema20"] = ema(c, 20)
    df["ema50"] = ema(c, 50)
    df["rsi"] = rsi(c)
    df["macd"], df["macd_signal"], df["macd_hist"] = macd(c)
    df["bb_up"], df["bb_mid"], df["bb_lo"] = bollinger(c)
    df["bb_width"] = (df["bb_up"] - df["bb_lo"]) / df["bb_mid"]
    df["atr"] = atr(df)
    df["atr_pct"] = df["atr"] / c
    df["adx"], df["plus_di"], df["minus_di"] = adx(df)
    df["stoch_k"], df["stoch_d"] = stochastic(df)
    df["obv"] = obv(df)
    df["mfi"] = mfi(df)
    df["cmf"] = cmf(df)
    df["vwap20"] = vwap(df)
    df["vol_ma20"] = df["volume"].rolling(20).mean()
    df["vol_ratio"] = df["volume"] / df["vol_ma20"]
    df["val_ma20"] = df["value"].rolling(20).mean()
    df["ret1"] = c.pct_change()
    df["ret5"] = c.pct_change(5)
    df["ret20"] = c.pct_change(20)
    df["ret60"] = c.pct_change(60)
    df["ret120"] = c.pct_change(120)
    df["hi52"] = df["high"].rolling(250, min_periods=60).max()
    df["lo52"] = df["low"].rolling(250, min_periods=60).min()
    df["hi20"] = df["high"].rolling(20).max()
    df["lo20"] = df["low"].rolling(20).min()
    df["range20"] = (df["hi20"] - df["lo20"]) / c
    df["dd_from_high"] = c / df["hi52"] - 1
    df["ma20_slope"] = df["ma20"].pct_change(5)
    df["ma50_slope"] = df["ma50"].pct_change(10)
    df["ichi_conv"], df["ichi_base"], df["ichi_a"], df["ichi_b"], _ = ichimoku(df)
    return df
