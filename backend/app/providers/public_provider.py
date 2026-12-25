"""Adapter dữ liệu thật từ các nguồn công khai – không cần khóa, không cần đăng ký.

Nguồn (đều là địa chỉ mà chính trang web của họ gọi, KHÔNG phải API có tài liệu hay cam kết):
- Giá nến ngày và nến phút của cổ phiếu, chỉ số, phái sinh: biểu đồ DNSE Entrade (`services.entrade.com.vn/chart-api`).
- Giao dịch khối ngoại theo phiên, báo cáo tài chính theo quý, số cổ phiếu lưu hành, tin doanh nghiệp: CafeF
  (`cafef.vn/du-lieu/Ajax/PageNew`).

Hệ quả cần biết:
- Nguồn có thể đổi định dạng hoặc chặn truy cập bất cứ lúc nào. Khi đó adapter ném lỗi rõ ràng; hệ thống giữ dữ liệu cũ
  và không bao giờ rơi về dữ liệu mô phỏng một cách âm thầm.
- Không nguồn nào ở đây công bố điều khoản cho phép phát lại dữ liệu cho người khác → chỉ nên dùng cho cá nhân.
- Adapter gọi thưa (nghỉ giữa các lần gọi, thử lại có giãn cách, tạm ngừng gọi một máy chủ khi nó lỗi liên tiếp)
  và dùng tên máy khách mặc định của thư viện, không giả làm trình duyệt.

Đơn vị: nguồn trả giá cổ phiếu theo nghìn đồng → quy về đồng; chỉ số và phái sinh theo điểm. Báo cáo tài chính CafeF
theo nghìn đồng → quy về đồng.
"""
from __future__ import annotations

import logging
import re
import time
from datetime import date, datetime, time as dtime, timedelta, timezone
from typing import Any, Callable
from urllib.parse import urlsplit

import httpx
import pandas as pd

from .base import DataProvider, InstrumentInfo, NewsRecord, ProviderMeta
from .universe import DEMO_INDICES, DEMO_UNIVERSE

log = logging.getLogger("stockvision.public")
# httpx ghi một dòng INFO cho mỗi lượt gọi (khoảng 440 dòng mỗi lần đồng bộ) -> chỉ giữ cảnh báo, để nhật ký máy chủ còn đọc được.
logging.getLogger("httpx").setLevel(logging.WARNING)

VN_TZ = timezone(timedelta(hours=7))
ENTRADE = "https://services.entrade.com.vn/chart-api/v2/ohlcs"
CAFEF = "https://cafef.vn/du-lieu/Ajax/PageNew"
CAFEF_SITE = "https://cafef.vn"
SESSION_CLOSED = dtime(15, 0)  # trước giờ này nến của hôm nay chưa chốt
BAR_COLUMNS = ["date", "open", "high", "low", "close", "volume", "value", "foreign_net"]

# Mã chỉ số trong ứng dụng -> (nhóm, mã) trên biểu đồ Entrade. VNMID/VNSML nguồn này không có nên không liệt kê.
INDEX_MAP = {
    "VNINDEX": ("index", "VNINDEX"), "VN30": ("index", "VN30"), "HNXINDEX": ("index", "HNX"),
    "UPCOM": ("index", "UPCOM"), "VN100": ("index", "VN100"), "VN30F1M": ("derivative", "VN30F1M"),
}
EXCHANGE_CODES = {1: "HOSE", 2: "HNX", 9: "UPCOM"}  # trường CenterId của CafeF

# Giá trị giao dịch của chỉ số: biểu đồ Entrade chỉ có khối lượng (khối lượng × điểm số không phải là tiền). Số thật – khớp lệnh
# + thỏa thuận theo phiên – lấy từ lịch sử giá của CafeF (khoảng một năm gần nhất). Phiên CafeF không có số (cũ hơn, bị trống,
# chưa cập nhật) được ước lượng = khối lượng × điểm chỉ số × hệ số; hệ số là trung vị trên các phiên có số thật, và khi
# CafeF không trả lời thì dùng hệ số đo ngày 24/12/2026 bên dưới để chuỗi không đổi thang đo.
INDEX_HISTORY = {"VNINDEX": "VNINDEX", "VN30": "VN30INDEX", "HNXINDEX": "HNX-INDEX", "UPCOM": "UPCOM-INDEX", "VN100": "VN100-INDEX"}
INDEX_VALUE_FACTOR = {"VNINDEX": 12.1, "VN30": 15.6, "HNXINDEX": 57.7, "UPCOM": 154.0, "VN100": 12.7}
FUTURES_MULTIPLIER = 100_000.0  # hợp đồng tương lai VN30: 100.000 đồng cho mỗi điểm chỉ số


