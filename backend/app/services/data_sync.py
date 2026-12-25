"""Đồng bộ dữ liệu từ Provider vào cơ sở dữ liệu: chỉ lấy phần còn thiếu, chống trùng, ghi nguồn và thời điểm."""
from __future__ import annotations

import logging
import threading
from datetime import date, datetime, time as dtime, timedelta, timezone

from sqlalchemy import select, func, delete
from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import AlertEvent, BacktestRun, Instrument, PriceBar, Fundamental, NewsItem, RatingHistory, Setting, Signal
from ..providers import get_provider
from ..analysis.news_ai import analyze_news, dedupe_hash

log = logging.getLogger("stockvision.sync")


_SYNC_LOCK = threading.Lock()


def sync_all(db: Session, full: bool = False) -> dict:
    """Trả về thống kê đồng bộ. `full=True` xóa và nạp lại toàn bộ (dùng khi đổi nguồn/seed).

    Mỗi lúc chỉ một lượt đồng bộ chạy (khởi động, tác vụ nền và nút đồng bộ của quản trị có thể trùng giờ); lượt đến
    sau chờ rồi chỉ còn phải nạp phần thiếu."""
    with _SYNC_LOCK:
        return _sync_all(db, full)


def _sync_all(db: Session, full: bool = False) -> dict:
    s = get_settings()
    prov = get_provider()
    meta = prov.meta()
    stats = {"provider": prov.name, "mode": prov.mode, "instruments": 0, "bars_added": 0, "fundamentals": 0, "news": 0, "warnings": []}

    stamp = db.get(Setting, "data_source")
    prev = stamp.value if stamp else {}
    source_changed = bool(prev and (prev.get("provider") != prov.name or prev.get("seed") != s.demo_seed))
    if source_changed:
        full = True

    # Kiểm tra nguồn thật trước khi đụng vào CSDL: thiếu khóa/mất mạng -> báo lỗi rõ, giữ nguyên dữ liệu cũ.
    if prov.mode == "REAL":
        probe = next((i.ticker for i in prov.list_instruments() if i.is_index), None) or "VNINDEX"
        try:
            test = prov.get_daily_bars(probe, date.today() - timedelta(days=14), date.today())
        except Exception as exc:
            raise RuntimeError(f"Nguồn {prov.name} không trả được dữ liệu ({probe}): {str(exc)[:300]}") from exc
        if test is None or test.empty:
            raise RuntimeError(f"Nguồn {prov.name} trả về rỗng cho {probe} trong 14 ngày gần nhất.")

    if full:
        for m in (PriceBar, Fundamental, Instrument, NewsItem):
            db.execute(delete(m))
        if source_changed:
            # Đổi nguồn (vd. mô phỏng -> thật): kết quả tính từ nguồn cũ không được lẫn vào thống kê của nguồn mới.
            # Xóa tín hiệu, lịch sử điểm, kết quả backtest và thông báo đã phát. Dữ liệu người dùng tự nhập
            # (danh mục, giao dịch, lệnh giả lập, danh sách theo dõi, quy tắc cảnh báo, nhật ký) giữ nguyên.
            for m in (Signal, RatingHistory, BacktestRun, AlertEvent):
                db.execute(delete(m))
            stats["source_changed"] = {"from": prev.get("provider"), "to": prov.name}
            log.warning("Đổi nguồn dữ liệu %s -> %s: đã xóa tín hiệu, lịch sử điểm, backtest và thông báo tính từ nguồn cũ.", prev.get("provider"), prov.name)
        db.commit()

    # 1) Danh mục mã
    insts = prov.list_instruments()
    for info in insts:
        row = db.get(Instrument, info.ticker)
        if row is None:
            row = Instrument(ticker=info.ticker)
            db.add(row)
        row.name, row.exchange, row.sector = info.name, info.exchange, info.sector
        row.shares_outstanding, row.is_index, row.source = info.shares_outstanding, info.is_index, prov.name
    db.commit()
    stats["instruments"] = len(insts)

    # 2) Giá: lấy từ ngày cuối trong DB + 1
    end = date.today()
    start_default = end - timedelta(days=365 * s.demo_years + 30)
    now = datetime.utcnow()
    for info in insts:
        last = db.scalar(select(func.max(PriceBar.date)).where(PriceBar.ticker == info.ticker))
        start = (last + timedelta(days=1)) if last else start_default
        # Nguồn thật: tải lại mấy ngày cuối đã lưu để bù số liệu công bố muộn và phát hiện giá quá khứ bị điều chỉnh lại.
        recheck = prov.mode == "REAL" and last is not None
        if recheck:
            start = last - timedelta(days=RECHECK_DAYS)
        if start > end:
            continue
        try:
            df = prov.get_daily_bars(info.ticker, start, end)
        except Exception as exc:  # nguồn lỗi -> cảnh báo, không chèn dữ liệu giả
            stats["warnings"].append(f"{info.ticker}: {exc}")
            continue
        if df is None or df.empty:
            continue
        df = df.drop_duplicates(subset=["date"]).sort_values("date")
        if recheck:
            df = _reconcile_recent(db, prov, info.ticker, df, last, start_default, end, stats)
            if df is None or df.empty:
                continue
        rows = [PriceBar(ticker=info.ticker, date=r.date, open=float(r.open), high=float(r.high), low=float(r.low),
                         close=float(r.close), volume=float(r.volume), value=float(getattr(r, "value", 0) or 0),
                         foreign_net=float(getattr(r, "foreign_net", 0) or 0), adjusted_close=float(r.close),
                         source=prov.name, collected_at=now) for r in df.itertuples(index=False)]
        db.bulk_save_objects(rows)
        stats["bars_added"] += len(rows)
    db.commit()

    # 3) Báo cáo tài chính
    for info in insts:
        if info.is_index:
            continue
        try:
            funds = prov.get_fundamentals(info.ticker)
        except Exception as exc:
            stats["warnings"].append(f"BCTC {info.ticker}: {exc}")
            continue
        existing = {p for p in db.scalars(select(Fundamental.period).where(Fundamental.ticker == info.ticker)).all()}
        for f in funds:
            if f["period"] in existing:
                continue
            db.add(Fundamental(ticker=info.ticker, period=f["period"], published_at=f["published_at"], data=f["data"], source=prov.name))
            stats["fundamentals"] += 1
    db.commit()

    # 4) Tin tức: chống trùng bằng hash tiêu đề + ngày
    try:
        news = prov.get_news()
    except Exception as exc:
        news = []
        stats["warnings"].append(f"Tin tức: {exc}")
    existing_hashes = set(db.scalars(select(NewsItem.dedupe_hash)).all())
    for n in news:
        h = dedupe_hash(n.title, n.published_at)
        if h in existing_hashes:
            continue
        a = analyze_news(n.title, n.summary, n.tickers, n.sectors)
        db.add(NewsItem(title=n.title, summary=n.summary, source=n.source, url=n.url, published_at=n.published_at,
                        tickers=n.tickers, sectors=a["sectors"], sentiment=a["sentiment"], impact=a["impact"],
                        category=n.category, analysis=a, dedupe_hash=h, is_demo=(prov.mode == "DEMO")))
        existing_hashes.add(h)
        stats["news"] += 1
    db.commit()

    # 5) Ghi dấu nguồn
    if stamp is None:
        stamp = Setting(key="data_source", value={})
        db.add(stamp)
    stamp.value = {"provider": prov.name, "mode": prov.mode, "seed": s.demo_seed, "synced_at": now.isoformat(),
                   "as_of": meta.as_of.isoformat(), "description": meta.description}
    db.commit()
    log.info("Đồng bộ xong: %s", stats)
    return stats


