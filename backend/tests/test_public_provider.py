"""Adapter nguồn công khai (DNSE Entrade + CafeF): kiểm thử bằng máy chủ giả, không gọi mạng."""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

import httpx
import pytest

from app.providers.public_provider import PublicProvider, SourceError, _Http, _quarter_end

VN = timezone(timedelta(hours=7))


def _ts(y, m, d, hh=9, mm=0) -> int:
    return int(datetime(y, m, d, hh, mm, tzinfo=VN).timestamp())


def _ms(y, m, d) -> str:
    return f"/Date({_ts(y, m, d, 0) * 1000})/"


def _report(rows: dict[tuple[int, int], dict[str, float]]) -> dict:
    return {"Data": {"Count": len(rows), "Value": [
        {"Time": f"Q{q}-{y}", "Year": y, "Quater": q, "Value": [{"Code": k, "Name": k, "Value": v} for k, v in items.items()]}
        for (y, q), items in sorted(rows.items(), reverse=True)]}}


class FakeWeb:
    """Trả lời như Entrade và CafeF; ghi lại các lần gọi để kiểm tra tham số."""

    def __init__(self):
        self.calls: list[tuple[str, dict]] = []
        self.fail: dict[str, int] = {}      # đoạn đường dẫn -> mã lỗi trả về
        self.days = [(2026, 12, 22), (2026, 12, 23), (2026, 12, 24), (2026, 12, 25)]

    def __call__(self, request: httpx.Request) -> httpx.Response:
        path, q = request.url.path, dict(request.url.params)
        self.calls.append((path, q))
        for part, code in self.fail.items():
            if part in path:
                return httpx.Response(code, text="lỗi")
        if "/chart-api/v2/ohlcs/" in path:
            kind = path.rsplit("/", 1)[1]
            if q["symbol"] == "KHONGCO":
                return httpx.Response(400, json={"status": 400, "code": "BAD_REQUEST", "message": "invalid symbol"})
            if q["resolution"] == "1":
                t = [_ts(2026, 12, 24, 9, 15), _ts(2026, 12, 24, 9, 16), _ts(2026, 12, 25, 9, 15)]
                return httpx.Response(200, json={"t": t, "o": [47.1, 47.2, 47.3], "h": [47.2, 47.3, 47.4], "l": [47.0, 47.1, 47.2], "c": [47.2, 47.3, 47.35], "v": [1000, 2000, 3000]})
            t = [_ts(*d) for d in self.days]
            if kind == "index":
                # phiên cuối: nến phẳng không khối lượng do nguồn chèn sẵn
                return httpx.Response(200, json={"t": t, "o": [1590, 1600, 1594.53, 1571.11], "h": [1601, 1606, 1597.47, 1571.11], "l": [1588, 1592, 1571.11, 1571.11],
                                                 "c": [1600, 1594.53, 1571.11, 1571.11], "v": [6e8, 6.5e8, 6.7e8, 0], "nextTime": 0})
            return httpx.Response(200, json={"t": t, "o": [46.8, 47.0, 47.1, 45.6], "h": [47.4, 47.6, 47.6, 47.5], "l": [46.5, 46.9, 45.5, 45.4],
                                             "c": [47.0, 47.35, 45.5, 47.35], "v": [5e6, 6e6, 7456900, 3e6], "nextTime": 0})
        if path.endswith("/GetDataNDTNN.ashx"):
            return httpx.Response(200, json={"Data": {"Count": 3, "Data": [
                {"Symbol": q["Symbol"], "TradeDate": _ms(2026, 12, 24), "NetValue": 43686185000, "NetVolume": 935100},
                {"Symbol": q["Symbol"], "TradeDate": _ms(2026, 12, 23), "NetValue": -10110630000, "NetVolume": -213500},
                {"Symbol": q["Symbol"], "TradeDate": _ms(2026, 12, 1), "NetValue": 5e9, "NetVolume": 1}]}})
        if path.endswith("/DataHistory/PriceHistory.ashx"):
            # Giá trị giao dịch của chỉ số (tỷ đồng). 23/12: nguồn để trống giá trị (lỗ hổng có thật ở VNINDEX); 22/12 trở về trước: có số.
            rows = [{"Symbol": q["Symbol"], "Ngay": "24/12/2026", "GiaDongCua": 1571.11, "KhoiLuongKhopLenh": 558352200, "GiaTriKhopLenh": 10409.92, "KLThoaThuan": 126605092, "GtThoaThuan": 2650.02},
                    {"Symbol": q["Symbol"], "Ngay": "23/12/2026", "GiaDongCua": 1594.53, "KhoiLuongKhopLenh": 506009027, "GiaTriKhopLenh": 0, "KLThoaThuan": 0, "GtThoaThuan": 0}]
            rows += [{"Symbol": q["Symbol"], "Ngay": f"{d:02d}/12/2026", "GiaDongCua": 1600.0, "KhoiLuongKhopLenh": 5e8, "GiaTriKhopLenh": 9600.0, "KLThoaThuan": 1e8, "GtThoaThuan": 0}
                     for d in (22, 21, 18, 17, 16)]          # mỗi phiên: 9.600 tỷ / (6e8 cp × 1600 điểm) -> hệ số 10
            return httpx.Response(200, json={"Data": {"TotalCount": len(rows), "Data": rows}, "Success": True})
        if path.endswith("/CompanyIntro.ashx"):
            # BSR đã chuyển sang HOSE (danh mục tĩnh còn ghi UPCOM); mã lạ -> mã sàn không biết
            return httpx.Response(200, json={"Data": {"Symbol": q["Symbol"], "CenterId": {"BSR": 1, "PVS": 2, "ACV": 9}.get(q["Symbol"], 1 if q["Symbol"] != "TNG" else 77)}})
        if path.endswith("/ChiSoTaiChinh.ashx"):
            return httpx.Response(200, json={"Data": [{"Code": "EPScoBan", "Value": "5.48"}, {"Code": "GiaTriSoSach", "Value": "22.74"},
                                                      {"Code": "VonHoaThiTruong", "Value": "89,289.20"}, {"Code": "KlcpLuuHanh", "Value": "2,000,000,000"},
                                                      {"Code": "ThoiGian", "Value": "Số liệu EPS tính tới Quý III năm 2026"}], "Success": True})
        if path.endswith("/FinanceReport.ashx"):
            bank = q["Symbol"] == "VCB"
            if q["Type"] == "1":
                if bank:
                    return httpx.Response(200, json=_report({(2026, 3): {"TotalIncome": 45_000_000, "NetIncome": 9_000_000}}))
                return httpx.Response(200, json=_report({
                    (2026, 3): {"DTTBHCCDV": 14_000_000, "LNGBHCCDV": 4_200_000, "LNSTTNDN": 2_900_000, "NetIncome": 2_800_000},
                    (2026, 2): {"DTTBHCCDV": 13_000_000, "LNGBHCCDV": 3_900_000, "NetIncome": 2_600_000},
                    (2026, 1): {"DTTBHCCDV": 12_000_000, "LNGBHCCDV": 3_600_000, "NetIncome": 2_400_000},
                    (2025, 4): {"DTTBHCCDV": 12_500_000, "LNGBHCCDV": 3_700_000, "NetIncome": 2_200_000},
                    (2025, 3): {"DTTBHCCDV": 10_000_000, "LNGBHCCDV": 3_000_000, "NetIncome": 2_000_000},
                    (2025, 2): {"LNGBHCCDV": 1.0},                                   # thiếu doanh thu và lợi nhuận -> bỏ cả kỳ
                }))
            if bank:
                return httpx.Response(200, json=_report({(2026, 3): {"TotalAsset": 2_600_000_000, "TienChoVay": 2_300_000_000, "VonQui": 250_000_000}}))
            return httpx.Response(200, json=_report({
                # "Tổng tài sản" của nguồn sai (nhỏ hơn vốn chủ) -> phải dùng nợ phải trả + vốn chủ
                (2026, 3): {"ShortTermFloatingCapital": 45_000_000, "TotalAsset": 3_365_327, "TotalShortTermDebt": 30_000_000, "TotalDebt": 31_000_000, "TotalOwnerCapital": 44_000_000},
                (2025, 3): {"TotalDebt": 28_000_000, "TotalOwnerCapital": 36_000_000}}))
        if path.endswith("/News.ashx"):
            return httpx.Response(200, json={"Data": [
                {"Title": f"Tin của {q['Symbol']}", "SubTitle": "  Tóm tắt \n ngắn ", "DeployDate": _ms(2026, 12, 17), "LinkDetail": f"/tin-{q['Symbol'].lower()}-188.chn?utm_source=du-lieu"},
                {"Title": "Tin chung nhiều mã", "SubTitle": "", "DeployDate": _ms(2026, 12, 10), "LinkDetail": "/tin-chung-999.chn"},
                {"Title": "", "SubTitle": "không tiêu đề", "DeployDate": _ms(2026, 12, 9), "LinkDetail": "/bo-qua.chn"}]})
        return httpx.Response(404, text="không có")


