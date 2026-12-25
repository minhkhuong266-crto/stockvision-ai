"""Định giá doanh nghiệp: P/E, P/B, PEG, DCF (FCFF/FCFE), chiết khấu cổ tức, EV/EBITDA, so sánh cùng ngành; 3 kịch bản + độ nhạy."""
from __future__ import annotations

import numpy as np
import pandas as pd


def default_assumptions(ttm: dict, price: float, sector_pe: float | None, sector_pb: float | None) -> dict:
    g = ttm.get("ttm_profit_growth") or 0.1
    g = float(np.clip(g, -0.05, 0.3))
    return {
        "growth_5y": round(g * 0.8, 3), "terminal_growth": 0.03, "discount_rate": 0.13 if (ttm.get("debt_to_equity") or 0) < 1 else 0.145,
        "target_pe": round(float(sector_pe), 1) if sector_pe else 12.0, "target_pb": round(float(sector_pb), 2) if sector_pb else 1.5,
        "payout_ratio": 0.4, "cost_of_equity": 0.14, "ev_ebitda_multiple": 8.0, "fcf_margin_adj": 1.0,
    }


def _scenario(assump: dict, factor: dict) -> dict:
    a = dict(assump)
    a["growth_5y"] = assump["growth_5y"] * factor["g"]
    a["discount_rate"] = assump["discount_rate"] + factor["r"]
    a["target_pe"] = assump["target_pe"] * factor["m"]
    a["target_pb"] = assump["target_pb"] * factor["m"]
    a["ev_ebitda_multiple"] = assump["ev_ebitda_multiple"] * factor["m"]
    return a


def value_company(ttm: dict, price: float, shares: float, assump: dict, peers: pd.DataFrame | None = None) -> dict:
    eps = ttm.get("eps") or 0
    equity = ttm.get("equity") or 0
    bvps = equity / shares if shares else 0
    fcf = ttm.get("free_cash_flow") or 0
    npat = ttm.get("net_profit") or 0
    dps = (ttm.get("dividend_per_share") or 0)
    debt = (ttm.get("debt_to_equity") or 0) * equity
    is_bank = ttm.get("nim") is not None or bool(ttm.get("is_bank"))  # nguồn công khai không có NIM nên gắn cờ riêng
    methods = {}
    # P/E
    methods["pe"] = {"name": "P/E mục tiêu", "value": eps * (1 + assump["growth_5y"]) * assump["target_pe"] if eps > 0 else None,
                     "inputs": {"EPS dự phóng": eps * (1 + assump["growth_5y"]), "P/E mục tiêu": assump["target_pe"]}}
    # P/B
    methods["pb"] = {"name": "P/B mục tiêu", "value": bvps * assump["target_pb"] if bvps > 0 else None, "inputs": {"BVPS": bvps, "P/B mục tiêu": assump["target_pb"]}}
    # PEG = 1
    g_pct = assump["growth_5y"] * 100
    methods["peg"] = {"name": "PEG = 1", "value": eps * g_pct if eps > 0 and g_pct > 0 else None, "inputs": {"EPS": eps, "Tăng trưởng %": g_pct}}
    # DCF FCFF 5 năm + terminal (không áp dụng cho ngân hàng)
    def dcf(cf0, r, g, gt, years=5):
        if cf0 <= 0 or r <= gt:
            return None
        pv = 0
        cf = cf0
        for t in range(1, years + 1):
            cf *= (1 + g)
            pv += cf / (1 + r) ** t
        tv = cf * (1 + gt) / (r - gt)
        return pv + tv / (1 + r) ** years
    if not is_bank:
        no_fcf = ttm.get("free_cash_flow") is None  # nguồn không có dòng tiền tự do: không tính DCF, không hiện số 0 giả
        ev = None if no_fcf else dcf(fcf * assump["fcf_margin_adj"], assump["discount_rate"], assump["growth_5y"], assump["terminal_growth"])
        methods["dcf_fcff"] = {"name": "DCF (FCFF)", "value": (ev - debt) / shares if ev and shares else None,
                               "inputs": {"FCF năm 0": None if no_fcf else fcf, "WACC": assump["discount_rate"], "Tăng trưởng 5 năm": assump["growth_5y"], "Tăng trưởng dài hạn": assump["terminal_growth"], "Nợ ròng": debt}}
        fcfe = fcf - debt * 0.05 + debt * assump["growth_5y"] * 0.3
        eq = None if no_fcf else dcf(fcfe, assump["cost_of_equity"], assump["growth_5y"], assump["terminal_growth"])
        methods["dcf_fcfe"] = {"name": "DCF (FCFE)", "value": eq / shares if eq and shares else None, "inputs": {"FCFE năm 0": None if no_fcf else fcfe, "Ke": assump["cost_of_equity"]}}
        ebitda = npat * 1.45
        methods["ev_ebitda"] = {"name": "EV/EBITDA", "value": (ebitda * assump["ev_ebitda_multiple"] - debt) / shares if ebitda > 0 and shares else None,
                                "inputs": {"EBITDA (ước)": ebitda, "Bội số": assump["ev_ebitda_multiple"]}}
    else:
        # Ngân hàng: mô hình thu nhập thặng dư giản lược (Residual Income)
        roe = ttm.get("roe") or 0.15
        ke = assump["cost_of_equity"]
        g = assump["terminal_growth"]
        ri = bvps * (roe - ke) / (ke - g) if ke > g else 0
        methods["residual_income"] = {"name": "Thu nhập thặng dư (ngân hàng)", "value": bvps + ri if bvps > 0 else None, "inputs": {"BVPS": bvps, "ROE": roe, "Ke": ke, "g": g}}
    # DDM Gordon
    if dps > 0 and assump["cost_of_equity"] > assump["terminal_growth"]:
        methods["ddm"] = {"name": "Chiết khấu cổ tức (Gordon)", "value": dps * (1 + assump["terminal_growth"]) / (assump["cost_of_equity"] - assump["terminal_growth"]),
                          "inputs": {"Cổ tức/cp": dps, "Ke": assump["cost_of_equity"], "g": assump["terminal_growth"]}}
    # So sánh cùng ngành
    if peers is not None and len(peers) >= 2:
        pe_med = float(peers["pe"].median()) if peers["pe"].notna().any() else None
        pb_med = float(peers["pb"].median()) if peers["pb"].notna().any() else None
        vals = [v for v in [(eps * pe_med) if pe_med and eps > 0 else None, (bvps * pb_med) if pb_med and bvps > 0 else None] if v]
        methods["peers"] = {"name": "So sánh doanh nghiệp tương đồng", "value": float(np.mean(vals)) if vals else None,
                            "inputs": {"P/E trung vị ngành": pe_med, "P/B trung vị ngành": pb_med, "Số doanh nghiệp": int(len(peers))}}
    vals = [m["value"] for m in methods.values() if m["value"] and m["value"] > 0]
    fair = float(np.median(vals)) if vals else None
    out = {"methods": [{"key": k, **{kk: (round(vv, 0) if kk == "value" and vv else vv) for kk, vv in m.items()}} for k, m in methods.items()],
           "fair_value": round(fair, 0) if fair else None, "price": price,
           "upside_pct": round((fair / price - 1) * 100, 1) if fair else None,
           "margin_of_safety_pct": round((1 - price / fair) * 100, 1) if fair else None}
    return out


