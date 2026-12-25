"""Bản tin AI theo khung giờ + màn hình 'Hôm nay nên làm gì?'. Nội dung sinh từ số liệu đã tính (có thể diễn giải thêm bằng LLM)."""
from __future__ import annotations

from datetime import datetime, time

import pandas as pd

from .store import store


def session_label(now: datetime | None = None) -> str:
    now = now or datetime.now()
    t = now.time()
    if now.weekday() >= 5:
        return "cuoi_tuan"
    if t < time(9, 0):
        return "truoc_gio_giao_dich"
    if t < time(10, 30):
        return "giua_phien_sang"
    if t < time(13, 0):
        return "nghi_trua"
    if t < time(14, 15):
        return "giua_phien_chieu"
    return "sau_dong_cua"


SESSION_NAMES = {"truoc_gio_giao_dich": "Trước giờ giao dịch", "giua_phien_sang": "Giữa phiên sáng", "nghi_trua": "Nghỉ trưa",
                 "giua_phien_chieu": "Giữa phiên chiều", "sau_dong_cua": "Sau khi đóng cửa", "cuoi_tuan": "Cuối tuần", "su_kien": "Sự kiện bất thường"}


def build_briefing(session: str | None = None) -> dict:
    ft: pd.DataFrame = store.get_analysis("features")
    health = store.get_analysis("health")
    hist = store.get_analysis("health_history") or []
    sec = store.get_analysis("sectors")
    cycle = store.get_analysis("cycle")
    warnings = store.get_analysis("reversal") or []
    idx = store.df("VNINDEX").iloc[-1]
    session = session or session_label()
    prev_score = hist[-2]["score"] if len(hist) >= 2 else health["score"]
    delta = health["score"] - prev_score
    leaders = sec.head(3)["sector"].tolist()
    improving = sec[(sec["phase"].isin(["Khởi động", "Vượt nền"]))].head(3)["sector"].tolist()
    breakout_n = int((ft["signal_type"].isin(["mua_xac_nhan"]) & (ft["signal_age"] <= 1)).sum())
    prep_n = int((ft["signal_type"] == "chuan_bi_mua").sum() + ((ft["dist_to_hi20"] > -3) & (ft["dist_to_hi20"] < 0) & ft["above_ma50"]).sum())
    near_res = ft[(ft["market_cap"] > ft["market_cap"].quantile(0.8)) & (ft["dist_to_resistance"].notna()) & (ft["dist_to_resistance"] < 2)]["ticker"].tolist()
    high_sev = [w for w in warnings if w["severity"] == "high"]
    paras = [
        f"Sức khỏe thị trường đạt {health['score']:.0f}/100 điểm ({health['label']}), {'tăng' if delta >= 0 else 'giảm'} {abs(delta):.0f} điểm so với phiên trước. "
        f"VN-Index {idx['close']:,.2f} ({idx['ret1'] * 100:+.2f}%). Thị trường đang ở giai đoạn {cycle['phase']}: {cycle['name']}.",
        f"Dòng tiền đang tập trung vào nhóm {', '.join(leaders).lower()}. Thanh khoản {'cao' if health['liquidity_vs_avg20'] >= 0 else 'thấp'} hơn {abs(health['liquidity_vs_avg20']):.0f}% so với trung bình 20 phiên. "
        f"Độ rộng: {health['breadth']['advancers']} mã tăng / {health['breadth']['decliners']} mã giảm, {health['breadth']['pct_above_ma20']:.0f}% cổ phiếu trên MA20.",
        f"Có {breakout_n} cổ phiếu xuất hiện tín hiệu vượt nền và {prep_n} mã đang áp sát nền giá. "
        + (f"Một số cổ phiếu vốn hóa lớn đang tiếp cận vùng kháng cự: {', '.join(near_res[:5])}. " if near_res else "")
        + (f"Cảnh báo đáng chú ý: {'; '.join(w['title'] for w in high_sev[:2])}. " if high_sev else "")
        + "Phiên tiếp theo cần theo dõi khả năng duy trì thanh khoản và độ rộng thị trường.",
    ]
    if improving:
        paras.insert(2, f"Nhóm ngành có dấu hiệu khởi động sóng mới: {', '.join(improving).lower()}.")
    return {"session": session, "session_name": SESSION_NAMES.get(session, session), "generated_at": datetime.now().isoformat(),
            "as_of": str(store.as_of), "is_demo": store.meta()["is_demo"], "paragraphs": paras,
            "facts": {"health": health["score"], "health_delta": round(delta, 1), "vnindex": float(idx["close"]), "vnindex_change_pct": round(float(idx["ret1"]) * 100, 2),
                      "leaders": leaders, "improving": improving, "breakouts": breakout_n, "preparing": prep_n, "warnings": len(warnings)}}


