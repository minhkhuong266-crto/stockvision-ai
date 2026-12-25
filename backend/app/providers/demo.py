"""DemoProvider: dữ liệu MÔ PHỎNG xác định (deterministic) theo seed.

Mô hình sinh dữ liệu:
    r_stock = alpha + beta * (r_market + r_sector) + e_idio
    - r_market: chuỗi chuyển chế độ Markov (tăng / giảm / đi ngang) để có chu kỳ thị trường.
    - r_sector: thành phần chu kỳ chậm riêng từng ngành (tạo luân chuyển dòng tiền ngành).
    - Khối lượng tương quan với |r| và chế độ thị trường; có sự kiện BCTC tạo gap.
    - Biên độ ±7% HOSE, ±10% HNX, ±15% UPCOM.
Chỉ số được tính theo vốn hóa từ các mã thành phần nên nhất quán với bảng giá.
Mọi kết quả gắn nhãn DEMO.
"""
from __future__ import annotations

import hashlib
import math
from datetime import date, datetime, timedelta, time

import numpy as np
import pandas as pd

from .base import DataProvider, InstrumentInfo, NewsRecord, ProviderMeta
from .universe import DEMO_UNIVERSE, DEMO_INDICES, SECTOR_GROUPS

LIMITS = {"HOSE": 0.07, "HNX": 0.10, "UPCOM": 0.15}


def _stable_int(*parts: object) -> int:
    h = hashlib.sha256("|".join(str(p) for p in parts).encode()).hexdigest()
    return int(h[:12], 16)


