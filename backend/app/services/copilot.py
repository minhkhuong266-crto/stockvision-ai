"""Copilot AI: hiểu câu hỏi tiếng Việt -> truy vấn dữ liệu hệ thống -> trả lời có số liệu, thời điểm, nhãn DEMO.
Mọi phép tính thực hiện bằng mã; LLM (nếu cấu hình) chỉ diễn giải dựa trên DỮ LIỆU đã tính.
"""
from __future__ import annotations

import re
from datetime import datetime

import pandas as pd
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import Portfolio, NewsItem, Signal
from ..analysis import portfolio as P
from ..analysis import risk as RK
from ..analysis.screener import run_preset, parse_natural, evaluate
from ..analysis.signals import SIGNAL_TYPES
from . import llm
from .briefing import build_briefing
from .store import store

GLOSSARY = {
    "rsi": "RSI (Relative Strength Index): chỉ báo động lượng 0–100; trên 70 thường là quá mua, dưới 30 là quá bán.",
    "macd": "MACD: hiệu hai đường EMA (12 và 26); histogram dương mở rộng cho thấy động lượng tăng.",
    "ma20": "MA20: giá trung bình 20 phiên, thường dùng làm xu hướng ngắn hạn và vùng hỗ trợ động.",
    "ma50": "MA50: giá trung bình 50 phiên, đại diện xu hướng trung hạn.",
    "vượt nền": "Vượt nền (breakout): giá đóng cửa vượt đỉnh của vùng tích lũy với khối lượng tăng mạnh.",
    "tích lũy": "Tích lũy: giai đoạn giá dao động trong biên hẹp, khối lượng thấp, trước khi có xu hướng mới.",
    "phân phối": "Phân phối: giai đoạn lực bán lớn trao tay cổ phiếu ở vùng giá cao; thường đi kèm khối lượng cao mà giá không tăng.",
    "p/e": "P/E: giá chia lợi nhuận trên mỗi cổ phiếu (EPS); càng thấp so với ngành càng rẻ tương đối.",
    "p/b": "P/B: giá chia giá trị sổ sách mỗi cổ phiếu.",
    "roe": "ROE: lợi nhuận sau thuế / vốn chủ sở hữu, đo hiệu quả sử dụng vốn.",
    "atr": "ATR: biên độ dao động trung bình, dùng để đặt dừng lỗ và đo biến động.",
    "cmf": "CMF (Chaikin Money Flow): dòng tiền theo vị trí đóng cửa và khối lượng, dương là tiền vào.",
    "rrg": "RRG (Relative Rotation Graph): bản đồ sức mạnh tương đối và động lượng của ngành so với chỉ số, 4 góc Leading/Weakening/Lagging/Improving.",
    "drawdown": "Drawdown: mức sụt giảm từ đỉnh tài sản gần nhất.",
    "sharpe": "Sharpe: lợi nhuận vượt lãi suất phi rủi ro chia độ lệch chuẩn; càng cao càng tốt.",
    "bull trap": "Bull trap: bẫy tăng giá, giá vượt kháng cự rồi quay đầu giảm nhanh.",
    "t+2": "T+2: cổ phiếu mua ngày T về tài khoản và bán được từ phiên chiều T+2.",
    "margin": "Margin: vay ký quỹ từ công ty chứng khoán để mua cổ phiếu, khuếch đại cả lãi lẫn lỗ.",
    "canslim": "CANSLIM: phương pháp của W. O'Neil kết hợp tăng trưởng lợi nhuận, cổ phiếu dẫn dắt, điểm mua vượt nền và xu hướng thị trường.",
    "vcp": "VCP: mẫu hình co hẹp biến động của Minervini, các nhịp điều chỉnh nhỏ dần trước khi bứt phá.",
}


def _tickers_in(q: str) -> list[str]:
    known = set(store.tickers())
    found = []
    for w in re.findall(r"\b[A-Za-z]{3}\b", q):
        if w.upper() in known and w.upper() not in found:
            found.append(w.upper())
    return found


def _amount(q: str) -> float | None:
    m = re.search(r"(\d+[.,]?\d*)\s*(tỷ|ty|triệu|trieu|tr)\b", q.lower())
    if not m:
        return None
    v = float(m.group(1).replace(",", "."))
    return v * (1e9 if m.group(2).startswith("t") and m.group(2) != "triệu" and m.group(2) != "trieu" and m.group(2) != "tr" else 1e6)


