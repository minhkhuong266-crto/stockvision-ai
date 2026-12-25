"""Data Provider Adapter: giao diện chung để thay nhà cung cấp dữ liệu mà không sửa phần còn lại."""
from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import date, datetime

import pandas as pd


@dataclass
class InstrumentInfo:
    ticker: str
    name: str
    exchange: str
    sector: str
    shares_outstanding: float = 0.0
    is_index: bool = False


@dataclass
class NewsRecord:
    title: str
    summary: str
    source: str
    published_at: datetime
    url: str | None = None
    tickers: list[str] = field(default_factory=list)
    sectors: list[str] = field(default_factory=list)
    category: str = "doanh_nghiep"


@dataclass
class ProviderMeta:
    name: str
    mode: str  # "DEMO" | "REAL"
    description: str
    as_of: datetime


class DataProvider(ABC):
    """Mọi hàm trả DataFrame cột chuẩn: date, open, high, low, close, volume, value, foreign_net."""

    name: str = "base"
    mode: str = "DEMO"

    @abstractmethod
    def list_instruments(self) -> list[InstrumentInfo]: ...

    @abstractmethod
    def get_daily_bars(self, ticker: str, start: date, end: date) -> pd.DataFrame: ...

    @abstractmethod
    def get_intraday(self, ticker: str, session_date: date) -> pd.DataFrame:
        """Nến 1 phút của phiên gần nhất: cột time, open, high, low, close, volume."""

    @abstractmethod
    def get_fundamentals(self, ticker: str) -> list[dict]:
        """Danh sách kỳ báo cáo: {period, published_at, data{...}}."""

    @abstractmethod
    def get_news(self, since: datetime | None = None) -> list[NewsRecord]: ...

    def meta(self) -> ProviderMeta:
        return ProviderMeta(name=self.name, mode=self.mode, description="", as_of=datetime.utcnow())

    def supports_realtime(self) -> bool:
        return False
