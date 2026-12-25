"""Đổi nguồn dữ liệu (mô phỏng -> thật): dữ liệu thị trường và mọi kết quả tính từ nguồn cũ phải được thay,
dữ liệu người dùng tự nhập phải còn nguyên; nguồn thật lỗi thì không được đụng vào dữ liệu cũ."""
from __future__ import annotations

from datetime import date, datetime, timedelta

import pandas as pd
import pytest
from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import sessionmaker

from app.config import get_settings
from app.database import Base
from app.models import AlertEvent, BacktestRun, Instrument, NewsItem, PriceBar, RatingHistory, Setting, Signal, User, Watchlist
from app.providers.base import DataProvider, InstrumentInfo, ProviderMeta
from app.services import data_sync


class FakeReal(DataProvider):
    name, mode = "fake-real", "REAL"

    def __init__(self, fail: bool = False, close: float = 10.5, foreign: float = 5.0, fail_history: bool = False, latest: int = 1, value_scale: float = 1.0):
        self.fail, self.close, self.foreign, self.fail_history, self.value_scale = fail, close, foreign, fail_history, value_scale
        self.latest = latest  # nến mới nhất nguồn đang có: hôm nay trừ từng này ngày
        self.foreign_pending = False  # True = nguồn đã có nến của phiên mới nhất nhưng chưa công bố khối ngoại của phiên đó
        self.calls = 0

    def list_instruments(self):
        return [InstrumentInfo("VNINDEX", "VN-Index", "INDEX", "Chỉ số", 0, True), InstrumentInfo("AAA", "Công ty AAA", "HOSE", "Thép", 1e9)]

    def get_daily_bars(self, ticker, start, end):
        self.calls += 1
        if self.fail or (self.fail_history and (end - start).days > 60):
            raise RuntimeError("nguồn không trả lời")
        days = [d for d in (date.today() - timedelta(days=i) for i in range(self.latest + 5, self.latest - 1, -1)) if start <= d <= end]
        return pd.DataFrame({"date": days, "open": 10.0, "high": 11.0, "low": 9.0, "close": self.close, "volume": 1000.0,
                             "value": 1000.0 * self.close * self.value_scale,
                             "foreign_net": [0.0 if self.foreign_pending and d == date.today() - timedelta(days=self.latest) else self.foreign for d in days]})

    def get_intraday(self, ticker, session_date):
        return pd.DataFrame()

    def get_fundamentals(self, ticker):
        return [{"period": "2026Q3", "published_at": date(2026, 10, 30), "data": {"revenue": 1.0, "net_profit": 0.1}}]

    def get_news(self, since=None):
        return []

    def meta(self):
        return ProviderMeta(self.name, self.mode, "nguồn giả cho kiểm thử", datetime(2026, 12, 25))


@pytest.fixture()
def db():
    engine = create_engine("sqlite://")
    Base.metadata.create_all(engine)
    session = sessionmaker(bind=engine)()
    # Trạng thái "đang chạy dữ liệu mô phỏng": dữ liệu thị trường + kết quả tính + dữ liệu người dùng
    session.add(Setting(key="data_source", value={"provider": "demo", "mode": "DEMO", "seed": get_settings().demo_seed}))
    session.add(Instrument(ticker="OLD", name="Mã mô phỏng", exchange="HOSE", sector="Thép", shares_outstanding=1, is_index=False, source="demo"))
    session.add(PriceBar(ticker="OLD", date=date(2026, 12, 1), open=1, high=1, low=1, close=1, volume=1, value=1, foreign_net=0, adjusted_close=1, source="demo", collected_at=datetime(2026, 12, 1)))
    session.add(NewsItem(title="Tin mô phỏng", summary="", source="demo", published_at=datetime(2026, 12, 1), tickers=[], sectors=[], sentiment="neutral", impact="low", category="x", analysis={}, dedupe_hash="h1", is_demo=True))
    session.add(Signal(id="s1", ticker="OLD", signal_type="buy", strategy="breakout", bar_date=date(2026, 12, 1), price=1.0, algo_version="t"))
    session.add(RatingHistory(ticker="OLD", date=date(2026, 12, 1), score=50, grade="C", components={}))
    user = User(email="chu@example.com", full_name="Chủ", password_hash="x", is_verified=True)
    session.add(user)
    session.flush()
    session.add(BacktestRun(user_id=user.id, params={}, summary={}))
    session.add(AlertEvent(user_id=user.id, dedupe_key="k", title="OLD vượt 1", body=""))
    session.add(Watchlist(user_id=user.id, ticker="FPT"))
    session.commit()
    yield session
    session.close()


