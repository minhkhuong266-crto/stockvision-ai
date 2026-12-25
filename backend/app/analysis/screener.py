"""Bộ lọc cổ phiếu: 30 bộ lọc có sẵn, bộ lọc tùy chỉnh AND/OR/NOT và lọc bằng ngôn ngữ tự nhiên (quy tắc tiếng Việt)."""
from __future__ import annotations

import re

import numpy as np
import pandas as pd

PRESETS: dict[int, tuple[str, str, callable]] = {
    1: ("Mới xuất hiện tín hiệu mua", "signal", lambda f: f["signal_type"].isin(["mua_tham_do", "mua_xac_nhan"]) & (f["signal_age"] <= 2)),
    2: ("Chuẩn bị vượt nền", "technical", lambda f: (f["signal_type"] == "chuan_bi_mua") | ((f["dist_to_hi20"] > -3) & (f["dist_to_hi20"] < 0) & (f["range20"] < 14) & f["above_ma50"])),
    3: ("Vừa vượt đỉnh 52 tuần", "technical", lambda f: f["new_52w_high"]),
    4: ("Vượt đỉnh lịch sử", "technical", lambda f: f["all_time_high"]),
    5: ("Tích lũy chặt", "technical", lambda f: (f["consolidation_days"] >= 15) & (f["range20"] < 10)),
    6: ("Dòng tiền tăng mạnh", "flow", lambda f: (f["vol_ratio"] > 1.5) & (f["cmf"] > 0.1) & (f["ret5"] > 0)),
    7: ("Khối lượng đột biến", "flow", lambda f: f["vol_ratio"] > 2.0),
    8: ("Có dấu hiệu thu hút dòng tiền lớn", "flow", lambda f: f["smart_money_score"] >= 65),
    9: ("Dẫn đầu ngành", "strength", lambda f: f["sector_rank"] == 1),
    10: ("Mạnh hơn VN-Index", "strength", lambda f: (f["rs20"] > 3) & (f["rs60"] > 5)),
    11: ("Hồi phục sau điều chỉnh", "technical", lambda f: (f["dd_from_high"] < -10) & (f["ret5"] > 3) & f["above_ma20"]),
    12: ("Kiểm định MA20", "technical", lambda f: f["near_ma20"]),
    13: ("Kiểm định MA50", "technical", lambda f: f["near_ma50"]),
    14: ("Xuất hiện Golden Cross", "technical", lambda f: f["golden_cross"]),
    15: ("Phân kỳ dương RSI", "technical", lambda f: f["rsi_bull_div"]),
    16: ("Vượt Ichimoku", "technical", lambda f: f["above_ichimoku"] & (f["ret5"] > 0)),
    17: ("Tăng trưởng lợi nhuận", "fundamental", lambda f: f["profit_growth"] > 20),
    18: ("ROE cao", "fundamental", lambda f: f["roe"] > 18),
    19: ("Định giá thấp theo ngành", "fundamental", lambda f: (f["pe_vs_sector"] < -15) & (f["pe"] > 0)),
    20: ("Dòng tiền kinh doanh tốt", "fundamental", lambda f: f["ocf_positive"].eq(True) & f["fcf_positive"].eq(True)),
    21: ("Trả cổ tức cao", "fundamental", lambda f: f["dividend_yield"] > 5),
    22: ("Được khối ngoại mua ròng", "flow", lambda f: (f["foreign_net_5d"] > 0) & (f["foreign_net_20d"] > 0)),
    23: ("Được tự doanh mua ròng", "flow", lambda f: f["prop_net_5d"] > 0),
    24: ("Có dấu hiệu tạo đáy", "technical", lambda f: (f["dd_from_high"] < -20) & (f["rsi"] > 40) & (f["rsi"] < 60) & f["above_ma20"] & (f["vol_ratio"] > 1.1)),
    25: ("Điểm AI trên 85", "ai", lambda f: f["ai_score"] > 85),
    26: ("Thuộc ngành đang cải thiện sức mạnh", "sector", lambda f: f["sector_quadrant"].isin(["Improving", "Leading"]) & (f["sector_score"] >= 55)),
    27: ("Tỷ lệ lợi nhuận/rủi ro trên 2", "signal", lambda f: f["rr_ratio"] > 2),
    28: ("Có nguy cơ phân phối", "risk", lambda f: f["smart_money_state"].str.contains("phân phối", na=False) | ((f["ret20"] > 10) & (f["cmf"] < -0.05))),
    29: ("Có tín hiệu bán", "risk", lambda f: f["signal_type"].isin(["canh_bao_rui_ro", "cat_lo", "chot_loi"]) & (f["signal_age"] <= 3)),
    30: ("Có rủi ro bất thường", "risk", lambda f: f["trap_count"] > 0),
}

