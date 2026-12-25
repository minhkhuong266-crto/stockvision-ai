"""Đồng bộ dữ liệu từ Provider vào cơ sở dữ liệu: chỉ lấy phần còn thiếu, chống trùng, ghi nguồn và thời điểm."""
from __future__ import annotations

import logging
from datetime import date, datetime, timedelta

from sqlalchemy import select, func, delete
from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import Instrument, PriceBar, Fundamental, NewsItem, Setting
from ..providers import get_provider
from ..analysis.news_ai import analyze_news, dedupe_hash

log = logging.getLogger("stockvision.sync")


def sync_all(db: Session, full: bool = False) -> dict:
    """Trả về thống kê đồng bộ. `full=True` xóa và nạp lại toàn bộ (dùng khi đổi nguồn/seed)."""
    s = get_settings()
    prov = get_provider()
    meta = prov.meta()
    stats = {"provider": prov.name, "mode": prov.mode, "instruments": 0, "bars_added": 0, "fundamentals": 0, "news": 0, "warnings": []}

    stamp = db.get(Setting, "data_source")
    prev = stamp.value if stamp else {}
    if prev and (prev.get("provider") != prov.name or prev.get("seed") != s.demo_seed):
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


def data_freshness(db: Session) -> dict:
    """Cảnh báo dữ liệu trễ: so ngày dữ liệu cuối với ngày giao dịch gần nhất."""
    last = db.scalar(select(func.max(PriceBar.date)))
    today = date.today()
    expected = today
    while expected.weekday() >= 5:
        expected -= timedelta(days=1)
    lag_days = (expected - last).days if last else None
    return {"last_bar_date": last.isoformat() if last else None, "expected_latest": expected.isoformat(),
            "lag_days": lag_days, "stale": bool(lag_days is not None and lag_days > 1)}