class SourceError(RuntimeError):
    """Nguồn công khai không trả được dữ liệu (mạng, bị chặn, đổi định dạng)."""


class _Http:
    """GET JSON có nghỉ giữa các lần gọi, thử lại, và ngắt mạch theo từng máy chủ."""

    def __init__(self, client: httpx.Client | None = None, pause: float = 0.12, retries: int = 2,
                 cooldown: float = 90.0, sleep: Callable[[float], None] = time.sleep):
        self.client = client or httpx.Client(timeout=httpx.Timeout(20.0, connect=8.0), follow_redirects=True)
        self.pause, self.retries, self.cooldown, self._sleep = pause, retries, cooldown, sleep
        self._last: dict[str, float] = {}
        self._down: dict[str, tuple[float, str]] = {}
        self.calls = 0

    def get_json(self, url: str, params: dict[str, Any]) -> Any:
        host = urlsplit(url).netloc
        down = self._down.get(host)
        if down and time.monotonic() < down[0]:
            raise SourceError(f"{host} đang lỗi nên tạm ngừng gọi ({down[1]})")
        reason = ""
        for attempt in range(self.retries + 1):
            wait = self.pause - (time.monotonic() - self._last.get(host, 0.0))
            if wait > 0:
                self._sleep(wait)
            self._last[host] = time.monotonic()
            self.calls += 1
            try:
                r = self.client.get(url, params=params)
            except httpx.HTTPError as exc:
                reason = f"lỗi mạng {type(exc).__name__}"
            else:
                if r.status_code == 200:
                    try:
                        return r.json()
                    except ValueError as exc:
                        raise SourceError(f"{host} trả về nội dung không phải JSON – có thể nguồn đã đổi định dạng") from exc
                if r.status_code in (401, 403):
                    reason = f"từ chối truy cập (mã {r.status_code})"
                    break  # bị chặn: thử lại ngay không có ích
                if r.status_code not in (429, 500, 502, 503, 504):
                    raise SourceError(f"{host} trả mã {r.status_code} cho {urlsplit(url).path}")
                reason = f"mã {r.status_code}"
            if attempt < self.retries:
                self._sleep(0.8 * (attempt + 1))
        self._down[host] = (time.monotonic() + self.cooldown, reason)
        raise SourceError(f"{host} không trả được dữ liệu: {reason}")


def _ms_date(text: Any) -> datetime | None:
    """'/Date(1798045200000)/' -> thời điểm theo giờ Việt Nam (không kèm múi giờ)."""
    m = re.search(r"-?\d+", str(text or ""))
    return datetime.fromtimestamp(int(m.group()) / 1000, VN_TZ).replace(tzinfo=None) if m else None


def _num(text: Any) -> float | None:
    """'1,885,727,648' hoặc '5.48' -> số; rỗng hoặc không phải số -> None."""
    try:
        return float(str(text).replace(",", "").strip())
    except (TypeError, ValueError):
        return None


def _quarter_end(year: int, quarter: int) -> date:
    return date(year + (quarter == 4), quarter % 4 * 3 + 1, 1) - timedelta(days=1)