FIELD_LABELS = {
    "close": "Giá", "change_pct": "% thay đổi", "volume": "Khối lượng", "value": "GTGD", "market_cap": "Vốn hóa", "ma20": "MA20", "ma50": "MA50",
    "rsi": "RSI", "adx": "ADX", "vol_ratio": "KL / TB20", "ret5": "% 5 phiên", "ret20": "% 20 phiên", "ret60": "% 60 phiên", "rs20": "RS 20 phiên",
    "rs60": "RS 60 phiên", "dd_from_high": "% cách đỉnh 52T", "range20": "Biên độ 20 phiên %", "consolidation_days": "Số phiên tích lũy",
    "cmf": "CMF", "mfi": "MFI", "roe": "ROE %", "profit_growth": "Tăng trưởng LN %", "revenue_growth": "Tăng trưởng DT %", "pe": "P/E", "pb": "P/B",
    "pe_vs_sector": "P/E so với ngành %", "dividend_yield": "Tỷ suất cổ tức %", "debt_to_equity": "Nợ/VCSH", "sector_score": "Điểm ngành",
    "ai_score": "Điểm AI", "radar_score": "Điểm Radar", "smart_money_score": "Smart Money", "rr_ratio": "Lợi nhuận/rủi ro", "sector": "Ngành",
    "exchange": "Sàn", "above_ma20": "Trên MA20", "above_ma50": "Trên MA50", "above_ma200": "Trên MA200", "ma20_gt_ma50": "MA20 > MA50",
    "foreign_net_5d": "Khối ngoại ròng 5 phiên", "signal_type": "Tín hiệu", "grade": "Xếp hạng",
}
OPS = {">": lambda a, b: a > b, ">=": lambda a, b: a >= b, "<": lambda a, b: a < b, "<=": lambda a, b: a <= b, "==": lambda a, b: a == b,
       "!=": lambda a, b: a != b, "between": lambda a, b: (a >= b[0]) & (a <= b[1]), "in": lambda a, b: a.isin(b), "contains": lambda a, b: a.astype(str).str.contains(str(b), case=False, na=False)}


def run_preset(features: pd.DataFrame, preset_id: int) -> pd.DataFrame:
    name, group, fn = PRESETS[preset_id]
    mask = fn(features).fillna(False)
    return features.loc[mask]


def evaluate(features: pd.DataFrame, node: dict) -> pd.Series:
    """node: {"op":"and"|"or"|"not", "children":[...]} hoặc {"field":..., "op":..., "value":...}"""
    if "children" in node:
        parts = [evaluate(features, c) for c in node.get("children", [])]
        if not parts:
            return pd.Series(True, index=features.index)
        if node.get("op", "and") == "and":
            r = parts[0]
            for p in parts[1:]:
                r = r & p
            return r
        if node["op"] == "or":
            r = parts[0]
            for p in parts[1:]:
                r = r | p
            return r
        if node["op"] == "not":
            return ~parts[0]
    field = node.get("field")
    if field not in features.columns:
        raise ValueError(f"Trường không hợp lệ: {field}")
    op = node.get("op", ">")
    if op not in OPS:
        raise ValueError(f"Toán tử không hợp lệ: {op}")
    col = features[field]
    val = node.get("value")
    if col.dtype == bool and not isinstance(val, bool):
        val = str(val).lower() in ("1", "true", "có", "yes")
    return OPS[op](col, val).fillna(False)