def today_plan(portfolio_health: float | None = None, alerts_pending: int = 0) -> dict:
    ft: pd.DataFrame = store.get_analysis("features")
    health = store.get_analysis("health")
    sec = store.get_analysis("sectors")
    cycle = store.get_analysis("cycle")
    warnings = store.get_analysis("reversal") or []
    idx = store.df("VNINDEX").iloc[-1]
    short = "Tăng" if idx["close"] > idx["ma20"] and idx["ma20_slope"] > 0 else "Giảm" if idx["close"] < idx["ma20"] else "Đi ngang"
    mid = "Tăng" if idx["close"] > idx["ma50"] and idx["ma50_slope"] > 0 else "Giảm" if idx["close"] < idx["ma50"] else "Đi ngang"
    sev = sum(2 if w["severity"] == "high" else 1 for w in warnings if w["severity"] != "info")
    rev = "Cao" if sev >= 4 else "Trung bình" if sev >= 2 else "Thấp"
    rows = [
        ("Sức khỏe thị trường", f"{health['score']:.0f}/100", health["label"]), ("Xu hướng ngắn hạn", short, ""), ("Xu hướng trung hạn", mid, ""),
        ("Nguy cơ đảo chiều", rev, f"{len(warnings)} cảnh báo"), ("Ngành dẫn dắt", ", ".join(sec.head(2)["sector"]), ""),
        ("Ngành đang cải thiện", ", ".join(sec[sec["phase"].isin(["Khởi động", "Vượt nền", "Tích lũy"])].head(2)["sector"]) or "Chưa có", ""),
        ("Cổ phiếu chuẩn bị vượt nền", f"{int(((ft['dist_to_hi20'] > -3) & (ft['dist_to_hi20'] < 0) & ft['above_ma50']).sum())} mã", ""),
        ("Cổ phiếu có tín hiệu mua mới", f"{int((ft['signal_type'].isin(['mua_xac_nhan', 'mua_tham_do']) & (ft['signal_age'] <= 1)).sum())} mã", ""),
        ("Cổ phiếu có tín hiệu bán", f"{int((ft['signal_type'].isin(['canh_bao_rui_ro', 'cat_lo']) & (ft['signal_age'] <= 1)).sum())} mã", ""),
        ("Cổ phiếu có dấu hiệu phân phối", f"{int(ft['smart_money_state'].str.contains('phân phối').sum())} mã", ""),
        ("Sức khỏe danh mục cá nhân", f"{portfolio_health:.0f}/100" if portfolio_health is not None else "Chưa có danh mục", ""),
        ("Cảnh báo cần xử lý", f"{alerts_pending} cảnh báo", ""),
    ]
    cols = ["ticker", "name", "sector", "close", "change_pct", "ai_score", "grade", "radar_score", "smart_money_score", "rs20", "pe", "signal_type"]
    top = {
        "manh_nhat": ("Mạnh nhất thị trường", ft.sort_values("rs20", ascending=False).head(10)[cols]),
        "chuan_bi_bung_no": ("Có dấu hiệu chuẩn bị bùng nổ", ft.sort_values("radar_score", ascending=False).head(10)[cols]),
        "thu_hut_dong_tien": ("Đang thu hút dòng tiền", ft.sort_values("smart_money_score", ascending=False).head(10)[cols]),
        "nen_tang_tot_dinh_gia_hap_dan": ("Nền tảng tốt và định giá hấp dẫn", ft[(ft["roe"] > 12) & (ft["pe"] > 0)].sort_values("pe_vs_sector").head(10)[cols]),
        "can_canh_giac": ("Cần đặc biệt cảnh giác", ft[(ft["trap_count"] > 0) | (ft["smart_money_state"].str.contains("phân phối")) | (ft["signal_type"] == "canh_bao_rui_ro")].sort_values("ai_score").head(10)[cols]),
    }
    return {"as_of": str(store.as_of), "is_demo": store.meta()["is_demo"], "rows": [{"label": a, "value": b, "note": c} for a, b, c in rows],
            "top_lists": [{"key": k, "title": v[0], "items": v[1].to_dict(orient="records")} for k, v in top.items()]}