class PublicProvider(DataProvider):
    name = "public"
    mode = "REAL"

    def __init__(self, universe: list[str] | None = None, http: _Http | None = None, now: Callable[[], datetime] | None = None):
        self._http = http or _Http()
        self._now = now or (lambda: datetime.now(VN_TZ).replace(tzinfo=None))  # giờ Việt Nam
        self._meta = {r[0]: r for r in DEMO_UNIVERSE}
        self._universe = universe or [r[0] for r in DEMO_UNIVERSE]
        self._overview_cache: dict[str, tuple[float, dict]] = {}
        self._exchange_cache: dict[str, str] = {}
        self._last_fetch = datetime.utcnow()
        self._warned: set[str] = set()

    # ------------------------------------------------------------------ tiện ích
    def _warn_once(self, key: str, message: str) -> None:
        if key not in self._warned:
            self._warned.add(key)
            log.warning(message)

    def _get(self, url: str, params: dict[str, Any]) -> Any:
        data = self._http.get_json(url, params)
        self._last_fetch = datetime.utcnow()
        return data

    # ------------------------------------------------------------------ danh mục
    def _overview(self, symbol: str) -> dict:
        """Số cổ phiếu lưu hành, EPS, giá trị sổ sách... từ CafeF. Lỗi -> {} (dùng số tĩnh trong danh mục). Nhớ 6 giờ."""
        hit = self._overview_cache.get(symbol)
        if hit and time.monotonic() - hit[0] < 6 * 3600:
            return hit[1]
        out: dict = {}
        try:
            rows = (self._get(f"{CAFEF}/ChiSoTaiChinh.ashx", {"Symbol": symbol}) or {}).get("Data") or []
            raw = {str(r.get("Code")): r.get("Value") for r in rows if isinstance(r, dict)}
            shares = _num(raw.get("KlcpLuuHanh"))
            if shares and shares > 0:
                out["shares"] = shares
            for src, dst, mult in (("EPScoBan", "eps_ttm", 1000.0), ("GiaTriSoSach", "bvps", 1000.0), ("VonHoaThiTruong", "market_cap", 1e9)):
                v = _num(raw.get(src))
                if v is not None:
                    out[dst] = v * mult
        except SourceError as exc:
            self._warn_once("overview", f"Không lấy được số cổ phiếu lưu hành từ CafeF ({exc}); dùng số tĩnh trong danh mục.")
            return {}
        self._overview_cache[symbol] = (time.monotonic(), out)
        return out

    def _exchange(self, symbol: str, fallback: str) -> str:
        """Sàn niêm yết hiện tại theo CafeF (mã chuyển sàn thì biên độ giá đổi theo). Lỗi -> dùng sàn ghi trong danh mục."""
        if symbol in self._exchange_cache:
            return self._exchange_cache[symbol]
        try:
            center = ((self._get(f"{CAFEF}/CompanyIntro.ashx", {"Symbol": symbol}) or {}).get("Data") or {}).get("CenterId")
        except SourceError as exc:
            self._warn_once("exchange", f"Không lấy được sàn niêm yết từ CafeF ({exc}); dùng sàn ghi trong danh mục.")
            return fallback
        exchange = EXCHANGE_CODES.get(center)
        if exchange is None:
            return fallback
        self._exchange_cache[symbol] = exchange
        return exchange

    def list_instruments(self) -> list[InstrumentInfo]:
        items = []
        for t in self._universe:
            r = self._meta.get(t)
            static = (r[4] * 1e6) if r else 0.0
            shares = self._overview(t).get("shares") or static
            exchange = self._exchange(t, r[2] if r else "HOSE")
            items.append(InstrumentInfo(t, r[1], exchange, r[3], shares) if r else InstrumentInfo(t, t, exchange, "Khác", shares))
        items += [InstrumentInfo(c, n, "INDEX", "Chỉ số", 0, True) for c, n, _ in DEMO_INDICES if c in INDEX_MAP]
        return items

    # ------------------------------------------------------------------ giá
    def _chart(self, ticker: str, start: datetime, end: datetime, resolution: str) -> tuple[pd.DataFrame, str]:
        """Nến thô từ Entrade: cột ts (giờ Việt Nam), open, high, low, close, volume. Trả kèm nhóm tài sản."""
        t = ticker.upper()
        kind, symbol = INDEX_MAP.get(t, ("stock", t))
        data = self._get(f"{ENTRADE}/{kind}", {"from": int(start.replace(tzinfo=VN_TZ).timestamp()),
                                               "to": int(end.replace(tzinfo=VN_TZ).timestamp()), "symbol": symbol, "resolution": resolution})
        if not isinstance(data, dict) or not all(k in data for k in ("t", "o", "h", "l", "c", "v")):
            raise SourceError(f"Entrade trả về cấu trúc lạ cho {t} – có thể nguồn đã đổi định dạng")
        df = pd.DataFrame({"ts": [datetime.fromtimestamp(x, VN_TZ).replace(tzinfo=None) for x in data["t"]],
                           "open": data["o"], "high": data["h"], "low": data["l"], "close": data["c"], "volume": data["v"]})
        df = df.dropna(subset=["close"]).astype({c: float for c in ("open", "high", "low", "close", "volume")})
        return df, kind

    def get_daily_bars(self, ticker: str, start: date, end: date) -> pd.DataFrame:
        now = self._now()
        # Nến của hôm nay chỉ dùng khi phiên đã đóng: bước đồng bộ chỉ tải ngày còn thiếu, nên một nến dở dang sẽ không bao giờ được sửa lại.
        last_usable = now.date() if now.time() >= SESSION_CLOSED else now.date() - timedelta(days=1)
        end = min(end, last_usable)
        if start > end:
            return pd.DataFrame(columns=BAR_COLUMNS)  # chưa thể có nến mới -> không gọi nguồn
        df, kind = self._chart(ticker, datetime.combine(start, dtime.min), datetime.combine(end, dtime(23, 59, 59)), "1D")
        if df.empty:
            return pd.DataFrame(columns=BAR_COLUMNS)
        df["date"] = df["ts"].dt.date
        df = df.drop_duplicates(subset=["date"], keep="last").sort_values("date")
        if kind == "index":
            # Chỉ số: phiên không có số liệu (sàn ngừng giao dịch, nguồn chưa cập nhật) được nguồn chèn bằng một nến phẳng không khối lượng.
            df = df[~((df["volume"] == 0) & (df["open"] == df["close"]) & (df["high"] == df["low"]))]
        df = df[(df["date"] >= start) & (df["date"] <= end)]
        if df.empty:
            return pd.DataFrame(columns=BAR_COLUMNS)
        mult = 1000.0 if kind == "stock" else 1.0
        out = pd.DataFrame({"date": df["date"].values, "open": df["open"].values * mult, "high": df["high"].values * mult,
                            "low": df["low"].values * mult, "close": df["close"].values * mult, "volume": df["volume"].values})
        out["value"] = out["volume"] * out["close"]   # cổ phiếu: xấp xỉ giá trị khớp lệnh (nguồn giá không cho giá trị giao dịch)
        out["foreign_net"] = 0.0
        if kind == "stock":
            out = self._attach_foreign(ticker.upper(), start, end, out)
        elif kind == "derivative":
            out["value"] = out["volume"] * out["close"] * FUTURES_MULTIPLIER
        else:
            known, factor = self._index_values(ticker.upper(), int((end - start).days * 5 / 7) + 10)
            out["value"] = [known.get(d) or v * c * factor for d, v, c in zip(out["date"], out["volume"], out["close"])]
        return out

    def _index_values(self, ticker: str, sessions: int) -> tuple[dict[date, float], float]:
        """Giá trị giao dịch thật theo phiên của một chỉ số (đồng) từ CafeF, kèm hệ số để ước lượng những phiên không có số."""
        factor = INDEX_VALUE_FACTOR.get(ticker, 0.0)
        symbol = INDEX_HISTORY.get(ticker)
        if not symbol:
            return {}, factor
        try:
            data = self._get(f"{CAFEF}/DataHistory/PriceHistory.ashx", {"Symbol": symbol, "StartDate": "", "EndDate": "", "PageIndex": 1,
                                                                         "PageSize": min(1000, max(60, sessions))})
            rows = ((data or {}).get("Data") or {}).get("Data") or []
        except SourceError as exc:
            self._warn_once("index_value", f"Không lấy được giá trị giao dịch của chỉ số từ CafeF ({exc}); dùng số ước lượng từ khối lượng.")
            return {}, factor
        known: dict[date, float] = {}
        ratios: list[float] = []
        for r in rows:
            if not isinstance(r, dict):
                continue
            try:
                day = datetime.strptime(str(r.get("Ngay")), "%d/%m/%Y").date()
            except ValueError:
                continue
            matched = _num(r.get("GiaTriKhopLenh")) or 0.0   # tỷ đồng; 0 = nguồn để trống phiên này
            if matched <= 0:
                continue
            known[day] = (matched + (_num(r.get("GtThoaThuan")) or 0.0)) * 1e9
            volume = (_num(r.get("KhoiLuongKhopLenh")) or 0.0) + (_num(r.get("KLThoaThuan")) or 0.0)
            close = _num(r.get("GiaDongCua")) or 0.0
            if volume > 0 and close > 0:
                ratios.append(known[day] / (volume * close))
        if len(ratios) >= 5:
            factor = float(pd.Series(ratios).median())
        return known, factor

    def _attach_foreign(self, symbol: str, start: date, end: date, out: pd.DataFrame) -> pd.DataFrame:
        """Giá trị mua ròng của khối ngoại theo phiên (đồng) từ CafeF. Lỗi -> giữ 0 và cảnh báo một lần."""
        sessions = int((end - start).days * 5 / 7) + 10
        try:
            data = self._get(f"{CAFEF}/GetDataNDTNN.ashx", {"Symbol": symbol, "PageIndex": 1, "PageSize": min(1000, max(30, sessions))})
            rows = ((data or {}).get("Data") or {}).get("Data") or []
        except SourceError as exc:
            self._warn_once("foreign", f"Không lấy được khối ngoại từ CafeF ({exc}); cột khối ngoại để 0.")
            return out
        net: dict[date, float] = {}
        for r in rows:
            d = _ms_date(r.get("TradeDate")) if isinstance(r, dict) else None
            v = _num(r.get("NetValue")) if d else None
            if d and v is not None:
                net[d.date()] = v
        if net:
            out["foreign_net"] = [float(net.get(d, 0.0)) for d in out["date"]]
        return out

    def get_intraday(self, ticker: str, session_date: date) -> pd.DataFrame:
        df, kind = self._chart(ticker, datetime.combine(session_date, dtime.min), datetime.combine(session_date, dtime(23, 59, 59)), "1")
        if df.empty:
            return pd.DataFrame(columns=["time", "open", "high", "low", "close", "volume"])
        mult = 1000.0 if kind == "stock" else 1.0
        df = df[df["ts"].dt.date == session_date]
        return pd.DataFrame({"time": df["ts"].values, "open": df["open"].values * mult, "high": df["high"].values * mult,
                             "low": df["low"].values * mult, "close": df["close"].values * mult, "volume": df["volume"].values})

    # ------------------------------------------------------------------ cơ bản
    def _report(self, symbol: str, kind: int) -> dict[tuple[int, int], dict[str, float]]:
        """Báo cáo theo quý của CafeF: kind 1 = kết quả kinh doanh, 2 = cân đối kế toán. Số đã quy về đồng."""
        data = self._get(f"{CAFEF}/FinanceReport.ashx", {"Type": kind, "Symbol": symbol, "TotalRow": 16,
                                                         "EndDate": f"4-{self._now().year + 1}", "ReportType": "QUY", "Sort": "DESC"})
        out: dict[tuple[int, int], dict[str, float]] = {}
        for period in ((data or {}).get("Data") or {}).get("Value") or []:
            try:
                key = (int(period["Year"]), int(period["Quater"]))  # "Quater": lỗi chính tả của chính nguồn
            except (KeyError, TypeError, ValueError):
                continue
            items = {str(i.get("Code")): float(i["Value"]) * 1000.0 for i in period.get("Value") or []
                     if isinstance(i, dict) and isinstance(i.get("Value"), (int, float))}
            if items:
                out[key] = items
        return out

    def get_fundamentals(self, ticker: str) -> list[dict]:
        """12 quý gần nhất. Không có: dòng tiền hoạt động, dòng tiền tự do, cổ tức, NIM/nợ xấu của ngân hàng (nguồn không cung cấp)."""
        t = ticker.upper()
        income, balance = self._report(t, 1), self._report(t, 2)
        meta = self._meta.get(t)
        is_bank = bool(meta and meta[3] == "Ngân hàng") or any("TotalIncome" in v for v in income.values())
        shares = self._overview(t).get("shares") or ((meta[4] * 1e6) if meta else 0.0)
        today = self._now().date()

        def pick(row: dict, *codes: str) -> float | None:
            return next((row[c] for c in codes if row.get(c) is not None), None)

        base: dict[tuple[int, int], dict] = {}
        for key, inc in income.items():
            revenue = pick(inc, "DTTBHCCDV", "TotalIncome", "ThuPhiBaoHiem")
            profit = pick(inc, "NetIncome", "LNSTTNDN")
            if revenue is None or profit is None:
                continue  # thiếu doanh thu hoặc lợi nhuận thì bỏ cả kỳ, không đoán
            bal = balance.get(key, {})
            equity = pick(bal, "TotalOwnerCapital", "VonQui")
            debt = bal.get("TotalDebt")
            # "Tổng tài sản" của nguồn sai với nhiều mã (nhỏ hơn cả vốn chủ); nợ phải trả + vốn chủ thì khớp.
            assets = (debt + equity) if debt is not None and equity is not None else bal.get("TotalAsset")
            base[key] = {"revenue": revenue, "net_profit": profit, "gross": inc.get("LNGBHCCDV"), "equity": equity, "assets": assets,
                         "debt": debt, "current_assets": bal.get("ShortTermFloatingCapital"), "current_debt": bal.get("TotalShortTermDebt")}

        out = []
        for (year, quarter) in sorted(base):
            b = base[(year, quarter)]
            prior = [(year, quarter - i) if quarter - i >= 1 else (year - 1, quarter - i + 4) for i in range(1, 4)]
            ttm_profit = (b["net_profit"] + sum(base[k]["net_profit"] for k in prior)) if all(k in base for k in prior) else b["net_profit"] * 4
            ago = base.get((year - 1, quarter))

            def growth(field: str) -> float | None:
                return (b[field] / ago[field] - 1) if ago and ago[field] and ago[field] > 0 else None

            data: dict[str, Any] = {
                "revenue": b["revenue"], "net_profit": b["net_profit"],
                "gross_margin": (b["gross"] / b["revenue"]) if b["gross"] is not None and b["revenue"] else None,
                "net_margin": (b["net_profit"] / b["revenue"]) if b["revenue"] else None,
                "eps": (b["net_profit"] / shares) if shares else None,
                "equity": b["equity"], "total_assets": b["assets"],
                "roe": (ttm_profit / b["equity"]) if b["equity"] else None,
                "roa": (ttm_profit / b["assets"]) if b["assets"] else None,
                # Nguồn chỉ có tổng nợ phải trả (không tách nợ vay) -> tỷ lệ này cao hơn nợ vay/vốn chủ thật.
                "debt_to_equity": None if is_bank or b["debt"] is None or not b["equity"] else b["debt"] / b["equity"],
                "current_ratio": None if is_bank or not b["current_debt"] or b["current_assets"] is None else b["current_assets"] / b["current_debt"],
                "shares_outstanding": shares or None,
                "yoy_profit_growth": growth("net_profit"), "yoy_revenue_growth": growth("revenue"),
                "operating_cash_flow": None, "free_cash_flow": None, "dividend_per_share": None,
            }
            if is_bank:
                data["is_bank"] = True
            # Ngày công bố thật nguồn không cho -> ước lượng cuối quý + 30 ngày để backtest không nhìn trước số liệu.
            published = min(_quarter_end(year, quarter) + timedelta(days=30), today)
            out.append({"period": f"{year}Q{quarter}", "published_at": published, "data": data})
        return out[-12:]

    # ------------------------------------------------------------------ tin tức
    def get_news(self, since: datetime | None = None) -> list[NewsRecord]:
        """Tiêu đề + tóm tắt ngắn + đường dẫn về bài gốc trên CafeF, 5 tin mới nhất mỗi mã."""
        items: list[NewsRecord] = []
        seen: set[str] = set()
        for t in self._universe:
            try:
                rows = (self._get(f"{CAFEF}/News.ashx", {"Symbol": t, "NewsType": 0, "PageIndex": 1, "PageSize": 5}) or {}).get("Data") or []
            except SourceError as exc:
                self._warn_once("news", f"Không lấy được tin từ CafeF ({exc}); bỏ qua phần tin tức lần này.")
                break
            meta = self._meta.get(t)
            for r in rows:
                if not isinstance(r, dict):
                    continue
                title, link, when = str(r.get("Title") or "").strip(), str(r.get("LinkDetail") or "").strip(), _ms_date(r.get("DeployDate"))
                if not title or not when or link in seen or (since and when < since):
                    continue
                seen.add(link)
                summary = re.sub(r"\s+", " ", str(r.get("SubTitle") or "")).strip()
                items.append(NewsRecord(title=title, summary=summary[:280], source="CafeF", published_at=when,
                                        url=(CAFEF_SITE + link.split("?")[0]) if link.startswith("/") else (link or None),
                                        tickers=[t], sectors=[meta[3]] if meta else []))
        return items

    def meta(self) -> ProviderMeta:
        return ProviderMeta(name="public", mode="REAL",
                            description="Dữ liệu thật từ nguồn công khai, không chính thức (giá: DNSE Entrade; khối ngoại, báo cáo tài chính, tin: CafeF). "
                                        "Chỉ cập nhật sau khi phiên đóng cửa.",
                            as_of=self._last_fetch)
