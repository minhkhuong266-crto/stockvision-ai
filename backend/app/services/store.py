"""MarketStore: bộ nhớ đệm dữ liệu + kết quả phân tích dùng chung cho toàn ứng dụng.

Luồng: Provider -> (data_sync) -> DB -> MarketStore (DataFrame đã gắn chỉ báo) -> các mô-đun phân tích.
"""
from __future__ import annotations

import threading
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any

import pandas as pd
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Instrument, PriceBar, Fundamental
from ..providers import get_provider
from ..analysis.indicators import enrich


@dataclass
class StoreState:
    instruments: dict[str, Instrument] = field(default_factory=dict)
    raw: dict[str, pd.DataFrame] = field(default_factory=dict)
    enriched: dict[str, pd.DataFrame] = field(default_factory=dict)
    fundamentals: dict[str, list[dict]] = field(default_factory=dict)
    as_of: date | None = None
    loaded_at: datetime | None = None
    analysis: dict[str, Any] = field(default_factory=dict)  # kết quả tính toán theo tên mô-đun


class MarketStore:
    def __init__(self):
        self.state = StoreState()
        self._lock = threading.RLock()
        self.error: str | None = None  # lỗi nguồn dữ liệu gần nhất (thiếu khóa, mạng...), hiển thị cho người dùng

    # ------------------------------------------------------------ nạp dữ liệu
    def load_from_db(self, db: Session) -> None:
        with self._lock:
            st = StoreState()
            for inst in db.scalars(select(Instrument)).all():
                st.instruments[inst.ticker] = inst
            bars = pd.read_sql(select(PriceBar.ticker, PriceBar.date, PriceBar.open, PriceBar.high, PriceBar.low,
                                      PriceBar.close, PriceBar.volume, PriceBar.value, PriceBar.foreign_net), db.get_bind())
            if not bars.empty:
                bars["date"] = pd.to_datetime(bars["date"]).dt.date
                for t, g in bars.groupby("ticker"):
                    st.raw[t] = g.drop(columns=["ticker"]).sort_values("date").reset_index(drop=True)
                st.as_of = max(df["date"].iloc[-1] for df in st.raw.values())
            for f in db.scalars(select(Fundamental)).all():
                st.fundamentals.setdefault(f.ticker, []).append({"period": f.period, "published_at": f.published_at, "data": f.data})
            for t in st.fundamentals:
                st.fundamentals[t].sort(key=lambda x: x["period"])
            st.loaded_at = datetime.utcnow()
            self.state = st

    # ------------------------------------------------------------ truy cập
    @property
    def as_of(self) -> date | None:
        return self.state.as_of

    def meta(self) -> dict:
        p = get_provider().meta()
        return {"source": p.name, "mode": p.mode, "description": p.description,
                "as_of": self.state.as_of.isoformat() if self.state.as_of else None,
                "loaded_at": self.state.loaded_at.isoformat() if self.state.loaded_at else None,
                "is_demo": p.mode == "DEMO", "error": self.error, "empty": not self.state.raw}

    def tickers(self, include_index: bool = False) -> list[str]:
        return [t for t, i in self.state.instruments.items() if include_index or not i.is_index]

    def stocks(self) -> list[Instrument]:
        return [i for i in self.state.instruments.values() if not i.is_index]

    def indices(self) -> list[Instrument]:
        return [i for i in self.state.instruments.values() if i.is_index]

    def instrument(self, ticker: str) -> Instrument | None:
        return self.state.instruments.get(ticker.upper())

    def sectors(self) -> dict[str, list[str]]:
        out: dict[str, list[str]] = {}
        for i in self.stocks():
            out.setdefault(i.sector, []).append(i.ticker)
        return out

    def raw(self, ticker: str) -> pd.DataFrame | None:
        return self.state.raw.get(ticker.upper())

    def df(self, ticker: str) -> pd.DataFrame | None:
        """DataFrame đã gắn chỉ báo (tính lười, cache)."""
        t = ticker.upper()
        with self._lock:
            if t in self.state.enriched:
                return self.state.enriched[t]
            raw = self.state.raw.get(t)
            if raw is None or raw.empty:
                return None
            e = enrich(raw)
            self.state.enriched[t] = e
            return e

    def fundamentals(self, ticker: str) -> list[dict]:
        return self.state.fundamentals.get(ticker.upper(), [])

    def latest_fund(self, ticker: str) -> dict:
        f = self.fundamentals(ticker)
        return f[-1]["data"] if f else {}

    def ttm(self, ticker: str) -> dict:
        """Số liệu 4 quý gần nhất (TTM)."""
        f = self.fundamentals(ticker)
        if not f:
            return {}
        last4 = [x["data"] for x in f[-4:]]
        out = {}
        for k in ("revenue", "net_profit", "eps", "operating_cash_flow", "free_cash_flow", "dividend_per_share"):
            vals = [d.get(k) for d in last4 if d.get(k) is not None]
            out[k] = sum(vals) if vals else None
        cur = last4[-1]
        out.update({k: cur.get(k) for k in ("equity", "total_assets", "roe", "roa", "roic", "debt_to_equity", "current_ratio",
                                           "net_margin", "gross_margin", "shares_outstanding", "yoy_profit_growth",
                                           "yoy_revenue_growth", "nim", "npl_ratio", "casa", "is_bank", "shareholders", "dividend_history")})
        # tăng trưởng LN TTM so với TTM trước
        if len(f) >= 8:
            prev4 = sum(x["data"].get("net_profit", 0) or 0 for x in f[-8:-4])
            out["ttm_profit_growth"] = (out["net_profit"] / prev4 - 1) if prev4 else None
        else:
            out["ttm_profit_growth"] = cur.get("yoy_profit_growth")
        return out

    def market_cap(self, ticker: str) -> float:
        inst = self.instrument(ticker)
        df = self.raw(ticker)
        if inst is None or df is None or df.empty:
            return 0.0
        return float(inst.shares_outstanding * df["close"].iloc[-1])

    # ------------------------------------------------------------ kết quả phân tích
    def set_analysis(self, key: str, value: Any) -> None:
        with self._lock:
            self.state.analysis[key] = value

    def get_analysis(self, key: str, default: Any = None) -> Any:
        return self.state.analysis.get(key, default)

    def invalidate(self) -> None:
        with self._lock:
            self.state.enriched.clear()
            self.state.analysis.clear()


store = MarketStore()