def _fmt_row(r) -> str:
    return (f"{r['ticker']} ({r['sector']}): giá {r['close']:,.0f} ({r['change_pct']:+.2f}%), điểm AI {r['ai_score']} ({r['grade']}), "
            f"RS20 {r['rs20']:+.1f}, P/E {r['pe']}, ROE {r['roe']}%, dòng tiền {r['smart_money_state'].lower()}")


def _header() -> str:
    m = store.meta()
    tag = "[DEMO – dữ liệu mô phỏng] " if m["is_demo"] else ""
    return f"{tag}Dữ liệu cập nhật đến phiên {m['as_of']}."


def _portfolio_ctx(db: Session, user_id: int | None):
    if not user_id:
        return None
    pf = db.scalars(select(Portfolio).where(Portfolio.user_id == user_id).order_by(Portfolio.id)).first()
    if not pf:
        return None
    s = get_settings()
    b = P.build_positions(pf.transactions, s.fee_rate, s.sell_tax_rate)
    return pf, b


def answer_rules(db: Session, q: str, user_id: int | None) -> dict:
    ft: pd.DataFrame = store.get_analysis("features")
    ql = q.lower()
    tickers = _tickers_in(q)
    health = store.get_analysis("health")
    data: dict = {}
    facts: list[str] = []
    kind = "general"

    # Thuật ngữ
    m = re.search(r"(.+?)\s+là gì", ql)
    if m:
        term = m.group(1).strip().split()[-2:] if len(m.group(1).split()) > 1 else [m.group(1).strip()]
        for k, v in GLOSSARY.items():
            if k in m.group(1):
                return {"kind": "glossary", "answer": f"**{k.upper()}** – {v}", "data": {}, "facts": []}
    # So sánh
    if ("so sánh" in ql or " vs " in ql) and len(tickers) >= 2:
        rows = ft.loc[[t for t in tickers if t in ft.index]]
        cols = ["ticker", "sector", "close", "change_pct", "ai_score", "grade", "rs20", "rs60", "pe", "pb", "roe", "profit_growth", "vol_ratio", "smart_money_state", "radar_score", "signal_type"]
        data = {"table": rows[cols].to_dict(orient="records")}
        facts = [_fmt_row(r) for _, r in rows.iterrows()]
        best = rows.sort_values("ai_score", ascending=False).iloc[0]
        ans = f"{_header()}\n\n**[Dữ kiện] So sánh {', '.join(tickers)}**\n" + "\n".join(f"- {f}" for f in facts)
        ans += f"\n\n**[Nhận định]** Theo StockVision Rating, {best['ticker']} đang có điểm tổng hợp cao nhất ({best['ai_score']}). Hãy xem thêm tab Định giá và Dòng tiền trước khi quyết định."
        return {"kind": "compare", "answer": ans, "data": data, "facts": facts}
    # Tại sao giảm/tăng
    if ("tại sao" in ql or "vì sao" in ql) and tickers:
        t = tickers[0]
        r = ft.loc[t]
        df = store.df(t)
        last = df.iloc[-1]
        idx = store.df("VNINDEX").iloc[-1]
        sec = store.get_analysis("sectors").loc[r["sector"]]
        news = db.scalars(select(NewsItem).where(NewsItem.tickers.contains(t) if False else NewsItem.published_at >= datetime.combine(store.as_of, datetime.min.time()) - pd.Timedelta(days=3)).order_by(NewsItem.published_at.desc()).limit(50)).all()
        news = [n for n in news if t in (n.tickers or [])][:3]
        facts = [f"{t} {('tăng' if last['ret1'] > 0 else 'giảm')} {abs(last['ret1']) * 100:.2f}% phiên {store.as_of}, khối lượng {last['vol_ratio']:.1f}x trung bình 20 phiên",
                 f"VN-Index {idx['ret1'] * 100:+.2f}%, ngành {r['sector']} {sec['ret5'] * 100:+.1f}% trong 5 phiên (điểm ngành {sec['score']:.0f})",
                 f"Vị trí kỹ thuật: {'trên' if r['above_ma20'] else 'dưới'} MA20, RSI {r['rsi']}, CMF {r['cmf']}, khối ngoại 5 phiên {r['foreign_net_5d'] / 1e9:+.1f} tỷ"]
        if news:
            facts.append("Tin liên quan: " + "; ".join(f"{n.title} ({n.source}, {n.published_at:%d/%m})" for n in news))
        else:
            facts.append("Không có tin doanh nghiệp nào trong 3 ngày gần nhất trong cơ sở dữ liệu.")
        traps = store.get_analysis("traps", {}).get(t, [])
        causes = []
        if abs(idx["ret1"]) > 0.01 and (last["ret1"] * idx["ret1"] > 0):
            causes.append("biến động cùng chiều thị trường chung")
        if abs(sec["ret5"]) > 0.03:
            causes.append(f"ngành {r['sector']} đang {'mạnh' if sec['ret5'] > 0 else 'yếu'}")
        if last["vol_ratio"] > 1.5:
            causes.append("khối lượng đột biến cho thấy có lực mua/bán chủ động lớn")
        if traps:
            causes.append("có dấu hiệu bất thường: " + ", ".join(x["title"] for x in traps))
        ans = f"{_header()}\n\n**[Dữ kiện]**\n" + "\n".join(f"- {f}" for f in facts)
        ans += "\n\n**[Nhận định]** " + ("Nguyên nhân khả dĩ: " + "; ".join(causes) + "." if causes else "Chưa có yếu tố nổi bật; biến động nằm trong biên độ bình thường.") + " Đây là suy luận từ giá/khối lượng, không phải thông tin xác nhận từ doanh nghiệp."
        return {"kind": "why", "answer": ans, "data": {"facts": facts, "traps": traps}, "facts": facts}
    # Phân tích 1 mã
    if tickers and ("phân tích" in ql or "đánh giá" in ql or "nhận định" in ql or len(ql.split()) <= 3):
        t = tickers[0]
        r = ft.loc[t]
        rt = store.get_analysis("ratings")[t]
        sm = store.get_analysis("smart")[t]
        rd = store.get_analysis("radar")[t]
        sr = store.get_analysis("sr")[t]
        sig = db.scalars(select(Signal).where(Signal.ticker == t).order_by(Signal.bar_date.desc()).limit(1)).first()
        facts = [_fmt_row(r), f"Xếp hạng {rt['grade']} ({rt['label']}): " + "; ".join(f"{c['name']} {c['points']}/{c['max']}" for c in rt["components"]),
                 f"Hỗ trợ gần: {', '.join(f'{x['price']:,.0f}' for x in sr['support'][:2]) or 'n/a'}; kháng cự gần: {', '.join(f'{x['price']:,.0f}' for x in sr['resistance'][:2]) or 'n/a'}",
                 f"Radar {rd['score']} ({rd['label']}); Smart Money {sm['score']} – {sm['state']}",
                 f"Tín hiệu gần nhất: {SIGNAL_TYPES.get(sig.signal_type, sig.signal_type)} ngày {sig.bar_date} ({sig.explanation.get('strategy_name', '')}), trạng thái {sig.status}" if sig else "Chưa có tín hiệu nào được ghi nhận"]
        risk = "Thị trường chung đang yếu, cần thận trọng với mọi tín hiệu mua." if health["score"] < 41 else ""
        ans = f"{_header()}\n\n**[Dữ kiện] {t} – {r['name']}**\n" + "\n".join(f"- {f}" for f in facts)
        ans += f"\n\n**[Nhận định]** Xu hướng ngắn hạn {'tích cực' if r['above_ma20'] else 'yếu'}, trung hạn {'tích cực' if r['above_ma50'] else 'yếu'}. {risk}"
        ans += "\n\n**[Dự báo]** Kịch bản phụ thuộc vào việc giữ hỗ trợ gần nhất; xem tab Lịch sử tín hiệu để kiểm chứng độ tin cậy của chiến lược."
        return {"kind": "analyze", "answer": ans, "data": {"features": r.to_dict(), "rating": rt, "smart_money": sm, "radar": rd, "sr": sr}, "facts": facts}
    # Danh mục: rủi ro / stress
    if "danh mục" in ql or "nắm giữ" in ql:
        ctx = _portfolio_ctx(db, user_id)
        if not ctx:
            return {"kind": "portfolio", "answer": f"{_header()}\n\nBạn chưa có danh mục nào (hoặc chưa đăng nhập). Tạo danh mục ở menu **Danh mục** rồi hỏi lại.", "data": {}, "facts": []}
        pf, b = ctx
        hs = P.health_score(b["positions"], store, b["cash"], pf.margin_debt, health["score"], ft)
        m = re.search(r"giảm\s*(\d+[.,]?\d*)\s*%", ql)
        if m or "đảo chiều" in ql or "ảnh hưởng" in ql:
            shock = -abs(float(m.group(1).replace(",", "."))) if m else -5
            holdings = [{"ticker": t, "market_value": p["qty"] * float(store.raw(t)["close"].iloc[-1])} for t, p in b["positions"].items()]
            st = RK.stress_test(holdings, P.holding_betas(b["positions"], store), b["cash"], shocks=(shock, -10, -20))
            s0 = st[0]
            facts = [f"Nếu VN-Index giảm {abs(shock):.0f}%, danh mục ước tính {s0['portfolio_pct']:+.2f}% ({s0['portfolio_pnl']:,.0f} đồng) theo beta 120 phiên của từng mã."]
            facts += [f"{d['ticker']}: beta {d['beta']}, ước lỗ {d['pnl']:,.0f}" for d in s0["detail"]]
            return {"kind": "stress", "answer": f"{_header()}\n\n**[Dự báo có điều kiện]**\n" + "\n".join(f"- {f}" for f in facts) + "\n\nƯớc tính dựa trên beta lịch sử; trong hoảng loạn tương quan thường tăng nên mức lỗ thực tế có thể lớn hơn.", "data": {"stress": st}, "facts": facts}
        if "tin" in ql:
            news = db.scalars(select(NewsItem).order_by(NewsItem.published_at.desc()).limit(200)).all()
            rel = [n for n in news if set(n.tickers or []) & set(b["positions"])][:8]
            facts = [f"{n.published_at:%d/%m} {n.title} – {n.source} ({n.sentiment}, ảnh hưởng {n.impact}/5)" for n in rel]
            return {"kind": "news", "answer": f"{_header()}\n\n**[Dữ kiện] Tin liên quan các mã đang nắm giữ ({', '.join(b['positions'])})**\n" + ("\n".join(f"- {f}" for f in facts) or "- Không có tin trong cơ sở dữ liệu."), "data": {"news": facts}, "facts": facts}
        facts = [f"Portfolio Health Score {hs['score']}/100; tiền mặt {hs['cash_pct']}%; tương quan trung bình {hs['avg_correlation']}"] + hs["risks"]
        return {"kind": "portfolio", "answer": f"{_header()}\n\n**[Dữ kiện]**\n" + "\n".join(f"- {f}" for f in facts) + "\n\n**[Nhận định]** " + ("Cần xử lý các rủi ro trên trước khi mở thêm vị thế." if hs["risks"] else "Danh mục chưa có rủi ro tập trung đáng kể."), "data": {"health": hs}, "facts": facts}
    # Phân bổ vốn
    amt = _amount(q)
    if amt and ("phân bổ" in ql or "mô phỏng" in ql or "đầu tư" in ql):
        plans = RK.allocation_plans(amt, ft, health["score"])
        facts = []
        for p in plans:
            facts.append(f"{p['name']} (đầu tư {p['invest_pct']}%, tiền mặt {p['cash_pct']}%): " + ", ".join(f"{l['ticker']} {l['quantity']} cp" for l in p["lines"]))
        return {"kind": "allocation", "answer": f"{_header()}\n\n**[Mô phỏng] Phân bổ {amt / 1e6:,.0f} triệu đồng theo ba mức rủi ro**\n" + "\n".join(f"- {f}" for f in facts) + f"\n\nTỷ trọng tối đa tham chiếu theo sức khỏe thị trường {health['score']:.0f}/100. Đây là mô phỏng, không phải khuyến nghị.", "data": {"plans": plans}, "facts": facts}
    # Vượt nền / tín hiệu
    if "vượt nền" in ql or "breakout" in ql or "chuẩn bị" in ql:
        rows = run_preset(ft, 2).sort_values("radar_score", ascending=False).head(10)
        facts = [f"{r['ticker']}: cách đỉnh 20 phiên {r['dist_to_hi20']:+.1f}%, radar {r['radar_score']}, KL {r['vol_ratio']}x" for _, r in rows.iterrows()]
        return {"kind": "screen", "answer": f"{_header()}\n\n**[Dữ kiện] Cổ phiếu đang chuẩn bị vượt nền**\n" + ("\n".join(f"- {f}" for f in facts) or "- Không có mã nào đạt điều kiện."), "data": {"table": rows.to_dict(orient="records")}, "facts": facts}
    if "tín hiệu mua" in ql:
        rows = run_preset(ft, 1).head(10)
        facts = [f"{r['ticker']}: {SIGNAL_TYPES.get(r['signal_type'], r['signal_type'])}, điểm AI {r['ai_score']}, R/R {r['rr_ratio']}" for _, r in rows.iterrows()]
        return {"kind": "screen", "answer": f"{_header()}\n\n**[Dữ kiện] Tín hiệu mua mới (≤2 phiên)**\n" + ("\n".join(f"- {f}" for f in facts) or "- Không có."), "data": {"table": rows.to_dict(orient="records")}, "facts": facts}
    # Dòng tiền ngành
    if "dòng tiền" in ql or "ngành" in ql:
        sec = store.get_analysis("sectors")
        rrg = store.get_analysis("rrg")["items"]
        improving = [i["sector"] for i in rrg if i["quadrant"] == "Improving"]
        leading = [i["sector"] for i in rrg if i["quadrant"] == "Leading"]
        waves = store.get_analysis("waves") or []
        facts = [f"Ngành mạnh nhất: " + ", ".join(f"{r.sector} ({r.score:.0f}, {r.phase})" for r in sec.head(4).itertuples()),
                 f"RRG – Dẫn dắt: {', '.join(leading) or 'không'}; Cải thiện: {', '.join(improving) or 'không'}",
                 f"Ngành chuẩn bị nổi sóng: " + (", ".join(f"{w['sector']} ({w['criteria_met']}/7 tiêu chí)" for w in waves[:3]) or "chưa phát hiện")]
        return {"kind": "sector", "answer": f"{_header()}\n\n**[Dữ kiện]**\n" + "\n".join(f"- {f}" for f in facts) + "\n\n**[Nhận định]** Dòng tiền có xu hướng luân chuyển từ nhóm Weakening sang nhóm Improving; ưu tiên theo dõi cổ phiếu dẫn đầu trong các ngành Cải thiện.", "data": {"sectors": sec.head(10).drop(columns=["tickers"]).to_dict(orient="records"), "waves": waves}, "facts": facts}
    # Thị trường hôm nay
    if "thị trường" in ql or "hôm nay" in ql or "đáng chú ý" in ql:
        br = build_briefing()
        return {"kind": "market", "answer": f"{_header()}\n\n**[Dữ kiện & nhận định]**\n" + "\n\n".join(br["paragraphs"]), "data": br["facts"], "facts": br["paragraphs"]}
    # Lọc bằng ngôn ngữ tự nhiên (mặc định)
    parsed = parse_natural(q)
    try:
        mask = evaluate(ft, parsed["conditions"]) if parsed["conditions"]["children"] else pd.Series(True, index=ft.index)
        rows = ft.loc[mask].sort_values(parsed["sort"], ascending=not parsed["sort_desc"]).head(parsed["limit"])
    except Exception as exc:
        return {"kind": "error", "answer": f"Không hiểu điều kiện: {exc}", "data": {}, "facts": []}
    facts = [_fmt_row(r) for _, r in rows.head(10).iterrows()]
    return {"kind": "nl_screen", "answer": f"{_header()}\n\nĐiều kiện đã hiểu: {parsed['understood']}\n\n**[Dữ kiện] {len(rows)} mã phù hợp**\n" + ("\n".join(f"- {f}" for f in facts) or "- Không có mã nào."),
            "data": {"understood": parsed, "table": rows.to_dict(orient="records")}, "facts": facts}


async def ask(db: Session, q: str, user_id: int | None) -> dict:
    base = answer_rules(db, q, user_id)
    base["llm_used"] = False
    if llm.available() and base["kind"] not in ("glossary", "error"):
        ctx = "DỮ LIỆU (đã tính bằng mã, nguồn: hệ thống StockVision, " + _header() + "):\n" + "\n".join(f"- {f}" for f in base.get("facts", []))
        txt = await llm.complete("Diễn giải DỮ LIỆU bên dưới để trả lời câu hỏi. Không thêm số liệu ngoài DỮ LIỆU.", f"{ctx}\n\nCÂU HỎI: {q}")
        if txt:
            base["answer"] = txt
            base["llm_used"] = True
    return base