def _count(db, model) -> int:
    return db.scalar(select(func.count()).select_from(model))


def test_switching_source_replaces_market_and_derived_data_but_keeps_user_data(db, monkeypatch):
    monkeypatch.setattr(data_sync, "get_provider", lambda: FakeReal())
    stats = data_sync.sync_all(db)
    assert stats["source_changed"] == {"from": "demo", "to": "fake-real"} and stats["mode"] == "REAL"
    assert set(db.scalars(select(Instrument.ticker)).all()) == {"VNINDEX", "AAA"}                 # mã mô phỏng đã bị thay
    assert set(db.scalars(select(PriceBar.source)).all()) == {"fake-real"} and stats["bars_added"] == 12
    assert [_count(db, m) for m in (Signal, RatingHistory, BacktestRun, AlertEvent, NewsItem)] == [0, 0, 0, 0, 0]
    assert _count(db, User) == 1 and _count(db, Watchlist) == 1                                    # dữ liệu người dùng còn nguyên
    assert db.get(Setting, "data_source").value["provider"] == "fake-real"
    # Lượt sau cùng nguồn: không coi là đổi nguồn, chỉ nạp phần thiếu, không xóa kết quả mới
    db.add(Signal(id="s2", ticker="AAA", signal_type="buy", strategy="breakout", bar_date=date.today(), price=10.5, algo_version="t"))
    db.commit()
    again = data_sync.sync_all(db)
    assert "source_changed" not in again and again["bars_added"] == 0 and _count(db, Signal) == 1


def _sync_with(db, monkeypatch, **kw) -> dict:
    monkeypatch.setattr(data_sync, "get_provider", lambda: FakeReal(**kw))
    stats = data_sync.sync_all(db)
    db.expire_all()
    return stats


def test_recent_days_are_rechecked_late_foreign_flow_filled_small_corrections_applied(db, monkeypatch):
    _sync_with(db, monkeypatch, foreign=0.0)                       # lúc nạp, nguồn chưa công bố khối ngoại
    assert set(db.scalars(select(PriceBar.foreign_net)).all()) == {0.0}
    late = _sync_with(db, monkeypatch, foreign=5.0)                # lượt sau: nguồn đã có -> bù vào nến đã lưu
    assert late["bars_added"] == 0 and late["bars_updated"] == 12 and "rebased" not in late
    assert set(db.scalars(select(PriceBar.foreign_net)).all()) == {5.0}
    # Nguồn khối ngoại lỗi (trả 0) không được xóa số đã có; lệch giá nhỏ (0,1%) được cập nhật tại chỗ, không nạp lại lịch sử
    fixed = _sync_with(db, monkeypatch, foreign=0.0, close=10.51)
    assert "rebased" not in fixed and fixed["bars_updated"] == 12 and _count(db, PriceBar) == 12
    assert set(db.scalars(select(PriceBar.foreign_net)).all()) == {5.0} and set(db.scalars(select(PriceBar.close)).all()) == {10.51}
    assert "bars_updated" not in _sync_with(db, monkeypatch, foreign=0.0, close=10.51)   # không còn gì khác -> không ghi


