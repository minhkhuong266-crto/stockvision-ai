"""Kiểm thử tích hợp API (khởi động đầy đủ với dữ liệu DEMO)."""
import pytest


def test_health_and_meta(client):
    r = client.get("/api/health")
    assert r.status_code == 200 and r.json()["status"] == "ok"
    r = client.get("/api/market/indices")
    body = r.json()
    assert body["meta"]["mode"] == "DEMO" and body["meta"]["is_demo"] is True
    codes = {i["code"] for i in body["data"]}
    assert {"VNINDEX", "VN30", "HNXINDEX", "UPCOM", "VN100", "VNMID", "VNSML", "VN30F1M"} <= codes


def test_market_health_score_and_weights(client):
    d = client.get("/api/market/health").json()["data"]["current"]
    assert 0 <= d["score"] <= 100
    assert sum(d["weights"].values()) == 100
    assert len(d["components"]) == 6
    assert d["label"]


def test_cycle_forecast_reversal(client):
    c = client.get("/api/market/cycle").json()["data"]
    assert 1 <= c["phase"] <= 9 and len(c["phases"]) == 9
    f = client.get("/api/market/forecast").json()["data"]
    assert "horizons" in f or "forecasts" in f or isinstance(f, dict)
    assert client.get("/api/market/reversal").status_code == 200
    for p in ("intraday", "1d", "1w", "1m", "3m", "6m", "1y"):
        assert client.get(f"/api/market/heatmap?period={p}").status_code == 200
    assert client.get("/api/market/heatmap?period=xx").status_code == 422


def test_sectors_and_rrg(client):
    s = client.get("/api/sectors").json()["data"]
    assert len(s) >= 20
    rrg = client.get("/api/sectors/rrg").json()["data"]
    assert client.get("/api/sectors/waves").status_code == 200
    assert rrg
    name = s[0]["sector"] if isinstance(s, list) and "sector" in s[0] else s[0]["name"]
    assert client.get(f"/api/sectors/{name}").status_code == 200


def test_stock_endpoints(client):
    for path in ("overview", "fundamentals", "valuation", "flow", "news", "signals"):
        r = client.get(f"/api/stocks/FPT/{path}")
        assert r.status_code == 200, path
    ov = client.get("/api/stocks/FPT/overview").json()["data"]
    assert ov["rating"]["grade"] in {"A+", "A", "B+", "B", "C", "D", "E"}
    assert len(ov["rating"]["components"]) == 8
    for tf in ("1m", "5m", "15m", "30m", "1h", "4h", "1D", "1W", "1M"):
        r = client.get(f"/api/stocks/FPT/candles?tf={tf}&limit=50")
        assert r.status_code == 200, tf
        assert len(r.json()["data"]["candles"]) > 0
    assert client.get("/api/stocks/KHONGCO/overview").status_code == 404
    assert client.get("/api/stocks/search?q=fp").json()["data"][0]["ticker"] == "FPT"


def test_signals_and_performance(client):
    body = client.get("/api/signals?days=60").json()["data"]
    sig = body["items"]
    assert isinstance(sig, list) and "summary" in body
    if sig:
        s = sig[0]
        assert s["id"].startswith("SV-") and s["algo_version"]
        assert client.get(f"/api/signals/{s['id']}").status_code == 200
    assert client.get("/api/signals/open").status_code == 200
    assert client.get("/api/performance").status_code == 200
    assert client.get("/api/radar").status_code == 200


def test_screener(client):
    presets = client.get("/api/screener/presets").json()["data"]
    assert len(presets["presets"]) == 30
    assert client.get("/api/screener/presets/1").status_code == 200
    r = client.post("/api/screener/custom", json={"conditions": {"op": "and", "children": [{"field": "pe", "op": "<", "value": 15}, {"field": "roe", "op": ">", "value": 10}]}})
    assert r.status_code == 200
    r = client.post("/api/screener/custom", json={"conditions": {"field": "xxx", "op": "<", "value": 1}})
    assert r.status_code == 400
    r = client.post("/api/screener/natural", json={"query": "cổ phiếu ngân hàng P/E dưới 12"})
    assert r.status_code == 200 and "conditions" in r.json()["data"]


def test_auth_flow(client):
    body = {"email": "test.user@example.com", "password": "MatKhau123!", "full_name": "Người kiểm thử", "accept_terms": True}
    r = client.post("/api/auth/register", json=body)
    assert r.status_code == 200, r.text
    assert r.json()["need_verify"] is True and "token" not in r.json()
    r = client.post("/api/auth/verify-email", json={"email": "test.user@example.com", "code": r.json()["dev_code"]})
    assert r.status_code == 200, r.text
    tok = r.json()["token"]
    h = {"Authorization": f"Bearer {tok}"}
    assert client.get("/api/auth/me", headers=h).json()["email"] == "test.user@example.com"
    assert client.post("/api/auth/register", json={**body, "full_name": "x"}).status_code == 400
    assert client.post("/api/auth/register", json={**body, "email": "khong-phai-email"}).status_code == 422
    assert client.post("/api/auth/login", data={"username": "test.user@example.com", "password": "sai"}).status_code == 401
    assert client.get("/api/portfolios").status_code == 401
    assert client.request("DELETE", "/api/auth/me", headers=h, json={"password": "sai-mat-khau"}).status_code == 400
    assert client.request("DELETE", "/api/auth/me", headers=h, json={"password": "MatKhau123!"}).status_code == 200
    assert client.get("/api/auth/me", headers=h).status_code == 401