def describe(node: dict) -> str:
    if "children" in node:
        j = {"and": " VÀ ", "or": " HOẶC ", "not": "KHÔNG "}[node.get("op", "and")]
        inner = [describe(c) for c in node.get("children", [])]
        return ("KHÔNG (" + inner[0] + ")") if node.get("op") == "not" else "(" + j.join(inner) + ")"
    return f"{FIELD_LABELS.get(node.get('field'), node.get('field'))} {node.get('op')} {node.get('value')}"


# ------------------------------------------------------------------ ngôn ngữ tự nhiên
SECTOR_WORDS = {"ngân hàng": "Ngân hàng", "bank": "Ngân hàng", "chứng khoán": "Chứng khoán", "bất động sản": "Bất động sản", "bđs": "Bất động sản",
                "khu công nghiệp": "BĐS khu công nghiệp", "thép": "Thép", "dầu khí": "Dầu khí", "bán lẻ": "Bán lẻ", "công nghệ": "Công nghệ",
                "điện": "Điện", "năng lượng": "Năng lượng", "xây dựng": "Xây dựng", "đầu tư công": "Đầu tư công", "vật liệu": "Vật liệu xây dựng",
                "hóa chất": "Hóa chất", "phân bón": "Phân bón", "dệt may": "Dệt may", "thủy sản": "Thủy sản", "logistics": "Logistics",
                "cảng": "Cảng biển", "cao su": "Cao su", "gỗ": "Gỗ và lâm sản", "thực phẩm": "Thực phẩm", "hàng không": "Hàng không", "bảo hiểm": "Bảo hiểm"}


def _num(s: str) -> float:
    return float(s.replace(",", "."))