def _provider(web: FakeWeb, now: datetime, universe=None, retries: int = 1) -> PublicProvider:
    http = _Http(client=httpx.Client(transport=httpx.MockTransport(web)), pause=0, retries=retries, sleep=lambda s: None)
    return PublicProvider(universe=universe or ["FPT", "VCB"], http=http, now=lambda: now)


AFTER_CLOSE = datetime(2026, 12, 25, 15, 30)
IN_SESSION = datetime(2026, 12, 25, 10, 30)


def test_daily_bars_units_dates_and_foreign_flow():
    web = FakeWeb()
    df = _provider(web, AFTER_CLOSE).get_daily_bars("fpt", date(2026, 12, 1), date(2026, 12, 25))
    assert list(df.columns) == ["date", "open", "high", "low", "close", "volume", "value", "foreign_net"]
    assert list(df["date"]) == [date(2026, 12, 22), date(2026, 12, 23), date(2026, 12, 24), date(2026, 12, 25)]
    last = df.iloc[2]
    assert last["close"] == 45_500 and last["low"] == 45_500 and last["volume"] == 7_456_900        # nghìn đồng -> đồng
    assert last["value"] == pytest.approx(45_500 * 7_456_900)
    assert list(df["foreign_net"]) == [0.0, -10_110_630_000.0, 43_686_185_000.0, 0.0]               # ghép theo ngày, thiếu thì 0
    path, q = web.calls[0]
    assert path.endswith("/ohlcs/stock") and q["symbol"] == "FPT" and q["resolution"] == "1D"
    assert int(q["from"]) == _ts(2026, 12, 1, 0) and int(q["to"]) == _ts(2026, 12, 25, 23, 59) + 59  # khoảng ngày theo giờ Việt Nam