def test_readjusted_history_is_reloaded_whole_or_left_untouched(db, monkeypatch):
    _sync_with(db, monkeypatch)
    # Nguồn điều chỉnh lại giá quá khứ (vd. chia cổ tức): mọi nến cũ đổi giá -> nạp lại cả chuỗi thay vì nối chuỗi cũ với nến mới
    stats = _sync_with(db, monkeypatch, close=9.0)
    assert stats["rebased"] == ["VNINDEX", "AAA"] and stats["bars_added"] == 12
    assert _count(db, PriceBar) == 12 and set(db.scalars(select(PriceBar.close)).all()) == {9.0}
    # Phát hiện điều chỉnh nhưng tải lại lịch sử thất bại: giữ nguyên chuỗi cũ, ghi cảnh báo
    stats = _sync_with(db, monkeypatch, close=8.0, fail_history=True)
    assert "rebased" not in stats and stats["bars_added"] == 0 and len(stats["warnings"]) == 2 and "điều chỉnh lại giá" in stats["warnings"][0]
    assert _count(db, PriceBar) == 12 and set(db.scalars(select(PriceBar.close)).all()) == {9.0}
    # Giá không đổi nhưng giá trị giao dịch đổi thang đo (vd. chỉ số: từ khối lượng × điểm sang tiền thật) -> cũng nạp lại cả chuỗi,
    # nếu không trung bình 20 phiên sẽ trộn hai thang đo; lệch nhỏ (10%) thì chỉ sửa tại chỗ
    stats = _sync_with(db, monkeypatch, close=9.0, value_scale=12.0)
    assert stats["rebased"] == ["VNINDEX", "AAA"] and set(db.scalars(select(PriceBar.value)).all()) == {1000.0 * 9.0 * 12.0}
    stats = _sync_with(db, monkeypatch, close=9.0, value_scale=13.2)
    assert "rebased" not in stats and stats["bars_updated"] == 12
    assert db.scalars(select(PriceBar.value)).all() == [pytest.approx(1000.0 * 9.0 * 13.2)] * 12


def test_background_refresh_loads_a_new_session_once_the_source_has_it(monkeypatch):
    """Tác vụ nền: chỉ đồng bộ khi nguồn đã có nến của phiên vừa đóng; không hỏi dồn dập; không đụng tới dữ liệu mô phỏng."""
    from types import SimpleNamespace
    from app import bootstrap

    engine = create_engine("sqlite://")
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine)
    prov = FakeReal(latest=2)
    today = date.today()
    loaded, computed = [], []
    monkeypatch.setattr(data_sync, "get_provider", lambda: prov)
    monkeypatch.setattr("app.providers.get_provider", lambda: prov)
    monkeypatch.setattr(bootstrap, "SessionLocal", Session)
    monkeypatch.setattr(bootstrap, "store", SimpleNamespace(error=None, state=SimpleNamespace(raw={"VNINDEX": 1}), load_from_db=lambda db: loaded.append(1)))
    monkeypatch.setattr(bootstrap, "recompute_all", lambda db, **kw: computed.append(1) or {"ok": True})
    monkeypatch.setattr(bootstrap, "_last_refresh_try", None)
    monkeypatch.setattr("time.monotonic", lambda: 5.0)   # máy vừa khởi động: lần hỏi đầu tiên vẫn phải được thực hiện
    with Session() as s:
        data_sync.sync_all(s)                                           # CSDL đang có tới phiên hôm kia
    last = lambda: Session().scalar(select(func.max(PriceBar.date)).where(PriceBar.ticker == "VNINDEX"))  # noqa: E731
    assert last() == today - timedelta(days=2)

    # Phiên hôm qua đã đóng nhưng nguồn chưa có nến -> hỏi một lượt, không đồng bộ
    monkeypatch.setattr(data_sync, "last_closed_session", lambda now=None: today - timedelta(days=1))
    before = prov.calls
    assert bootstrap.refresh_if_new_session() is None and prov.calls == before + 1 and not computed
    assert bootstrap.refresh_if_new_session() is None and prov.calls == before + 1     # chưa tới 20 phút -> không hỏi lại
    # Nguồn có nến -> nạp phần thiếu, nạp lại kho, tính lại
    prov.latest = 1
    out = bootstrap.refresh_if_new_session(force=True)
    assert out["sync"]["bars_added"] == 2 and out["compute"] == {"ok": True} and loaded == [1] and computed == [1]
    assert last() == today - timedelta(days=1)
    # Đã đủ phiên mới nhất -> không gọi nguồn nữa
    before = prov.calls
    assert bootstrap.refresh_if_new_session(force=True) is None and prov.calls == before
    # Dữ liệu mô phỏng: không làm gì
    prov.mode = "DEMO"
    monkeypatch.setattr(data_sync, "last_closed_session", lambda now=None: today)
    assert bootstrap.refresh_if_new_session(force=True) is None and prov.calls == before