def full_valuation(ttm: dict, price: float, shares: float, sector_pe, sector_pb, peers: pd.DataFrame | None, overrides: dict | None = None) -> dict:
    base_assump = {**default_assumptions(ttm, price, sector_pe, sector_pb), **(overrides or {})}
    scen = {
        "than_trong": ("Thận trọng", {"g": 0.5, "r": 0.015, "m": 0.85}),
        "co_so": ("Cơ sở", {"g": 1.0, "r": 0.0, "m": 1.0}),
        "tich_cuc": ("Tích cực", {"g": 1.3, "r": -0.01, "m": 1.15}),
    }
    results = {}
    for k, (name, f) in scen.items():
        a = _scenario(base_assump, f)
        results[k] = {"name": name, "assumptions": a, **value_company(ttm, price, shares, a, peers)}
    # Độ nhạy: fair value theo (tăng trưởng, chiết khấu) với kịch bản cơ sở
    grid = []
    for g in (-0.04, -0.02, 0, 0.02, 0.04):
        row = []
        for r in (-0.02, -0.01, 0, 0.01, 0.02):
            a = dict(base_assump)
            a["growth_5y"] = base_assump["growth_5y"] + g
            a["discount_rate"] = base_assump["discount_rate"] + r
            a["cost_of_equity"] = base_assump["cost_of_equity"] + r
            v = value_company(ttm, price, shares, a, peers)["fair_value"]
            row.append(v)
        grid.append({"growth_delta": g, "values": row})
    return {"assumptions": base_assump, "scenarios": results, "sensitivity": {"discount_deltas": [-0.02, -0.01, 0, 0.01, 0.02], "rows": grid},
            "note": "Giá trị hợp lý là trung vị các phương pháp áp dụng được. Giả định có thể chỉnh; kết quả là ước tính, không phải khuyến nghị."}