def parse_natural(query: str) -> dict:
    q = query.lower()
    children: list[dict] = []
    notes: list[str] = []
    limit = 20
    m = re.search(r"(\d+)\s*(cổ phiếu|mã)", q)
    if m:
        limit = int(m.group(1))
    for w, sec in SECTOR_WORDS.items():
        if w in q:
            children.append({"field": "sector", "op": "==", "value": sec})
            break
    pats = [
        (r"lợi nhuận.*?tăng trưởng.*?(trên|hơn|>)\s*(\d+[.,]?\d*)\s*%", lambda m: {"field": "profit_growth", "op": ">", "value": _num(m.group(2))}),
        (r"tăng trưởng lợi nhuận.*?(trên|hơn|>)\s*(\d+[.,]?\d*)", lambda m: {"field": "profit_growth", "op": ">", "value": _num(m.group(2))}),
        (r"doanh thu.*?tăng.*?(trên|hơn)\s*(\d+[.,]?\d*)", lambda m: {"field": "revenue_growth", "op": ">", "value": _num(m.group(2))}),
        (r"roe\s*(trên|hơn|>|lớn hơn)\s*(\d+[.,]?\d*)", lambda m: {"field": "roe", "op": ">", "value": _num(m.group(2))}),
        (r"p/?e\s*(dưới|nhỏ hơn|<|thấp hơn)\s*(\d+[.,]?\d*)", lambda m: {"field": "pe", "op": "<", "value": _num(m.group(2))}),
        (r"p/?b\s*(dưới|nhỏ hơn|<)\s*(\d+[.,]?\d*)", lambda m: {"field": "pb", "op": "<", "value": _num(m.group(2))}),
        (r"tích lũy.*?(ít nhất|trên|hơn|từ)\s*(\d+)\s*phiên", lambda m: {"field": "consolidation_days", "op": ">=", "value": int(m.group(2))}),
        (r"chưa tăng quá\s*(\d+[.,]?\d*)\s*%.*?(tháng|20 phiên)", lambda m: {"field": "ret20", "op": "<", "value": _num(m.group(1))}),
        (r"chưa tăng quá\s*(\d+[.,]?\d*)\s*%.*?(tuần|5 phiên)", lambda m: {"field": "ret5", "op": "<", "value": _num(m.group(1))}),
        (r"rsi\s*(từ|trong khoảng)\s*(\d+)\s*(đến|-|tới)\s*(\d+)", lambda m: {"field": "rsi", "op": "between", "value": [_num(m.group(2)), _num(m.group(4))]}),
        (r"rsi\s*(trên|>)\s*(\d+)", lambda m: {"field": "rsi", "op": ">", "value": _num(m.group(2))}),
        (r"rsi\s*(dưới|<)\s*(\d+)", lambda m: {"field": "rsi", "op": "<", "value": _num(m.group(2))}),
        (r"khối lượng.*?(trên|hơn)\s*(\d+)\s*%.*?trung bình", lambda m: {"field": "vol_ratio", "op": ">", "value": _num(m.group(2)) / 100}),
        (r"cổ tức.*?(trên|hơn)\s*(\d+[.,]?\d*)\s*%", lambda m: {"field": "dividend_yield", "op": ">", "value": _num(m.group(2))}),
        (r"điểm ai\s*(trên|hơn|>)\s*(\d+)", lambda m: {"field": "ai_score", "op": ">", "value": _num(m.group(2))}),
        (r"sức mạnh ngành\s*(trên|hơn|>)\s*(\d+)", lambda m: {"field": "sector_score", "op": ">", "value": _num(m.group(2))}),
        (r"vốn hóa\s*(trên|hơn|>)\s*(\d+[.,]?\d*)\s*(nghìn tỷ|ngàn tỷ)", lambda m: {"field": "market_cap", "op": ">", "value": _num(m.group(2)) * 1e12}),
        (r"vốn hóa\s*(trên|hơn|>)\s*(\d+[.,]?\d*)\s*tỷ", lambda m: {"field": "market_cap", "op": ">", "value": _num(m.group(2)) * 1e9}),
    ]
    for pat, fn in pats:
        m = re.search(pat, q)
        if m:
            children.append(fn(m))
    if "thanh khoản" in q and ("tăng" in q or "cải thiện" in q):
        children.append({"field": "vol_ratio", "op": ">", "value": 1.1})
    if "trên ma20" in q or "giá trên ma20" in q:
        children.append({"field": "above_ma20", "op": "==", "value": True})
    if "ma20 trên ma50" in q:
        children.append({"field": "ma20_gt_ma50", "op": "==", "value": True})
    if "trên ma50" in q and "ma20 trên ma50" not in q:
        children.append({"field": "above_ma50", "op": "==", "value": True})
    if "khối ngoại mua" in q:
        children.append({"field": "foreign_net_5d", "op": ">", "value": 0})
    if "vượt nền" in q or "breakout" in q:
        children.append({"field": "signal_type", "op": "in", "value": ["mua_xac_nhan", "chuan_bi_mua"]})
    if "tín hiệu mua" in q:
        children.append({"field": "signal_type", "op": "in", "value": ["mua_xac_nhan", "mua_tham_do"]})
    if "mạnh hơn" in q and ("vn-index" in q or "vnindex" in q or "thị trường" in q):
        children.append({"field": "rs20", "op": ">", "value": 0})
    if "dòng tiền" in q and ("tăng" in q or "vào" in q):
        children.append({"field": "cmf", "op": ">", "value": 0.05})
    if not children:
        notes.append("Chưa nhận diện được điều kiện định lượng nào; trả về theo điểm AI cao nhất.")
    sort = "ai_score"
    if "định giá" in q or "rẻ" in q:
        sort = "pe_vs_sector"
    elif "mạnh nhất" in q or "sức mạnh" in q:
        sort = "rs20"
    elif "dòng tiền" in q:
        sort = "smart_money_score"
    return {"conditions": {"op": "and", "children": children}, "limit": limit, "sort": sort,
            "sort_desc": sort != "pe_vs_sector", "notes": notes, "understood": describe({"op": "and", "children": children}) if children else "(không có điều kiện)"}