def test_unfinished_session_is_not_stored():
    """Trong giờ giao dịch, nến của hôm nay còn đổi -> không trả về (bước đồng bộ không bao giờ tải lại một ngày đã lưu)."""
    web = FakeWeb()
    p = _provider(web, IN_SESSION)
    df = p.get_daily_bars("FPT", date(2026, 12, 1), date(2026, 12, 25))
    assert list(df["date"])[-1] == date(2026, 12, 24) and len(df) == 3
    assert int(web.calls[0][1]["to"]) == _ts(2026, 12, 24, 23, 59) + 59
    # Đã có đến phiên hôm qua và phiên hôm nay chưa đóng: không còn gì để hỏi -> không gọi nguồn
    n = len(web.calls)
    assert p.get_daily_bars("FPT", date(2026, 12, 25), date(2026, 12, 25)).empty and len(web.calls) == n
    assert list(p.get_daily_bars("FPT", date(2026, 12, 25), date(2026, 12, 25)).columns) == ["date", "open", "high", "low", "close", "volume", "value", "foreign_net"]


def test_flat_zero_volume_index_bar_is_dropped_at_any_date():
    """Sàn ngừng giao dịch một phiên: nguồn vẫn chèn nến phẳng không khối lượng cho chỉ số -> không lưu như một phiên thật."""
    web = FakeWeb()
    web.days = [(2026, 12, 14), (2026, 12, 15), (2026, 12, 16), (2026, 12, 17)]   # nến phẳng nằm ở 17/12, cách hôm nay hơn một tuần
    df = _provider(web, AFTER_CLOSE).get_daily_bars("VNINDEX", date(2026, 12, 1), date(2026, 12, 25))
    assert list(df["date"]) == [date(2026, 12, 14), date(2026, 12, 15), date(2026, 12, 16)]