def test_background_refresh_follows_up_until_late_foreign_flow_is_published(monkeypatch):
    """Nguồn công bố khối ngoại muộn hơn giá: phiên mới được nạp với khối ngoại bằng 0, tác vụ nền phải hỏi lại (thưa, có giới
    hạn) và đồng bộ thêm một lượt khi nguồn đã có – không để số 0 nằm đó tới hôm sau."""
    from types import SimpleNamespace
    from app import bootstrap

    engine = create_engine("sqlite://")
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine)
    prov = FakeReal(latest=1)
    prov.foreign_pending = True
    newest = date.today() - timedelta(days=1)
    computed = []
    monkeypatch.setattr(data_sync, "get_provider", lambda: prov)
    monkeypatch.setattr("app.providers.get_provider", lambda: prov)
    monkeypatch.setattr(data_sync, "last_closed_session", lambda now=None: newest)
    monkeypatch.setattr(bootstrap, "SessionLocal", Session)
    monkeypatch.setattr(bootstrap, "store", SimpleNamespace(error=None, state=SimpleNamespace(raw={"VNINDEX": 1}), load_from_db=lambda db: None))
    monkeypatch.setattr(bootstrap, "recompute_all", lambda db, **kw: computed.append(1) or {"ok": True})
    monkeypatch.setattr(bootstrap, "_last_refresh_try", None)
    with Session() as s:
        data_sync.sync_all(s)                                           # đã có phiên mới nhất, khối ngoại của phiên đó còn 0
    foreign = lambda: Session().scalar(select(PriceBar.foreign_net).where(PriceBar.ticker == "AAA", PriceBar.date == newest))  # noqa: E731
    assert foreign() == 0.0

    before = prov.calls
    monkeypatch.setattr(bootstrap, "_late_tries", {newest: bootstrap.LATE_DATA_MAX_TRIES})
    assert bootstrap.refresh_if_new_session(force=True) is None and prov.calls == before      # đã hỏi đủ số lần cho phiên này -> thôi
    monkeypatch.setattr(bootstrap, "_late_tries", {})
    assert bootstrap.refresh_if_new_session() is None and prov.calls == before + 1 and not computed   # hỏi mã giao dịch nhiều nhất: chưa có
    assert bootstrap.refresh_if_new_session() is None and prov.calls == before + 1                    # chưa tới 20 phút -> không hỏi lại
    prov.foreign_pending = False                                                                      # nguồn công bố khối ngoại
    out = bootstrap.refresh_if_new_session(force=True)
    assert out["sync"]["bars_added"] == 0 and out["sync"]["bars_updated"] == 2 and computed == [1] and foreign() == 5.0
    before = prov.calls
    assert bootstrap.refresh_if_new_session(force=True) is None and prov.calls == before      # đã đủ -> không gọi nguồn nữa


def test_failing_real_source_keeps_old_data_untouched(db, monkeypatch):
    monkeypatch.setattr(data_sync, "get_provider", lambda: FakeReal(fail=True))
    with pytest.raises(RuntimeError, match="không trả được dữ liệu"):
        data_sync.sync_all(db)
    assert set(db.scalars(select(Instrument.ticker)).all()) == {"OLD"} and _count(db, Signal) == 1 and _count(db, RatingHistory) == 1
    assert db.get(Setting, "data_source").value["provider"] == "demo"
