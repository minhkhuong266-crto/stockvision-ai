"""Kiểm thử chỉ báo kỹ thuật với chuỗi giá tổng hợp."""
import numpy as np
import pandas as pd
import pytest

from app.analysis import indicators as I


@pytest.fixture
def df():
    rng = np.random.default_rng(7)
    n = 300
    close = 20000 * np.exp(np.cumsum(rng.normal(0.0005, 0.015, n)))
    high = close * (1 + rng.uniform(0, 0.02, n))
    low = close * (1 - rng.uniform(0, 0.02, n))
    openp = np.r_[close[0], close[:-1]]
    vol = rng.integers(500_000, 3_000_000, n).astype(float)
    dates = pd.bdate_range("2025-01-01", periods=n)
    return pd.DataFrame({"date": dates, "open": openp, "high": high, "low": low, "close": close, "volume": vol, "value": vol * close, "foreign_net": rng.normal(0, 1e9, n)})


def test_sma_matches_rolling_mean(df):
    s = I.sma(df["close"], 20)
    assert np.isclose(s.iloc[-1], df["close"].iloc[-20:].mean())
    assert s.isna().sum() == 19


def test_rsi_bounds(df):
    r = I.rsi(df["close"]).dropna()
    assert ((r >= 0) & (r <= 100)).all()


def test_rsi_extremes():
    up = pd.Series(np.arange(1, 60, dtype=float))
    assert I.rsi(up).iloc[-1] > 99
    down = pd.Series(np.arange(60, 1, -1, dtype=float))
    assert I.rsi(down).iloc[-1] < 1


def test_macd_components(df):
    line, sig, hist = I.macd(df["close"])
    assert np.allclose((line - sig).dropna(), hist.dropna())


def test_bollinger_order(df):
    up, mid, lo = I.bollinger(df["close"])
    d = pd.DataFrame({"m": mid, "u": up, "l": lo}).dropna()
    assert (d["u"] >= d["m"]).all() and (d["m"] >= d["l"]).all()


def test_atr_positive(df):
    a = I.atr(df).dropna()
    assert (a > 0).all()


def test_adx_range(df):
    adx = I.adx(df)[0].dropna()
    assert ((adx >= 0) & (adx <= 100)).all()


def test_mfi_cmf_bounds(df):
    m = I.mfi(df).dropna()
    assert ((m >= 0) & (m <= 100)).all()
    c = I.cmf(df).dropna()
    assert ((c >= -1) & (c <= 1)).all()


def test_enrich_columns(df):
    e = I.enrich(df)
    for col in ["ma20", "ma50", "ma200", "rsi", "macd", "macd_hist", "bb_up", "bb_lo", "bb_width", "atr", "adx", "obv", "mfi", "cmf", "vol_ratio", "ret20", "hi52", "lo52"]:
        assert col in e.columns, col
    assert len(e) == len(df)
    assert e["hi52"].iloc[-1] >= e["close"].iloc[-1] * 0.999


def test_support_resistance_structure(df):
    sr = I.support_resistance(I.enrich(df))
    assert "support" in sr and "resistance" in sr
    last = float(df["close"].iloc[-1])
    assert all(s["price"] <= last * 1.001 for s in sr["support"])
    assert all(r["price"] >= last * 0.999 for r in sr["resistance"])
    assert all(s["touches"] >= 1 for s in sr["support"] + sr["resistance"])