def test_index_mapping_points_and_placeholder_bar():
    web = FakeWeb()
    p = _provider(web, AFTER_CLOSE)
    df = p.get_daily_bars("HNXINDEX", date(2026, 12, 1), date(2026, 12, 25))
    assert web.calls[0][0].endswith("/ohlcs/index") and web.calls[0][1]["symbol"] == "HNX"
    assert web.calls[1][0].endswith("/PriceHistory.ashx") and web.calls[1][1]["Symbol"] == "HNX-INDEX"
    assert list(df["date"])[-1] == date(2026, 12, 24)            # nến phẳng không khối lượng của hôm nay bị bỏ
    assert df.iloc[-1]["close"] == 1571.11                       # chỉ số giữ nguyên điểm, không nhân 1000
    assert (df["foreign_net"] == 0).all()
    assert not any("GetDataNDTNN" in c[0] for c in web.calls)    # không hỏi khối ngoại cho chỉ số
    fut = p.get_daily_bars("VN30F1M", date(2026, 12, 1), date(2026, 12, 25))
    assert web.calls[-1][0].endswith("/ohlcs/derivative")
    assert fut.iloc[2]["value"] == pytest.approx(7456900 * 45.5 * 100_000)   # hợp đồng tương lai: số hợp đồng × điểm × 100.000 đ


def test_index_trading_value_is_real_money_not_volume_times_points():
    """Biểu đồ chỉ cho khối lượng của chỉ số. Giá trị giao dịch phải là tiền thật (CafeF: khớp lệnh + thỏa thuận);
    phiên CafeF để trống thì ước lượng cùng thang đo; CafeF lỗi thì vẫn cùng thang đo nhờ hệ số dự phòng."""
    web = FakeWeb()
    df = _provider(web, AFTER_CLOSE).get_daily_bars("VNINDEX", date(2026, 12, 1), date(2026, 12, 25)).set_index("date")
    assert df.loc[date(2026, 12, 24), "value"] == pytest.approx((10409.92 + 2650.02) * 1e9)            # số thật, khoảng 13 nghìn tỷ
    assert df.loc[date(2026, 12, 22), "value"] == pytest.approx(9600e9)
    # 23/12 nguồn để trống -> khối lượng × điểm × hệ số trung vị (10) đo từ các phiên có số
    assert df.loc[date(2026, 12, 23), "value"] == pytest.approx(6.5e8 * 1594.53 * 10)
    assert df.loc[date(2026, 12, 24), "value"] > 10 * 6.7e8 * 1571.11 * 0.9                             # không còn là khối lượng × điểm
    # CafeF lỗi: không làm hỏng việc tải giá; giá trị ước lượng bằng hệ số dự phòng của chỉ số đó
    web.fail["PriceHistory"] = 500
    df = _provider(web, AFTER_CLOSE).get_daily_bars("VNINDEX", date(2026, 12, 1), date(2026, 12, 25)).set_index("date")
    assert df.loc[date(2026, 12, 24), "value"] == pytest.approx(6.7e8 * 1571.11 * 12.1) and len(df) == 3


