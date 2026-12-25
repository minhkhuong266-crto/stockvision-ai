"""Adapter dữ liệu thật qua thư viện `vnstock` thế hệ 6 (vnstock >= 6, vnstock-oapi).

Cách hoạt động của vnstock 6 (khác hẳn bản 3.x/5.x):
- Không còn nguồn công khai không cần khóa. Mỗi lời gọi phải chỉ định một nguồn (ssi | dnse | tcbs | fhsc) và máy phải
  có khóa Open API của nguồn đó. Khóa được vnstock-oapi đọc theo thứ tự: biến môi trường → tệp .env ở thư mục đang chạy
  → Keyring của hệ điều hành (`vnstock keys set <nguồn>`).
- Adapter này đọc thêm tệp backend/.env và nạp các biến *_API_KEY / *_API_SECRET vào môi trường để người dùng chỉ cần
  điền khóa vào một chỗ.
- Giá nến trả về ở đơn vị nghìn đồng (chỉ số: điểm); adapter quy về đồng cho cổ phiếu.
- Báo cáo tài chính chỉ có ở nguồn fhsc; nếu người dùng chỉ có khóa nguồn khác, phần cơ bản sẽ trống và được ghi cảnh báo.
- Tin tức: vnstock 6 không cung cấp luồng tin trong lớp Market, nên adapter trả danh sách rỗng (trang Tin tức báo "chưa có nguồn").
- Lỗi khóa/nguồn được ném lên rõ ràng; hệ thống không bao giờ rơi về dữ liệu mô phỏng một cách âm thầm.

Người dùng tự chịu trách nhiệm tuân thủ điều khoản của nguồn dữ liệu và giấy phép vnstock.
"""
from __future__ import annotations

import logging
import os
from datetime import date, datetime, timedelta
from pathlib import Path

import pandas as pd

from .base import DataProvider, InstrumentInfo, NewsRecord, ProviderMeta
from .universe import DEMO_UNIVERSE, DEMO_INDICES

log = logging.getLogger("stockvision.vnstock")

# Khóa theo tài liệu vnstock: https://vnstocks.com/docs/vnstock/v6/cai-dat
KEY_VARS = {
    "ssi": ["SSI_API_KEY", "SSI_API_SECRET"],
    "dnse": ["DNSE_API_KEY", "DNSE_API_SECRET"],
    "tcbs": ["TCBS_API_KEY"],
    "fhsc": ["FHSC_API_KEY"],
    "fmp": ["FMP_API_KEY"],
}


def _load_env_keys() -> None:
    """Nạp *_API_KEY / *_API_SECRET từ backend/.env vào os.environ (không ghi đè biến đã có)."""
    env_path = Path(__file__).resolve().parents[2] / ".env"
    if not env_path.exists():
        return
    try:
        from dotenv import dotenv_values  # đi kèm pydantic-settings
        for k, v in dotenv_values(env_path).items():
            if v and (k.endswith("_API_KEY") or k.endswith("_API_SECRET")):
                os.environ.setdefault(k, v)
    except Exception as exc:  # pragma: no cover
        log.warning("Không đọc được khóa từ %s: %s", env_path, exc)


def _to_date_series(s: pd.Series) -> pd.Series:
    t = pd.to_datetime(s)
    try:
        if getattr(t.dt, "tz", None) is not None:
            t = t.dt.tz_convert("Asia/Ho_Chi_Minh").dt.tz_localize(None)
    except Exception:
        pass
    return t


