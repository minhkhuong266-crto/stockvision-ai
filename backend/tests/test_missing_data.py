"""Nguồn thật có thể thiếu chỉ tiêu (dòng tiền, cổ tức...). Thiếu thì phải để trống, không được biến thành "0" hay "âm"."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pandas as pd

from app.analysis.features import _sign, price_limits
from app.analysis.rating import MAX_POINTS, rate
from app.analysis.screener import PRESETS
from app.analysis.valuation import value_company
from app.services.data_sync import last_closed_session

VN = timezone(timedelta(hours=7))
BASE = {"roe": 20.0, "net_margin": 15.0, "debt_to_equity": 0.5, "profit_growth": 10.0, "revenue_growth": 8.0}
ASSUME = {"growth_5y": 0.1, "terminal_growth": 0.03, "discount_rate": 0.13, "target_pe": 10.0, "target_pb": 1.5,
          "payout_ratio": 0.4, "cost_of_equity": 0.14, "ev_ebitda_multiple": 8.0, "fcf_margin_adj": 1.0}


def test_sign_keeps_unknown_apart_from_negative():
    assert _sign(None) is None and _sign(float("nan")) is None
    assert _sign(5.0) is True and _sign(-1.0) is False and _sign(0) is False


def test_rating_does_not_call_missing_cash_flow_negative():
    unknown = rate(pd.Series({**BASE, "ocf_positive": None}), 50)
    positive = rate(pd.Series({**BASE, "ocf_positive": True}), 50)
    negative = rate(pd.Series({**BASE, "ocf_positive": False}), 50)

    def quality(r):
        return next(c for c in r["components"] if c["key"] == "quality")

    assert "chưa có số liệu dòng tiền" in quality(unknown)["why"] and "âm" not in quality(unknown)["why"]
    assert "dòng tiền KD dương" in quality(positive)["why"] and "dòng tiền KD âm" in quality(negative)["why"]
    assert quality(negative)["points"] < quality(unknown)["points"] < quality(positive)["points"]   # thiếu = trung tính
    assert abs(quality(positive)["points"] - quality(negative)["points"] - MAX_POINTS["quality"] * 0.15) <= 0.11  # điểm làm tròn 1 chữ số


def test_growth_text_says_what_each_number_is():
    """Lợi nhuận là 4 quý gần nhất, doanh thu là quý gần nhất so với cùng kỳ – không gộp chung nhãn, không viết "tăng -19.8%"."""
    why = next(c for c in rate(pd.Series({**BASE, "profit_growth": 14.8, "revenue_growth": -19.8}), 50)["components"] if c["key"] == "growth")["why"]
    assert why == "LNST 4 quý gần nhất +14.8%, doanh thu quý gần nhất -19.8% so với cùng kỳ"
    assert "chưa có số liệu" in next(c for c in rate(pd.Series({**BASE, "revenue_growth": None}), 50)["components"] if c["key"] == "growth")["why"]


def test_price_limits_follow_exchange_band_and_tick_size():
    assert price_limits("HOSE", 45_500) == (48_650, 42_350)      # ±7%, bước 50 đ: 48.685 -> 48.650; 42.315 -> 42.350
    assert price_limits("HOSE", 8_000) == (8_560, 7_440)         # dưới 10.000: bước 10 đ
    assert price_limits("HOSE", 60_000) == (64_200, 55_800)      # từ 50.000: bước 100 đ
    assert price_limits("HOSE", 47_000) == (50_200, 43_750)      # trần vượt 50.000 dùng bước 100 đ, sàn còn dưới 50.000 dùng bước 50 đ
    assert price_limits("HNX", 25_300) == (27_800, 22_800)       # ±10%, bước 100 đ: 27.830 -> 27.800; 22.770 -> 22.800
    assert price_limits("UPCOM", 10_000) == (11_500, 8_500)      # ±15%


def test_cash_flow_screen_ignores_unknown_values():
    f = pd.DataFrame({"ocf_positive": [True, None, False, True], "fcf_positive": [True, None, True, None]})
    assert list(PRESETS[20][2](f)) == [True, False, False, False]


def test_valuation_skips_dcf_without_free_cash_flow():
    ttm = {"eps": 5000.0, "equity": 40e12, "net_profit": 10e12, "debt_to_equity": 0.7, "free_cash_flow": None, "dividend_per_share": None}
    methods = {m["key"]: m for m in value_company(ttm, 45_000.0, 2e9, ASSUME)["methods"]}
    assert methods["dcf_fcff"]["value"] is None and methods["dcf_fcff"]["inputs"]["FCF năm 0"] is None   # không hiện "FCF = 0"
    assert methods["dcf_fcfe"]["value"] is None and methods["dcf_fcfe"]["inputs"]["FCFE năm 0"] is None
    assert methods["pe"]["value"] == 55_000 and "ddm" not in methods
    with_fcf = {m["key"]: m for m in value_company({**ttm, "free_cash_flow": 8e12}, 45_000.0, 2e9, ASSUME)["methods"]}
    assert with_fcf["dcf_fcff"]["value"] and with_fcf["dcf_fcff"]["inputs"]["FCF năm 0"] == 8e12


def test_bank_flag_selects_bank_valuation_without_nim():
    ttm = {"eps": 5000.0, "equity": 250e12, "net_profit": 40e12, "roe": 0.16, "is_bank": True, "free_cash_flow": None}
    keys = {m["key"] for m in value_company(ttm, 44_000.0, 8.3e9, ASSUME)["methods"]}
    assert "residual_income" in keys and "dcf_fcff" not in keys


def test_last_closed_session():
    def at(y, m, d, hh, mm=0):
        return last_closed_session(datetime(y, m, d, hh, mm, tzinfo=VN)).isoformat()

    assert at(2026, 12, 25, 10) == "2026-12-24"        # thứ Sáu trong giờ giao dịch -> phiên thứ Năm
    assert at(2026, 12, 25, 15, 0) == "2026-12-25"     # đã đóng cửa
    assert at(2026, 12, 26, 9) == "2026-12-25"         # thứ Bảy
    assert at(2026, 12, 27, 23) == "2026-12-25"        # Chủ nhật
    assert at(2026, 12, 28, 8) == "2026-12-25"         # sáng thứ Hai: phiên gần nhất vẫn là thứ Sáu (không báo "trễ 3 ngày")
    assert at(2026, 12, 28, 16) == "2026-12-28"