def test_portfolio_and_risk(client, user_headers):
    pfs = client.get("/api/portfolios", headers=user_headers).json()["data"]
    assert pfs, "tài khoản demo phải có danh mục mẫu"
    pid = pfs[0]["id"]
    d = client.get(f"/api/portfolios/{pid}", headers=user_headers).json()["data"]
    assert d["equity"] > 0 and len(d["positions"]) >= 4
    assert 0 <= d["health"]["score"] <= 100
    r = client.post(f"/api/portfolios/{pid}/transactions", headers=user_headers, json={"ticker": "MWG", "side": "buy", "quantity": 100, "price": 50000, "trade_date": "2026-12-01"})
    assert r.status_code == 200
    csv = "ticker,side,quantity,price,trade_date\nFPT,buy,100,100000,2026-11-01\n"
    r = client.post(f"/api/portfolios/{pid}/import", headers=user_headers, files={"file": ("tx.csv", csv, "text/csv")})
    assert r.status_code == 200 and r.json()["imported"] == 1
    d2 = client.get(f"/api/portfolios/{pid}", headers=user_headers).json()["data"]
    assert len(d2["transactions"]) == len(d["transactions"]) + 2
    r = client.post("/api/risk/position-size", json={"total_equity": 500e6, "risk_pct": 0.01, "entry": 50000, "stop": 46000})
    assert r.status_code == 200 and r.json()["data"]["quantity"] > 0
    r = client.post("/api/risk/stress", json={"holdings": [{"ticker": "FPT", "market_value": 100e6}], "cash": 50e6})
    assert r.status_code == 200 and len(r.json()["data"]) == 4
    assert client.post("/api/risk/allocate", json={"amount": 100e6}).status_code == 200


def test_backtest_paper_journal_alerts(client, user_headers):
    r = client.post("/api/backtest/run", headers=user_headers, json={"strategies": ["breakout"], "tickers": ["FPT", "HPG", "VCB", "SSI", "MWG"], "walk_forward": False})
    assert r.status_code == 200, r.text
    d = r.json()["data"]
    assert "summary" in d and "bias_controls" in d and "equity_curve" in d
    assert client.get("/api/backtest/runs", headers=user_headers).json()["data"]
    assert len(client.get("/api/backtest/strategies").json()["data"]["strategies"]) == 14

    r = client.post("/api/paper/orders", headers=user_headers, json={"ticker": "FPT", "side": "buy", "quantity": 100, "order_type": "MP"})
    assert r.status_code == 200, r.text
    r = client.post("/api/paper/orders", headers=user_headers, json={"ticker": "FPT", "side": "sell", "quantity": 100, "order_type": "MP"})
    assert r.status_code == 200 and r.json()["data"]["status"] == "rejected" and "T+2" in r.json()["data"]["reason"]
    r = client.post("/api/paper/orders", headers=user_headers, json={"ticker": "FPT", "side": "buy", "quantity": 150, "order_type": "MP"})
    assert r.json()["data"]["status"] == "rejected"  # không phải bội số lô 100
    assert client.get("/api/paper", headers=user_headers).json()["data"]["positions"]

    r = client.post("/api/journal", headers=user_headers, json={"ticker": "FPT", "side": "buy", "trade_date": "2026-12-01", "price": 100000, "quantity": 100, "reason": "Vượt nền", "emotion": "bình tĩnh", "followed_plan": True})
    assert r.status_code == 200, r.text
    j = client.get("/api/journal", headers=user_headers).json()["data"]
    assert "analysis" in j and "discipline_score" in j["analysis"]

    r = client.post("/api/alerts/rules", headers=user_headers, json={"name": "FPT vượt 100k", "kind": "price_above", "ticker": "FPT", "params": {"price": 100000}, "channels": ["in_app"]})
    assert r.status_code == 200, r.text
    assert client.post("/api/alerts/run", headers=user_headers).status_code == 200
    assert client.get("/api/alerts", headers=user_headers).status_code == 200


def test_copilot_rule_based(client, user_headers):
    for q in ("Thị trường hôm nay thế nào?", "Phân tích FPT", "So sánh HPG và HSG", "RSI là gì?", "Tìm cổ phiếu ngân hàng P/E dưới 12"):
        r = client.post("/api/copilot/ask", headers=user_headers, json={"question": q})
        assert r.status_code == 200, q
        d = r.json()["data"]
        assert d["answer"] and d["as_of"]
    assert client.get("/api/copilot/history", headers=user_headers).json()["data"]


def test_admin(client, admin_headers, user_headers):
    assert client.get("/api/admin/overview", headers=user_headers).status_code == 403
    assert client.get("/api/admin/overview", headers=admin_headers).status_code == 200
    bad = {"market_health": {"trend": 50, "breadth": 20, "money_flow": 20, "liquidity": 15, "sector": 10, "risk": 10}}
    assert client.put("/api/admin/weights", headers=admin_headers, json=bad).status_code == 400
    good = {"market_health": {"trend": 25, "breadth": 20, "money_flow": 20, "liquidity": 15, "sector": 10, "risk": 10}}
    assert client.put("/api/admin/weights", headers=admin_headers, json=good).status_code == 200
    sysinfo = client.get("/api/system").json()["data"]
    assert sysinfo["weights"]["market_health"]["trend"] == 25