class VnstockProvider(DataProvider):
    name = "vnstock"
    mode = "REAL"

    # Mã chỉ số nội bộ -> mã dùng với vnstock
    INDEX_MAP = {"VNINDEX": "VNINDEX", "VN30": "VN30", "HNXINDEX": "HNXINDEX", "UPCOM": "UPCOMINDEX",
                 "VN100": "VN100", "VNMID": "VNMID", "VNSML": "VNSML"}
    FUTURES = {"VN30F1M"}

    def __init__(self, source: str | None = None, fundamental_source: str | None = None, universe: list[str] | None = None):
        try:
            import vnstock  # type: ignore
            from vnstock import Market, Fundamental  # type: ignore
        except Exception as exc:  # pragma: no cover - phụ thuộc môi trường
            raise RuntimeError(
                "Chưa cài vnstock thế hệ 6. Chạy: pip install -U --extra-index-url https://vnstocks.com/api/packages "
                "\"vnstock>=6.0.0,<7\" \"vnstock-oapi>=0.1.0,<1\"") from exc
        from ..config import get_settings
        s = get_settings()
        _load_env_keys()
        self._source = (source or s.vnstock_source or "ssi").lower()
        self._fund_source = (fundamental_source or s.vnstock_fundamental_source or "fhsc").lower()
        missing = [v for v in KEY_VARS.get(self._source, []) if not os.environ.get(v)]
        if missing:
            # Có thể khóa nằm trong Keyring; chỉ cảnh báo, lỗi thật sẽ được nguồn báo khi gọi.
            log.warning("Chưa thấy biến %s trong môi trường/backend/.env cho nguồn %s. Nếu đã lưu bằng `vnstock keys set %s` thì bỏ qua.",
                        ", ".join(missing), self._source, self._source)
        self._vn = vnstock
        self._market = Market(self._source)
        self._fund = Fundamental(self._fund_source)
        self._universe = universe or [r[0] for r in DEMO_UNIVERSE]
        self._meta = {r[0]: r for r in DEMO_UNIVERSE}
        self._last_fetch = datetime.utcnow()
        self._warned_fund = False

    # ------------------------------------------------------------------ danh mục
    def list_instruments(self) -> list[InstrumentInfo]:
        items = []
        for t in self._universe:
            r = self._meta.get(t)
            if r:
                items.append(InstrumentInfo(t, r[1], r[2], r[3], r[4] * 1e6))
            else:
                items.append(InstrumentInfo(t, t, "HOSE", "Khác", 0))
        items += [InstrumentInfo(c, n, "INDEX", "Chỉ số", 0, True) for c, n, _ in DEMO_INDICES]
        return items

    # ------------------------------------------------------------------ giá
    def _asset(self, ticker: str):
        t = ticker.upper()
        if t in self.INDEX_MAP:
            return self._market.index(self.INDEX_MAP[t]), "index"
        if t in self.FUTURES:
            return self._market.futures(t), "futures"
        return self._market.equity(t), "equity"

    def _ohlcv(self, ticker: str, start: date, end: date, interval: str = "1D") -> tuple[pd.DataFrame, str]:
        asset, kind = self._asset(ticker)
        df = asset.ohlcv(start=start.isoformat(), end=end.isoformat(), interval=interval)
        self._last_fetch = datetime.utcnow()
        if df is None or len(df) == 0:
            return pd.DataFrame(), kind
        df = df.rename(columns={"time": "date"})
        if "date" not in df.columns:
            df = df.reset_index().rename(columns={df.index.name or "index": "date"})
        df["date"] = _to_date_series(df["date"])
        return df, kind

    def get_daily_bars(self, ticker: str, start: date, end: date) -> pd.DataFrame:
        df, kind = self._ohlcv(ticker, start, end, "1D")
        if df.empty:
            return df
        mult = 1.0 if kind == "index" else 1000.0  # cổ phiếu/phái sinh: nghìn đồng -> đồng; chỉ số: điểm
        out = pd.DataFrame({
            "date": df["date"].dt.date,
            "open": df["open"].astype(float) * mult,
            "high": df["high"].astype(float) * mult,
            "low": df["low"].astype(float) * mult,
            "close": df["close"].astype(float) * mult,
            "volume": df["volume"].astype(float),
        })
        out["value"] = out["volume"] * out["close"]
        out["foreign_net"] = 0.0
        if kind == "equity":
            out = self._attach_foreign(ticker, start, end, out)
        return out

    def _attach_foreign(self, ticker: str, start: date, end: date, out: pd.DataFrame) -> pd.DataFrame:
        """Khối ngoại ròng theo ngày (giá trị, đồng) nếu nguồn hỗ trợ (dnse, fhsc, ssi)."""
        try:
            ff = self._market.equity(ticker.upper()).foreign_flow(start=start.isoformat(), end=end.isoformat(), interval="1D")
        except Exception as exc:
            log.debug("Khối ngoại %s không có: %s", ticker, exc)
            return out
        if ff is None or len(ff) == 0:
            return out
        col = next((c for c in ("net_val", "foreign_net_value", "net_value") if c in ff.columns), None)
        if col is None:
            return out
        ff = ff.rename(columns={"time": "date"})
        ff["date"] = _to_date_series(ff["date"]).dt.date
        m = out.merge(ff[["date", col]], on="date", how="left")
        out["foreign_net"] = m[col].fillna(0.0).astype(float).values
        return out

    def get_intraday(self, ticker: str, session_date: date) -> pd.DataFrame:
        df, kind = self._ohlcv(ticker, session_date, session_date + timedelta(days=1), "1m")
        if df.empty:
            return pd.DataFrame(columns=["time", "open", "high", "low", "close", "volume"])
        mult = 1.0 if kind == "index" else 1000.0
        return pd.DataFrame({"time": df["date"], "open": df["open"].astype(float) * mult, "high": df["high"].astype(float) * mult,
                             "low": df["low"].astype(float) * mult, "close": df["close"].astype(float) * mult,
                             "volume": df["volume"].astype(float)})

    # ------------------------------------------------------------------ cơ bản
    RATIO_MAP = {"pe": "pe", "pb": "pb", "roe": "roe", "roa": "roa", "eps": "eps", "bvps": "bvps",
                 "net_margin": "net_margin", "gross_margin": "gross_margin", "debt_to_equity": "debt_to_equity",
                 "dividend_yield": "dividend_yield", "current_ratio": "current_ratio", "revenue": "revenue",
                 "net_profit": "net_profit", "nim": "nim", "npl": "npl", "cir": "cir", "ldr": "ldr", "casa": "casa"}

    def get_fundamentals(self, ticker: str) -> list[dict]:
        """Chỉ số tài chính theo quý từ Fundamental(...).ratio() (nguồn fhsc). Thiếu khóa fhsc -> [] kèm cảnh báo một lần."""
        try:
            ratio = self._fund.equity(ticker.upper()).ratio(period="quarter")
        except Exception as exc:
            if not self._warned_fund:
                self._warned_fund = True
                log.warning("Không lấy được BCTC từ nguồn %s (%s). Tab Cơ bản/Định giá sẽ thiếu số liệu cho tới khi có khóa fhsc.",
                            self._fund_source, str(exc)[:200])
            raise RuntimeError(f"BCTC cần khóa nguồn {self._fund_source}: {str(exc)[:160]}") from exc
        if ratio is None or len(ratio) == 0:
            return []
        self._last_fetch = datetime.utcnow()
        cols = {c.lower(): c for c in ratio.columns}
        out = []
        for _, row in ratio.iterrows():
            year = row.get(cols.get("year", "year"))
            q = row.get(cols.get("quarter", "quarter"))
            if pd.isna(year) or pd.isna(q):
                continue
            period = f"{int(year)}Q{int(q)}"
            data = {}
            for src, dst in self.RATIO_MAP.items():
                c = cols.get(src)
                if c is not None and not pd.isna(row[c]):
                    data[dst] = float(row[c])
            # Các cột còn lại giữ nguyên tên để tab Cơ bản hiển thị được
            for c in ratio.columns:
                lc = c.lower()
                if lc not in ("year", "quarter") and lc not in self.RATIO_MAP and isinstance(row[c], (int, float)) and not pd.isna(row[c]):
                    data.setdefault(lc, float(row[c]))
            out.append({"period": period, "published_at": date.today(), "data": data})
        out.sort(key=lambda x: x["period"])
        return out[-12:]

    # ------------------------------------------------------------------ tin tức
    def get_news(self, since: datetime | None = None) -> list[NewsRecord]:
        # vnstock 6 không có luồng tin tức trong lớp Market/Reference. Khi có nguồn tin (RSS, API báo chí) hãy cài vào đây.
        return []

    def meta(self) -> ProviderMeta:
        return ProviderMeta(name="vnstock", mode="REAL",
                            description=f"Dữ liệu thật qua vnstock 6 (giá: nguồn {self._source}; BCTC: nguồn {self._fund_source}).",
                            as_of=self._last_fetch)
