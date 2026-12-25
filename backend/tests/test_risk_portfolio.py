"""Kiểm thử quản trị vốn và kế toán danh mục (giá vốn bình quân, phí, thuế, cổ tức, chia tách)."""
from datetime import date
from types import SimpleNamespace

import pytest

from app.analysis.risk import position_size, exposure_by_health, stress_test
from app.analysis.portfolio import build_positions


def test_position_size_formula():
    r = position_size(total_equity=1_000_000_000, risk_pct=0.01, entry=50_000, stop=46_000, fee_rate=0, sell_tax=0, slippage_pct=0, lot=100)
    # rủi ro 10 triệu / 4.000đ mỗi cp = 2.500 cp
    assert r["quantity"] == 2500
    assert r["capital"] == 2500 * 50_000
    assert sum(s["qty"] for s in r["stages"]) == r["quantity"]
    assert r["max_loss_if_stop"] <= 10_000_000 + 1


def test_position_size_includes_costs_and_lot_rounding():
    r = position_size(total_equity=100_000_000, risk_pct=0.02, entry=30_000, stop=28_000)
    assert r["quantity"] % 100 == 0
    assert r["risk_per_share"] > 2000  # có cộng phí/thuế/trượt giá
    assert r["capital_pct"] <= 25.0  # giới hạn tỷ trọng tối đa


def test_position_size_caps_by_cash_and_rejects_bad_stop():
    r = position_size(total_equity=1_000_000_000, risk_pct=0.01, entry=50_000, stop=46_000, cash_available=20_000_000)
    assert r["capital"] <= 20_000_000
    assert "Giới hạn bởi tiền mặt khả dụng" in r["constraints"]
    assert "error" in position_size(100e6, 0.01, entry=10_000, stop=11_000)


def test_exposure_monotonic_in_health():
    lo, mid, hi = exposure_by_health(20), exposure_by_health(55), exposure_by_health(90)
    assert lo["max_exposure_pct"] <= mid["max_exposure_pct"] <= hi["max_exposure_pct"]


def test_stress_test_scales_with_beta():
    holdings = [{"ticker": "AAA", "market_value": 100e6}, {"ticker": "BBB", "market_value": 100e6}]
    res = stress_test(holdings, {"AAA": 2.0, "BBB": 0.5}, cash=50e6, shocks=(-10,))
    r = res[0]
    assert r["shock_pct"] == -10
    # beta danh mục cổ phiếu = 1.25 → lỗ 10% * 1.25 * 200tr = 25tr
    assert abs(r["portfolio_pnl"] + 25e6) < 1e3
    assert abs(r["portfolio_pct"] - (-25e6 / 250e6 * 100)) < 0.01
    assert r["equity_after"] == 225e6


def _tx(i, ticker, side, qty, price, d, fee=0, tax=0):
    return SimpleNamespace(id=i, ticker=ticker, side=side, quantity=qty, price=price, trade_date=d, fee=fee, tax=tax)


def test_build_positions_average_cost_and_realized():
    txs = [
        _tx(1, "CASH", "deposit", 1, 100_000_000, date(2026, 1, 2)),
        _tx(2, "AAA", "buy", 1000, 20_000, date(2026, 1, 5)),
        _tx(3, "AAA", "buy", 1000, 30_000, date(2026, 1, 6)),
        _tx(4, "AAA", "sell", 500, 40_000, date(2026, 2, 1)),
    ]
    b = build_positions(txs, fee_rate=0.0, tax_rate=0.0)
    p = b["positions"]["AAA"]
    assert p["qty"] == 1500
    assert abs(p["cost"] / p["qty"] - 25_000) < 1e-6  # giá vốn bình quân không đổi sau khi bán
    assert abs(b["realized"] - 500 * (40_000 - 25_000)) < 1e-6
    assert abs(b["cash"] - (100e6 - 20e6 - 30e6 + 20e6)) < 1e-6


def test_fees_taxes_dividends_split():
    txs = [
        _tx(1, "CASH", "deposit", 1, 50_000_000, date(2026, 1, 2)),
        _tx(2, "BBB", "buy", 1000, 10_000, date(2026, 1, 5)),
        _tx(3, "BBB", "dividend_cash", 1000, 500, date(2026, 3, 1)),
        _tx(4, "BBB", "split", 1, 1.1, date(2026, 4, 1)),
        _tx(5, "BBB", "sell", 1100, 12_000, date(2026, 5, 1)),
    ]
    b = build_positions(txs, fee_rate=0.0015, tax_rate=0.001)
    assert "BBB" not in b["positions"]
    assert b["dividends"] == 500_000
    buy_fee = 1000 * 10_000 * 0.0015
    sell_fee = 1100 * 12_000 * 0.0015
    sell_tax = 1100 * 12_000 * 0.001
    assert abs(b["fees"] - (buy_fee + sell_fee + sell_tax)) < 1e-6
    expected_cash = 50e6 - (10e6 + buy_fee) + 500_000 + (1100 * 12_000 - sell_fee - sell_tax)
    assert abs(b["cash"] - expected_cash) < 1e-6
