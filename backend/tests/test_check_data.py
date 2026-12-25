"""Lệnh `python -m app.manage check-data`: thử nguồn dữ liệu thật từng bước bằng provider giả (không gọi mạng)."""
from __future__ import annotations

from datetime import date, timedelta

import pandas as pd

from app.manage import _redact, check_data


class FakeProvider:
    """Provider tối thiểu: giá cổ phiếu theo `stock_close`, chỉ số 1.250 điểm, có thể giả lỗi từng phần."""

    def __init__(self, stock_close=95_000.0, last_offset=0, foreign=True, fail_index=None, fund_error=None):
        self.stock_close, self.last_offset, self.foreign = stock_close, last_offset, foreign
        self.fail_index, self.fund_error = fail_index, fund_error

    def get_daily_bars(self, ticker, start, end):
        if ticker == "VNINDEX" and self.fail_index:
            raise RuntimeError(self.fail_index)
        close = 1250.0 if ticker == "VNINDEX" else self.stock_close
        days = [end - timedelta(days=self.last_offset + i) for i in range(5)][::-1]
        return pd.DataFrame({"date": days, "open": close, "high": close, "low": close, "close": close,
                             "volume": 1_000_000.0, "value": close * 1_000_000.0,
                             "foreign_net": 2.5e9 if self.foreign and ticker != "VNINDEX" else 0.0})

    def get_intraday(self, ticker, session_date):
        return pd.DataFrame({"time": [], "open": [], "high": [], "low": [], "close": [], "volume": []})

    def get_fundamentals(self, ticker):
        if self.fund_error:
            raise RuntimeError(self.fund_error)
        return [{"period": "2026Q3", "published_at": date.today(), "data": {"pe": 18.2, "roe": 0.24}}]


def _run(provider, ticker="FPT"):
    lines: list[str] = []
    return check_data(provider=provider, ticker=ticker, out=lines.append), "\n".join(lines)


def test_check_data_passes_with_sane_data():
    code, text = _run(FakeProvider(), ticker=" fpt ")
    assert code == 0, text
    assert "2. VN-Index      ĐẠT" in text and "1.250,00 điểm" in text
    assert "3. Cổ phiếu FPT  ĐẠT" in text and "95.000 đồng" in text
    assert "4. Khối ngoại    CÓ – 5 phiên" in text
    assert "5. Nến phút      KHÔNG CÓ" in text
    assert "6. Báo cáo TC    CÓ – 1 quý, mới nhất 2026Q3" in text


def test_check_data_flags_wrong_unit_and_stale_data():
    """Giá cổ phiếu còn ở đơn vị nghìn đồng (95 thay vì 95.000) phải bị bắt, không được coi là đạt."""
    code, text = _run(FakeProvider(stock_close=95.0))
    assert code == 1 and "SAI ĐƠN VỊ" in text, text
    code, text = _run(FakeProvider(last_offset=20))
    assert code == 1 and "DỮ LIỆU CŨ" in text, text


def test_check_data_reports_source_errors_without_leaking_keys(monkeypatch):
    monkeypatch.setenv("SSI_API_SECRET", "bi-mat-123456")
    prov = FakeProvider(fail_index="Chưa có khoá: SSI_API_KEY (code=VNSTOCK_CREDENTIAL_MISSING)\ndòng phụ", foreign=False,
                        fund_error="AUTH failed for secret bi-mat-123456")
    code, text = _run(prov)
    assert code == 1
    assert "2. VN-Index      LỖI – Chưa có khoá: SSI_API_KEY (code=VNSTOCK_CREDENTIAL_MISSING)" in text and "dòng phụ" not in text
    assert "4. Khối ngoại    KHÔNG CÓ" in text
    # Thiếu báo cáo tài chính không làm hỏng kết luận về giá, và thông báo lỗi không được lộ khóa
    assert "6. Báo cáo TC    KHÔNG CÓ – AUTH failed for secret ***" in text and "bi-mat-123456" not in text
    assert _redact("x bi-mat-123456 y") == "x *** y"