def test_instruments_use_real_share_count_and_only_supported_indices():
    web = FakeWeb()
    items = {i.ticker: i for i in _provider(web, AFTER_CLOSE).list_instruments()}
    assert items["FPT"].shares_outstanding == 2_000_000_000 and items["FPT"].sector == "Công nghệ"
    assert {t for t, i in items.items() if i.is_index} == {"VNINDEX", "VN30", "HNXINDEX", "UPCOM", "VN100", "VN30F1M"}
    assert "VNMID" not in items and "VNSML" not in items
    # CafeF lỗi -> dùng số tĩnh trong danh mục, không ném lỗi và không gọi lại cho từng mã
    web2 = FakeWeb()
    web2.fail["ChiSoTaiChinh"] = 500
    items2 = {i.ticker: i for i in _provider(web2, AFTER_CLOSE).list_instruments()}
    assert items2["FPT"].shares_outstanding == 1470e6 and items2["FPT"].exchange == "HOSE"
    assert sum("ChiSoTaiChinh" in c[0] for c in web2.calls) == 2  # 1 lần gọi + 1 lần thử lại, mã thứ hai bị ngắt mạch
    assert len(web2.calls) == 2                                   # ngắt mạch theo máy chủ: không gọi thêm gì tới CafeF


def test_exchange_follows_source_when_a_stock_moves_board():
    web = FakeWeb()
    p = _provider(web, AFTER_CLOSE, universe=["BSR", "PVS", "TNG"])
    items = {i.ticker: i for i in p.list_instruments()}
    assert items["BSR"].exchange == "HOSE"       # danh mục tĩnh ghi UPCOM, nguồn báo đã lên HOSE -> biên độ giá 7%
    assert items["PVS"].exchange == "HNX"
    assert items["TNG"].exchange == "HNX"        # mã sàn lạ -> giữ sàn trong danh mục
    n = sum("CompanyIntro" in c[0] for c in web.calls)
    p.list_instruments()
    assert sum("CompanyIntro" in c[0] for c in web.calls) == n + 1   # sàn đã biết thì không hỏi lại; chỉ TNG (chưa xác định) được hỏi lại


def test_fundamentals_mapping_for_company():
    funds = _provider(FakeWeb(), AFTER_CLOSE).get_fundamentals("FPT")
    assert [f["period"] for f in funds] == ["2025Q3", "2025Q4", "2026Q1", "2026Q2", "2026Q3"]      # kỳ thiếu số liệu bị bỏ
    d = funds[-1]["data"]
    assert d["revenue"] == 14e9 and d["net_profit"] == 2.8e9                                       # nghìn đồng -> đồng, ưu tiên LN công ty mẹ
    assert d["gross_margin"] == pytest.approx(0.3) and d["net_margin"] == pytest.approx(0.2)
    assert d["equity"] == 44e9 and d["total_assets"] == 75e9                                       # không dùng "Tổng tài sản" sai của nguồn
    assert d["roe"] == pytest.approx((2.8 + 2.6 + 2.4 + 2.2) / 44) and d["roa"] == pytest.approx(10.0 / 75)
    assert d["eps"] == pytest.approx(2.8e9 / 2e9) and d["shares_outstanding"] == 2e9
    assert d["debt_to_equity"] == pytest.approx(31 / 44) and d["current_ratio"] == pytest.approx(1.5)
    assert d["yoy_profit_growth"] == pytest.approx(0.4) and d["yoy_revenue_growth"] == pytest.approx(0.4)
    assert d["operating_cash_flow"] is None and d["dividend_per_share"] is None and "is_bank" not in d
    assert funds[-1]["published_at"] == date(2026, 10, 30)                                          # ước lượng: cuối quý + 30 ngày
    first = funds[0]["data"]
    assert first["yoy_profit_growth"] is None and first["roe"] == pytest.approx(2.0 * 4 / 36)       # chưa đủ 4 quý -> nhân 4


def test_fundamentals_mapping_for_bank():
    d = _provider(FakeWeb(), AFTER_CLOSE).get_fundamentals("VCB")[-1]["data"]
    assert d["is_bank"] is True and d["revenue"] == 45e9 and d["equity"] == 250e9 and d["total_assets"] == 2600e9
    assert d["debt_to_equity"] is None and d["current_ratio"] is None and d["gross_margin"] is None