class DemoProvider(DataProvider):
    name = "demo"
    mode = "DEMO"

    def __init__(self, seed: int = 20261224, years: int = 3, end: date | None = None):
        self.seed = seed
        self.years = years
        self.end = end or date.today()
        self.start = self.end - timedelta(days=365 * years + 30)
        self._bars: dict[str, pd.DataFrame] = {}
        self._fund: dict[str, list[dict]] = {}
        self._news: list[NewsRecord] | None = None
        self._dates = pd.bdate_range(self.start, self.end)
        self._build()

    # ------------------------------------------------------------------ sinh dữ liệu
    def _build(self) -> None:
        rng = np.random.default_rng(self.seed)
        n = len(self._dates)

        # 1) Chế độ thị trường (Markov 3 trạng thái)
        regimes = np.zeros(n, dtype=int)  # 0 tăng, 1 giảm, 2 đi ngang
        mu = np.array([0.0009, -0.0013, 0.0001])
        sig = np.array([0.0085, 0.0140, 0.0065])
        trans = np.array([[0.985, 0.006, 0.009], [0.010, 0.980, 0.010], [0.012, 0.008, 0.980]])
        state = 0
        for i in range(n):
            regimes[i] = state
            state = rng.choice(3, p=trans[state])
        r_mkt = rng.normal(mu[regimes], sig[regimes])
        # vài cú sốc
        for _ in range(4):
            k = rng.integers(20, n - 1)
            r_mkt[k] -= rng.uniform(0.03, 0.045)
            r_mkt[k + 1] += rng.uniform(0.0, 0.02)
        self.regimes = regimes
        self.r_market = r_mkt

        # 2) Nhân tố ngành: chu kỳ chậm + AR(1)
        sector_factor: dict[str, np.ndarray] = {}
        t = np.arange(n)
        for s in SECTOR_GROUPS:
            srng = np.random.default_rng(_stable_int(self.seed, "sector", s))
            period = srng.uniform(90, 260)
            phase = srng.uniform(0, 2 * math.pi)
            amp = srng.uniform(0.0006, 0.0014)
            cyc = amp * np.sin(2 * math.pi * t / period + phase)
            ar = np.zeros(n)
            eps = srng.normal(0, 0.0035, n)
            for i in range(1, n):
                ar[i] = 0.35 * ar[i - 1] + eps[i]
            sector_factor[s] = cyc + ar
        self.sector_factor = sector_factor

        # 3) Từng cổ phiếu
        for ticker, name, exch, sector, shares_m, p0, beta in DEMO_UNIVERSE:
            trng = np.random.default_rng(_stable_int(self.seed, "stock", ticker))
            idio_sig = 0.010 + 0.006 * (beta - 0.6)
            alpha = trng.normal(0.00005, 0.00015)
            e = trng.normal(0, idio_sig, n)
            r = alpha + beta * (r_mkt + sector_factor[sector]) + e
            # sự kiện BCTC: 4 lần/năm tạo gap
            q_days = [i for i in range(n) if self._dates[i].month in (1, 4, 7, 10) and self._dates[i].day >= 18 and (
                i == 0 or self._dates[i - 1].month != self._dates[i].month or self._dates[i - 1].day < 18)]
            earn_shock = np.zeros(n)
            for i in q_days:
                earn_shock[i] = trng.normal(0, 0.03)
            r = r + earn_shock
            limit = LIMITS[exch]
            r = np.clip(r, -limit, limit)
            close = p0 * 1000 * np.cumprod(1 + r)
            # OHLC
            gap = trng.normal(0, 0.003, n)
            prev = np.concatenate([[close[0] / (1 + r[0])], close[:-1]])
            open_ = prev * (1 + gap)
            rng_pct = np.abs(trng.normal(0, idio_sig * 0.9, n)) + 0.004
            high = np.maximum(open_, close) * (1 + rng_pct * trng.uniform(0.3, 1.0, n))
            low = np.minimum(open_, close) * (1 - rng_pct * trng.uniform(0.3, 1.0, n))
            high = np.minimum(high, prev * (1 + limit))
            low = np.maximum(low, prev * (1 - limit))
            open_ = np.clip(open_, low, high)
            # Khối lượng
            turnover = trng.uniform(0.0015, 0.006)
            base_vol = shares_m * 1e6 * turnover
            regime_mult = np.where(regimes == 0, 1.25, np.where(regimes == 1, 1.05, 0.8))
            vol = base_vol * regime_mult * np.exp(1.1 * np.abs(r) / idio_sig - 0.6) * np.exp(trng.normal(0, 0.35, n))
            vol = np.where(earn_shock != 0, vol * 1.8, vol)
            # xu hướng khối lượng tăng khi ngành vào sóng
            sf = pd.Series(sector_factor[sector]).rolling(20, min_periods=1).mean().values
            vol = vol * (1 + 40 * np.clip(sf, 0, None))
            vol = np.round(vol / 100) * 100
            value = vol * (open_ + high + low + close) / 4
            # Khối ngoại: dấu theo random walk chậm
            fw = np.cumsum(trng.normal(0, 0.15, n))
            fsign = np.tanh(fw / 3)
            foreign_net = value * 0.08 * fsign * trng.uniform(0.2, 1.0, n)
            # Rounding theo bước giá
            step = np.where(close < 10000, 10, np.where(close < 50000, 50, 100))
            df = pd.DataFrame({
                "date": self._dates.date,
                "open": np.round(open_ / step) * step,
                "high": np.round(high / step) * step,
                "low": np.round(low / step) * step,
                "close": np.round(close / step) * step,
                "volume": vol,
                "value": value,
                "foreign_net": foreign_net,
            })
            df["high"] = df[["high", "open", "close"]].max(axis=1)
            df["low"] = df[["low", "open", "close"]].min(axis=1)
            self._bars[ticker] = df
            self._fund[ticker] = self._make_fundamentals(ticker, name, sector, shares_m, df)

        # 4) Chỉ số
        self._build_indices()

    def _constituents(self, rule: str) -> list[tuple[str, float]]:
        rows = []
        for ticker, name, exch, sector, shares_m, p0, beta in DEMO_UNIVERSE:
            cap = shares_m * p0
            rows.append((ticker, exch, cap))
        rows.sort(key=lambda x: -x[2])
        if rule == "all_hose":
            sel = [r for r in rows if r[1] == "HOSE"]
        elif rule == "top30":
            sel = [r for r in rows if r[1] == "HOSE"][:30]
        elif rule == "hnx":
            sel = [r for r in rows if r[1] == "HNX"]
        elif rule == "upcom":
            sel = [r for r in rows if r[1] == "UPCOM"]
        elif rule == "mid":
            hose = [r for r in rows if r[1] == "HOSE"]
            sel = hose[15:40]
        elif rule == "small":
            hose = [r for r in rows if r[1] == "HOSE"]
            sel = hose[35:]
        else:
            sel = [r for r in rows if r[1] == "HOSE"][:30]
        return [(r[0], r[2]) for r in sel]

    def _build_indices(self) -> None:
        shares = {row[0]: row[4] * 1e6 for row in DEMO_UNIVERSE}
        base_levels = {"VNINDEX": 1250.0, "VN30": 1290.0, "HNXINDEX": 230.0, "UPCOM": 92.0, "VN100": 1280.0,
                       "VNMID": 1900.0, "VNSML": 1500.0}
        vn30 = None
        for code, name, rule in DEMO_INDICES:
            if rule == "future":
                continue
            cons = self._constituents(rule)
            tick = [c[0] for c in cons]
            closes = pd.DataFrame({t: self._bars[t]["close"].values for t in tick})
            opens = pd.DataFrame({t: self._bars[t]["open"].values for t in tick})
            highs = pd.DataFrame({t: self._bars[t]["high"].values for t in tick})
            lows = pd.DataFrame({t: self._bars[t]["low"].values for t in tick})
            w = np.array([shares[t] for t in tick])
            cap_c = (closes * w).sum(axis=1)
            cap_o = (opens * w).sum(axis=1)
            cap_h = (highs * w).sum(axis=1)
            cap_l = (lows * w).sum(axis=1)
            k = base_levels[code] / cap_c.iloc[0]
            vol = sum(self._bars[t]["volume"].values for t in tick)
            val = sum(self._bars[t]["value"].values for t in tick)
            fnet = sum(self._bars[t]["foreign_net"].values for t in tick)
            o_, c_ = cap_o * k, cap_c * k
            # Biên độ chỉ số hẹp hơn tổng biên độ các mã (đỉnh/đáy các mã không xảy ra cùng lúc)
            h_ = np.maximum(o_, c_) + 0.3 * (cap_h * k - np.maximum(o_, c_))
            l_ = np.minimum(o_, c_) - 0.3 * (np.minimum(o_, c_) - cap_l * k)
            df = pd.DataFrame({"date": self._dates.date, "open": o_, "high": h_, "low": l_,
                               "close": c_, "volume": vol, "value": val, "foreign_net": fnet})
            for c in ("open", "high", "low", "close"):
                df[c] = df[c].round(2)
            self._bars[code] = df
            if code == "VN30":
                vn30 = df
        # Hợp đồng tương lai VN30F1M = VN30 + basis
        frng = np.random.default_rng(_stable_int(self.seed, "fut"))
        basis = np.cumsum(frng.normal(0, 0.4, len(self._dates)))
        basis = basis - basis.mean()
        f = vn30.copy()
        for c in ("open", "high", "low", "close"):
            f[c] = (f[c] + basis + 2.0).round(1)
        f["volume"] = np.round(frng.uniform(150000, 320000, len(f)) / 100) * 100
        f["value"] = f["volume"] * f["close"] * 100000
        f["foreign_net"] = 0.0
        self._bars["VN30F1M"] = f

    def _make_fundamentals(self, ticker: str, name: str, sector: str, shares_m: float, bars: pd.DataFrame) -> list[dict]:
        frng = np.random.default_rng(_stable_int(self.seed, "fund", ticker))
        is_bank = sector == "Ngân hàng"
        is_sec = sector == "Chứng khoán"
        is_ins = sector == "Bảo hiểm"
        shares = shares_m * 1e6
        price0 = bars["close"].iloc[0]
        # ROE mục tiêu và tăng trưởng
        roe = float(np.clip(frng.normal(0.17 if is_bank else 0.14, 0.05), 0.02, 0.35))
        growth = float(np.clip(frng.normal(0.14, 0.12), -0.25, 0.6))
        pe0 = float(np.clip(frng.normal(10 if is_bank else 14, 3), 5, 30))
        eps_annual = price0 / pe0
        np_annual = eps_annual * shares
        equity = np_annual / roe
        margin = float(np.clip(frng.normal(0.12, 0.05), 0.03, 0.35))
        revenue_annual = np_annual / margin
        div_yield = float(np.clip(frng.normal(0.02, 0.015), 0, 0.08))
        debt_eq = float(np.clip(frng.normal(0.6, 0.4), 0.0, 2.5))
        out = []
        end = bars["date"].iloc[-1]
        # 12 quý gần nhất
        quarters = []
        y, q = end.year, (end.month - 1) // 3 + 1
        # quý đã công bố gần nhất là quý trước quý hiện tại
        for _ in range(12):
            q -= 1
            if q == 0:
                q = 4
                y -= 1
            quarters.append((y, q))
        quarters.reverse()
        seasonal = [0.22, 0.24, 0.26, 0.28]
        cum = 0
        for idx, (yy, qq) in enumerate(quarters):
            g = (1 + growth) ** ((idx - 11) / 4) * (1 + frng.normal(0, 0.06))
            rev = revenue_annual * seasonal[qq - 1] * g
            m = margin * (1 + frng.normal(0, 0.12))
            npat = rev * m
            eps = npat / shares
            eq = equity * (1 + growth * 0.6) ** ((idx - 11) / 4)
            pub = date(yy + (1 if qq == 4 else 0), [4, 7, 10, 1][qq - 1], 20)
            if pub > end:
                pub = end
            cum += npat
            data = {
                "revenue": rev, "net_profit": npat, "gross_margin": None if is_bank else float(np.clip(m * 2.1, 0.05, 0.6)),
                "net_margin": m, "eps": eps, "equity": eq, "total_assets": eq * (1 + debt_eq) * (6 if is_bank else 1),
                "roe": npat * 4 / eq, "roa": npat * 4 / (eq * (1 + debt_eq) * (6 if is_bank else 1)),
                "roic": None if is_bank else npat * 4 / (eq * (1 + debt_eq * 0.6)),
                "debt_to_equity": None if is_bank else debt_eq,
                "operating_cash_flow": npat * float(frng.uniform(0.6, 1.5)),
                "free_cash_flow": npat * float(frng.uniform(0.2, 1.2)),
                "current_ratio": None if is_bank else float(np.clip(frng.normal(1.6, 0.5), 0.6, 4)),
                "inventory": None if (is_bank or is_sec or is_ins) else rev * float(frng.uniform(0.2, 0.9)),
                "receivables": rev * float(frng.uniform(0.1, 0.5)),
                "dividend_per_share": price0 * div_yield / 4,
                "shares_outstanding": shares,
                "yoy_profit_growth": growth + float(frng.normal(0, 0.08)),
                "yoy_revenue_growth": growth * 0.8 + float(frng.normal(0, 0.06)),
            }
            if is_bank:
                data.update({"nim": float(np.clip(frng.normal(0.035, 0.008), 0.015, 0.06)),
                             "npl_ratio": float(np.clip(frng.normal(0.016, 0.006), 0.005, 0.04)),
                             "casa": float(np.clip(frng.normal(0.22, 0.08), 0.08, 0.5)),
                             "credit_growth": float(np.clip(frng.normal(0.14, 0.05), 0.02, 0.3)),
                             "llr_coverage": float(np.clip(frng.normal(1.3, 0.5), 0.5, 3.0))})
            if is_sec:
                data.update({"margin_loans": eq * float(frng.uniform(0.8, 1.8)), "brokerage_share": float(frng.uniform(0.02, 0.12))})
            out.append({"period": f"{yy}Q{qq}", "published_at": pub, "data": data})
        # cơ cấu cổ đông
        holders = {"nha_nuoc": float(frng.uniform(0, 0.65)) if ticker in ("VCB", "BID", "CTG", "GAS", "POW", "BSR", "PLX", "GVR", "HVN", "DPM", "DCM") else 0.0}
        holders["khoi_ngoai"] = float(frng.uniform(0.05, 0.49))
        holders["noi_bo"] = float(frng.uniform(0.02, 0.35))
        holders["khac"] = max(0.0, 1 - sum(holders.values()))
        out[-1]["data"]["shareholders"] = holders
        out[-1]["data"]["dividend_history"] = [
            {"year": end.year - i, "cash_per_share": round(price0 * div_yield * (1 + frng.normal(0, 0.2)), 0), "stock_pct": 0 if frng.random() > 0.3 else 10}
            for i in range(1, 6)
        ]
        return out

    # ------------------------------------------------------------------ giao diện provider
    def list_instruments(self) -> list[InstrumentInfo]:
        items = [InstrumentInfo(t, n, e, s, sh * 1e6) for t, n, e, s, sh, p0, b in DEMO_UNIVERSE]
        items += [InstrumentInfo(c, n, "INDEX", "Chỉ số", 0, True) for c, n, r in DEMO_INDICES]
        return items

    def get_daily_bars(self, ticker: str, start: date, end: date) -> pd.DataFrame:
        df = self._bars.get(ticker.upper())
        if df is None:
            return pd.DataFrame(columns=["date", "open", "high", "low", "close", "volume", "value", "foreign_net"])
        m = (df["date"] >= start) & (df["date"] <= end)
        return df.loc[m].reset_index(drop=True).copy()

    def get_intraday(self, ticker: str, session_date: date) -> pd.DataFrame:
        df = self._bars.get(ticker.upper())
        if df is None or df.empty:
            return pd.DataFrame(columns=["time", "open", "high", "low", "close", "volume"])
        row = df[df["date"] == session_date]
        if row.empty:
            row = df.iloc[[-1]]
        row = row.iloc[0]
        rng = np.random.default_rng(_stable_int(self.seed, "intra", ticker, str(row["date"])))
        times = [datetime.combine(row["date"], time(9, 0)) + timedelta(minutes=i) for i in range(0, 151)]  # 9:00-11:30
        times += [datetime.combine(row["date"], time(13, 0)) + timedelta(minutes=i) for i in range(0, 106)]  # 13:00-14:45
        n = len(times)
        # Cầu Brown từ open tới close, giới hạn trong [low, high]
        o, c, h, l = float(row["open"]), float(row["close"]), float(row["high"]), float(row["low"])
        w = np.cumsum(rng.normal(0, 1, n))
        w = w - np.linspace(0, 1, n) * w[-1]
        amp = (h - l) * 0.5 if h > l else max(o * 0.003, 10)
        path = o + (c - o) * np.linspace(0, 1, n) + amp * w / (np.abs(w).max() + 1e-9)
        path = np.clip(path, l, h)
        path[0], path[-1] = o, c
        vols = rng.gamma(2.0, 1.0, n)
        vols[:15] *= 2.2
        vols[-15:] *= 2.6
        vols = vols / vols.sum() * float(row["volume"])
        out = pd.DataFrame({"time": times, "close": path})
        out["open"] = out["close"].shift(1).fillna(o)
        jitter = np.abs(rng.normal(0, amp * 0.08, n))
        out["high"] = np.maximum(out["open"], out["close"]) + jitter
        out["low"] = np.minimum(out["open"], out["close"]) - jitter
        out["volume"] = np.round(vols / 100) * 100
        return out[["time", "open", "high", "low", "close", "volume"]]

    def get_fundamentals(self, ticker: str) -> list[dict]:
        return self._fund.get(ticker.upper(), [])

    def get_news(self, since: datetime | None = None) -> list[NewsRecord]:
        if self._news is None:
            self._news = self._make_news()
        if since:
            return [n for n in self._news if n.published_at >= since]
        return list(self._news)

    def _make_news(self) -> list[NewsRecord]:
        """Tin DEMO được sinh từ chính sự kiện trong dữ liệu mô phỏng (tăng/giảm mạnh, BCTC, cổ tức)."""
        rng = np.random.default_rng(_stable_int(self.seed, "news"))
        items: list[NewsRecord] = []
        end = self._dates[-1].date()
        info = {r[0]: r for r in DEMO_UNIVERSE}
        for ticker, df in self._bars.items():
            if ticker not in info:
                continue
            name, sector = info[ticker][1], info[ticker][3]
            recent = df.tail(45)
            ret = recent["close"].pct_change()
            for i in range(1, len(recent)):
                r = ret.iloc[i]
                d = recent["date"].iloc[i]
                if abs(r) > 0.045 and rng.random() < 0.6:
                    up = r > 0
                    items.append(NewsRecord(
                        title=f"[DEMO] {ticker} {'tăng' if up else 'giảm'} {abs(r) * 100:.1f}% với thanh khoản {'đột biến' if recent['volume'].iloc[i] > recent['volume'].mean() * 1.5 else 'ổn định'}",
                        summary=f"Cổ phiếu {name} ({ticker}) đóng cửa {'tăng' if up else 'giảm'} {abs(r) * 100:.1f}% trong phiên {d:%d/%m/%Y}. Khối lượng khớp {recent['volume'].iloc[i]:,.0f} đơn vị. Đây là tin mô phỏng sinh từ dữ liệu DEMO.",
                        source="DEMO Newsroom", published_at=datetime.combine(d, time(15, 30)), tickers=[ticker], sectors=[sector],
                        category="thi_truong"))
            f = self._fund[ticker][-1]
            g = f["data"]["yoy_profit_growth"]
            items.append(NewsRecord(
                title=f"[DEMO] {ticker} công bố KQKD {f['period']}: lợi nhuận {'tăng' if g >= 0 else 'giảm'} {abs(g) * 100:.0f}% so với cùng kỳ",
                summary=f"{name} ghi nhận LNST {f['data']['net_profit'] / 1e9:,.0f} tỷ đồng trong {f['period']}, {'tăng' if g >= 0 else 'giảm'} {abs(g) * 100:.0f}% cùng kỳ. ROE {f['data']['roe'] * 100:.1f}%. Số liệu mô phỏng DEMO.",
                source="DEMO IR", published_at=datetime.combine(f["published_at"], time(17, 0)), tickers=[ticker], sectors=[sector],
                category="bao_cao_tai_chinh"))
            if rng.random() < 0.35:
                dps = f["data"]["dividend_per_share"] * 4
                dd = end - timedelta(days=int(rng.integers(1, 40)))
                items.append(NewsRecord(
                    title=f"[DEMO] {ticker} chốt quyền trả cổ tức tiền mặt {dps:,.0f} đồng/cổ phiếu",
                    summary=f"HĐQT {name} thông qua nghị quyết chi trả cổ tức tiền mặt {dps:,.0f} đồng/cp. Ngày chốt quyền dự kiến {dd + timedelta(days=14):%d/%m/%Y}. Tin mô phỏng DEMO.",
                    source="DEMO IR", published_at=datetime.combine(dd, time(16, 0)), tickers=[ticker], sectors=[sector], category="co_tuc"))
            if rng.random() < 0.2:
                dd = end - timedelta(days=int(rng.integers(1, 30)))
                side = "mua" if rng.random() < 0.6 else "bán"
                items.append(NewsRecord(
                    title=f"[DEMO] Cổ đông lớn đăng ký {side} {int(rng.integers(5, 60)) / 10:.1f} triệu cổ phiếu {ticker}",
                    summary=f"Giao dịch dự kiến thực hiện từ {dd + timedelta(days=3):%d/%m/%Y} theo phương thức khớp lệnh và thỏa thuận. Tin mô phỏng DEMO.",
                    source="DEMO Sở GDCK", published_at=datetime.combine(dd, time(18, 0)), tickers=[ticker], sectors=[sector], category="co_dong_lon"))
        # Tin vĩ mô / chính sách
        macro = [
            ("[DEMO] NHNN giữ nguyên lãi suất điều hành, định hướng tăng trưởng tín dụng 15%", "Chính sách tiền tệ tiếp tục nới lỏng có kiểm soát; lãi suất huy động ổn định ở vùng thấp.", ["Ngân hàng", "Bất động sản", "Chứng khoán"], "chinh_sach"),
            ("[DEMO] Giải ngân đầu tư công 11 tháng đạt 68% kế hoạch, cao hơn cùng kỳ", "Các dự án cao tốc Bắc - Nam và sân bay Long Thành tiếp tục được đẩy tiến độ.", ["Đầu tư công", "Xây dựng", "Vật liệu xây dựng"], "chinh_sach"),
            ("[DEMO] Giá thép HRC khu vực tăng 4% trong tuần", "Nhu cầu phục hồi tại Trung Quốc và hạn chế nguồn cung hỗ trợ giá thép.", ["Thép"], "vi_mo"),
            ("[DEMO] Giá dầu Brent vượt 85 USD/thùng", "Căng thẳng địa chính trị và cắt giảm sản lượng OPEC+ đẩy giá dầu tăng.", ["Dầu khí"], "vi_mo"),
            ("[DEMO] Mỹ công bố thuế đối ứng mới với một số mặt hàng dệt may, gỗ", "Doanh nghiệp xuất khẩu đối mặt áp lực biên lợi nhuận.", ["Dệt may", "Gỗ và lâm sản"], "chinh_sach"),
            ("[DEMO] Hệ thống KRX vận hành ổn định, kỳ vọng nâng hạng thị trường", "Thanh khoản thị trường cải thiện; khối ngoại quay lại mua ròng.", ["Chứng khoán"], "thi_truong"),
            ("[DEMO] Luật Đất đai sửa đổi có hiệu lực, tháo gỡ pháp lý dự án", "Nhiều dự án bất động sản được kỳ vọng khơi thông nguồn cung.", ["Bất động sản", "BĐS khu công nghiệp"], "chinh_sach"),
            ("[DEMO] Xuất khẩu thủy sản tháng 11 tăng 12% so với cùng kỳ", "Thị trường Mỹ và EU phục hồi đơn hàng cá tra, tôm.", ["Thủy sản"], "vi_mo"),
        ]
        for i, (t, s, secs, cat) in enumerate(macro):
            dd = end - timedelta(days=int(rng.integers(0, 25)))
            items.append(NewsRecord(title=t, summary=s + " Tin mô phỏng DEMO, không phải thông tin thật.", source="DEMO Macro",
                                    published_at=datetime.combine(dd, time(8 + i % 9, 15)), tickers=[], sectors=secs, category=cat))
        items.sort(key=lambda x: x.published_at, reverse=True)
        return items

    def meta(self) -> ProviderMeta:
        return ProviderMeta(name="demo", mode="DEMO",
                            description="Dữ liệu MÔ PHỎNG sinh bằng thuật toán theo seed, không phải dữ liệu thị trường thật.",
                            as_of=datetime.combine(self._dates[-1].date(), time(15, 0)))
