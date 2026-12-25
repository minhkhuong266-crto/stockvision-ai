"""Sector AI: Sector Strength Score (0–100), giai đoạn, dòng tiền, RRG và phát hiện ngành chuẩn bị nổi sóng."""
from __future__ import annotations

import numpy as np
import pandas as pd

from ..services.store import MarketStore


def _pct_rank(s: pd.Series) -> pd.Series:
    return s.rank(pct=True) * 100


def sector_index(store: MarketStore, tickers: list[str]) -> pd.DataFrame:
    """Chỉ số ngành theo vốn hóa (chuỗi close, value, foreign_net)."""
    frames = []
    for t in tickers:
        raw = store.raw(t)
        inst = store.instrument(t)
        if raw is None:
            continue
        f = raw[["date", "close", "value", "foreign_net", "volume"]].copy()
        f["cap"] = f["close"] * inst.shares_outstanding
        f["ticker"] = t
        frames.append(f)
    all_ = pd.concat(frames)
    g = all_.groupby("date").agg(cap=("cap", "sum"), value=("value", "sum"), foreign_net=("foreign_net", "sum"), volume=("volume", "sum")).reset_index()
    g["close"] = g["cap"] / g["cap"].iloc[0] * 100
    return g


def compute_sector_table(store: MarketStore, features: pd.DataFrame) -> pd.DataFrame:
    idx = store.df("VNINDEX")
    idx_ret20 = idx["ret20"].iloc[-1]
    idx_ret60 = idx["ret60"].iloc[-1]
    total_value20 = sum(store.raw(t)["value"].tail(20).sum() for t in store.tickers())
    rows = []
    for sector, tickers in store.sectors().items():
        si = sector_index(store, tickers)
        c = si["close"]
        ret5 = c.iloc[-1] / c.iloc[-6] - 1
        ret20 = c.iloc[-1] / c.iloc[-21] - 1
        ret60 = c.iloc[-1] / c.iloc[-61] - 1
        ma20 = c.rolling(20).mean().iloc[-1]
        ma50 = c.rolling(50).mean().iloc[-1]
        f = features.loc[features["sector"] == sector]
        above20 = float(f["above_ma20"].mean()) if len(f) else 0
        above50 = float(f["above_ma50"].mean()) if len(f) else 0
        val20 = si["value"].tail(20).mean()
        val_prev = si["value"].iloc[-40:-20].mean()
        val_change = val20 / val_prev - 1 if val_prev else 0
        share = si["value"].tail(20).sum() / total_value20 if total_value20 else 0
        share_prev = si["value"].iloc[-40:-20].sum() / max(1, sum(store.raw(t)["value"].iloc[-40:-20].sum() for t in store.tickers()))
        fnet = si["foreign_net"].tail(10).sum()
        rs20 = ret20 - idx_ret20
        rs60 = ret60 - idx_ret60
        breakout_cnt = int(((f["ret5"] > 3) & (f["vol_ratio"] > 1.3) & f["above_ma20"]).sum()) if len(f) else 0
        cons = int((f["consolidation_days"] >= 15).sum()) if len(f) else 0
        rows.append({"sector": sector, "n": len(tickers), "ret5": ret5, "ret20": ret20, "ret60": ret60, "rs20": rs20, "rs60": rs60,
                     "above_ma20": above20, "above_ma50": above50, "val_change": val_change, "value_share": share,
                     "share_change": share - share_prev, "foreign_net_10d": fnet, "trend_up": c.iloc[-1] > ma20 > ma50,
                     "ma20_slope": ma20 / c.rolling(20).mean().iloc[-6] - 1, "breakout_count": breakout_cnt, "consolidating": cons,
                     "avg_rsi": float(f["rsi"].mean()) if len(f) else 50, "tickers": tickers})
    t = pd.DataFrame(rows).set_index("sector", drop=False)
    # Điểm sức mạnh: xếp hạng phần trăm các thành phần
    score = (0.25 * _pct_rank(t["rs20"]) + 0.15 * _pct_rank(t["rs60"]) + 0.15 * _pct_rank(t["above_ma20"] + t["above_ma50"])
             + 0.20 * _pct_rank(t["val_change"]) + 0.10 * _pct_rank(t["share_change"]) + 0.10 * _pct_rank(t["ma20_slope"])
             + 0.05 * _pct_rank(t["foreign_net_10d"]))
    t["score"] = score.round(0).clip(1, 99)

    def flow_label(r):
        if r.val_change > 0.25 and r.rs20 > 0.02:
            return "Tăng mạnh"
        if r.val_change > 0.08 or (r.rs20 > 0.03 and r.val_change > -0.05):
            return "Tăng"
        if r.val_change > -0.1:
            return "Trung bình"
        if r.ret5 > 0.01:
            return "Phục hồi"
        return "Giảm"

    def trend_label(r):
        if r.trend_up and r.ret20 > 0.03:
            return "Tăng"
        if r.trend_up or r.ret20 > 0:
            return "Tích cực"
        if r.ret20 > -0.03:
            return "Đi ngang"
        return "Giảm"

    def phase_label(r):
        if r.score >= 80 and r.ret5 > 0.02:
            return "Tăng tốc"
        if r.score >= 75:
            return "Dẫn dắt"
        if r.breakout_count >= max(2, r.n // 3) and r.rs20 > 0:
            return "Vượt nền"
        if r.score >= 55 and r.ret5 > 0 and r.val_change > 0:
            return "Khởi động"
        if r.consolidating >= max(1, r.n // 2):
            return "Tích lũy"
        if r.score < 35:
            return "Suy yếu"
        return "Đi ngang"

    t["flow"] = t.apply(flow_label, axis=1)
    t["trend"] = t.apply(trend_label, axis=1)
    t["phase"] = t.apply(phase_label, axis=1)
    t = t.sort_values("score", ascending=False)
    t["rank"] = range(1, len(t) + 1)
    return t


def rrg(store: MarketStore, weeks: int = 12, step: int = 5) -> dict:
    """Relative Rotation Graph: RS-Ratio và RS-Momentum của từng ngành so với VN-Index, kèm vệt lịch sử."""
    idx = store.raw("VNINDEX")[["date", "close"]].rename(columns={"close": "bench"})
    out = []
    for sector, tickers in store.sectors().items():
        si = sector_index(store, tickers)[["date", "close"]]
        m = si.merge(idx, on="date")
        rs = 100 * m["close"] / m["bench"]
        # JdK-style: RS-Ratio = RS so với trung bình 50 phiên (quanh 100, làm mượt 10 phiên);
        # RS-Momentum = tốc độ thay đổi 10 phiên của RS-Ratio (quanh 100). Biên độ điển hình ±10.
        rs_ratio = (100 + (rs / rs.rolling(50).mean() - 1) * 100).rolling(10).mean()
        rs_mom = 100 + rs_ratio.pct_change(10) * 100
        trail = []
        for k in range(weeks * step, -1, -step):
            i = len(m) - 1 - k
            if i < 70 or np.isnan(rs_ratio.iloc[i]) or np.isnan(rs_mom.iloc[i]):
                continue
            trail.append({"date": str(m["date"].iloc[i]), "x": round(float(rs_ratio.iloc[i]), 2), "y": round(float(rs_mom.iloc[i]), 2)})
        if not trail:
            continue
        x, y = trail[-1]["x"], trail[-1]["y"]
        quadrant = "Leading" if x >= 100 and y >= 100 else "Weakening" if x >= 100 else "Lagging" if y < 100 else "Improving"
        out.append({"sector": sector, "x": x, "y": y, "quadrant": quadrant, "trail": trail, "n": len(tickers)})
    return {"benchmark": "VN-Index", "items": out, "quadrants": {"Leading": "Dẫn dắt", "Weakening": "Suy yếu", "Lagging": "Tụt hậu", "Improving": "Cải thiện"}}


def wave_candidates(store: MarketStore, sector_table: pd.DataFrame, features: pd.DataFrame, news_sectors: dict[str, int] | None = None) -> list[dict]:
    """Phát hiện ngành chuẩn bị nổi sóng theo 7 tiêu chí trong đặc tả."""
    news_sectors = news_sectors or {}
    out = []
    for _, r in sector_table.iterrows():
        f = features.loc[features["sector"] == r.sector]
        crit = {
            "tich_luy_dai": bool(r.consolidating >= max(1, r.n // 2)),
            "thanh_khoan_tang": bool(r.val_change > 0.05),
            "suc_manh_tuong_doi_cai_thien": bool(r.rs20 > r.rs60 / 3 and r.rs20 > -0.01),
            "nhieu_ma_vuot_nen": bool(r.breakout_count >= max(1, r.n // 3)),
            "co_phieu_dan_dat_tich_cuc": bool(len(f) and f.sort_values("market_cap", ascending=False).head(2)["above_ma20"].all()),
            "ty_trong_gtgd_tang": bool(r.share_change > 0),
            "ho_tro_vi_mo": bool(news_sectors.get(r.sector, 0) > 0),
        }
        met = sum(crit.values())
        if met >= 4 and r.phase not in ("Tăng tốc", "Dẫn dắt"):
            watch = f.sort_values(["rs20", "vol_ratio"], ascending=False).head(5)["ticker"].tolist() if len(f) else []
            out.append({"sector": r.sector, "score": int(r.score), "phase": r.phase, "criteria_met": met, "criteria": crit, "watch": watch,
                        "explanation": f"{met}/7 tiêu chí đạt: " + ", ".join(k.replace('_', ' ') for k, v in crit.items() if v)})
    out.sort(key=lambda x: (-x["criteria_met"], -x["score"]))
    return out