def test_news_records_and_dedup():
    news = _provider(FakeWeb(), AFTER_CLOSE).get_news()
    assert [n.title for n in news] == ["Tin của FPT", "Tin chung nhiều mã", "Tin của VCB"]         # tin trùng đường dẫn chỉ lấy một lần
    n = news[0]
    assert n.source == "CafeF" and n.url == "https://cafef.vn/tin-fpt-188.chn" and n.summary == "Tóm tắt ngắn"
    assert n.published_at == datetime(2026, 12, 17) and n.tickers == ["FPT"] and n.sectors == ["Công nghệ"]
    assert [x.title for x in _provider(FakeWeb(), AFTER_CLOSE).get_news(since=datetime(2026, 12, 15))] == ["Tin của FPT", "Tin của VCB"]


def test_intraday_keeps_only_requested_session():
    df = _provider(FakeWeb(), AFTER_CLOSE).get_intraday("FPT", date(2026, 12, 24))
    assert list(df["time"]) == [datetime(2026, 12, 24, 9, 15), datetime(2026, 12, 24, 9, 16)] and df.iloc[0]["close"] == 47_200


def test_source_failures_are_loud_and_circuit_breaker_stops_hammering():
    web = FakeWeb()
    p = _provider(web, AFTER_CLOSE)
    with pytest.raises(SourceError, match="mã 400"):                 # mã không tồn tại: báo ngay, không ngắt mạch
        p.get_daily_bars("KHONGCO", date(2026, 12, 1), date(2026, 12, 25))
    assert len(p.get_daily_bars("FPT", date(2026, 12, 1), date(2026, 12, 25))) == 4
    web.fail["chart-api"] = 503
    with pytest.raises(SourceError, match="mã 503"):
        p.get_daily_bars("FPT", date(2026, 12, 1), date(2026, 12, 25))
    n = len(web.calls)
    with pytest.raises(SourceError, match="tạm ngừng gọi"):          # đang ngắt mạch: không gửi thêm yêu cầu nào
        p.get_daily_bars("VCB", date(2026, 12, 1), date(2026, 12, 25))
    assert len(web.calls) == n
    web3 = FakeWeb()
    web3.fail["chart-api"] = 403
    with pytest.raises(SourceError, match="từ chối truy cập"):       # bị chặn: không thử lại
        _provider(web3, AFTER_CLOSE, retries=3).get_daily_bars("FPT", date(2026, 12, 1), date(2026, 12, 25))
    assert len(web3.calls) == 1
    # Khối ngoại lỗi không làm hỏng giá: cột để 0
    web4 = FakeWeb()
    web4.fail["GetDataNDTNN"] = 500
    df = _provider(web4, AFTER_CLOSE).get_daily_bars("FPT", date(2026, 12, 1), date(2026, 12, 25))
    assert len(df) == 4 and (df["foreign_net"] == 0).all()


def test_quarter_end_and_provider_selection(monkeypatch):
    assert [_quarter_end(2026, q) for q in (1, 2, 3, 4)] == [date(2026, 3, 31), date(2026, 6, 30), date(2026, 9, 30), date(2026, 12, 31)]
    from app.config import get_settings
    from app.providers import get_provider
    for value, expect in (("public", "public"), ("khong-co", None)):
        monkeypatch.setenv("DATA_PROVIDER", value)
        get_settings.cache_clear(); get_provider.cache_clear()
        try:
            if expect:
                assert get_provider().name == expect and get_provider().mode == "REAL"
            else:
                with pytest.raises(RuntimeError, match="không hợp lệ"):   # gõ sai tên nguồn không được lặng lẽ chạy dữ liệu mô phỏng
                    get_provider()
        finally:
            monkeypatch.setenv("DATA_PROVIDER", "demo")
            get_settings.cache_clear(); get_provider.cache_clear()