RECHECK_DAYS = 7          # số ngày cuối (theo lịch) được tải lại ở mỗi lần đồng bộ với nguồn thật
REBASE_TOLERANCE = 0.002  # giá đóng cửa đã lưu lệch quá 0,2% so với nguồn -> nguồn đã điều chỉnh lại giá quá khứ


def _reconcile_recent(db: Session, prov, ticker: str, df, last: date, start_default: date, end: date, stats: dict):
    """So mấy ngày cuối đã lưu với số liệu nguồn vừa trả. Trả về phần nến cần chèn mới (có thể rỗng).

    - Giá đóng cửa lệch quá ngưỡng: nguồn đã điều chỉnh lại giá quá khứ (cổ tức, chia tách). Giữ chuỗi cũ nối với nến
      mới sẽ tạo một phiên "sụt giá" giả -> nạp lại toàn bộ lịch sử của mã. Tải lại không được thì giữ nguyên dữ liệu cũ.
      Giá trị giao dịch lệch quá 2 lần (đổi thang đo) cũng xử lý như vậy, nếu không thanh khoản so với trung bình sẽ sai.
    - Lệch nhỏ: cập nhật theo nguồn (nến lưu lúc nguồn chưa chốt xong). Khối ngoại công bố muộn (đang lưu 0) được bù;
      nguồn trả 0 thì không ghi đè số đã có.
    """
    df = df.assign(date=[d.date() if isinstance(d, datetime) else d for d in df["date"]])
    overlap = df[df["date"] <= last]
    stored = {b.date: b for b in db.scalars(select(PriceBar).where(PriceBar.ticker == ticker, PriceBar.date >= overlap["date"].min())).all()} if len(overlap) else {}
    pairs = [(stored[r.date], r) for r in overlap.itertuples(index=False) if r.date in stored]

    def rescaled(old: float, new: float) -> bool:
        """Giá trị giao dịch của cùng một phiên lệch quá 2 lần: thang đo ở nguồn/adapter đã đổi, không phải sửa số lẻ."""
        return old > 0 and new > 0 and not 0.5 <= new / old <= 2.0

    if any((b.close and abs(float(r.close) / b.close - 1) > REBASE_TOLERANCE) or rescaled(b.value or 0.0, float(getattr(r, "value", 0) or 0)) for b, r in pairs):
        try:
            full = prov.get_daily_bars(ticker, start_default, end)
        except Exception as exc:
            stats["warnings"].append(f"{ticker}: nguồn đã điều chỉnh lại giá nhưng chưa tải lại được lịch sử ({exc}); giữ dữ liệu cũ")
            return None
        if full is None or full.empty:
            stats["warnings"].append(f"{ticker}: nguồn đã điều chỉnh lại giá nhưng trả lịch sử rỗng; giữ dữ liệu cũ")
            return None
        db.execute(delete(PriceBar).where(PriceBar.ticker == ticker))
        stats.setdefault("rebased", []).append(ticker)
        log.warning("%s: số liệu quá khứ ở nguồn đã đổi (điều chỉnh giá hoặc đổi thang đo giá trị) -> nạp lại toàn bộ lịch sử giá của mã.", ticker)
        return full.drop_duplicates(subset=["date"]).sort_values("date")
    for b, r in pairs:
        new = {c: float(getattr(r, c)) for c in ("open", "high", "low", "close", "volume")}
        new["value"] = float(getattr(r, "value", 0) or 0)
        changed = any(abs(new[c] - (getattr(b, c) or 0)) > 1e-6 * max(1.0, abs(new[c])) for c in new)
        foreign = float(getattr(r, "foreign_net", 0) or 0)
        if foreign and abs(foreign - (b.foreign_net or 0)) > 0.5:
            b.foreign_net, changed = foreign, True
        if changed:
            for c, v in new.items():
                setattr(b, c, v)
            b.adjusted_close = new["close"]
            stats["bars_updated"] = stats.get("bars_updated", 0) + 1
    return df[df["date"] > last]


VN_TZ = timezone(timedelta(hours=7))
SESSION_CLOSE = dtime(15, 0)


def last_closed_session(now: datetime | None = None) -> date:
    """Phiên gần nhất đã đóng cửa theo giờ Việt Nam: hôm nay nếu đã qua 15:00, không thì ngày làm việc liền trước.
    Không biết lịch nghỉ lễ – ngày lễ rơi vào thứ Hai–thứ Sáu vẫn được coi là phiên."""
    now = now or datetime.now(VN_TZ)
    d = now.date() if now.time() >= SESSION_CLOSE else now.date() - timedelta(days=1)
    while d.weekday() >= 5:
        d -= timedelta(days=1)
    return d


def data_freshness(db: Session) -> dict:
    """Cảnh báo dữ liệu trễ: so ngày dữ liệu cuối với phiên gần nhất đã đóng cửa (trong giờ giao dịch thì là phiên hôm trước)."""
    last = db.scalar(select(func.max(PriceBar.date)))
    expected = last_closed_session()
    lag_days = max((expected - last).days, 0) if last else None
    return {"last_bar_date": last.isoformat() if last else None, "expected_latest": expected.isoformat(),
            "lag_days": lag_days, "stale": bool(lag_days is not None and lag_days > 1)}
