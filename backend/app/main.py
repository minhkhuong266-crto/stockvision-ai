"""StockVision AI – API chính (FastAPI)."""
from __future__ import annotations

import asyncio
import json
import logging
import warnings
from contextlib import asynccontextmanager
from datetime import datetime

from fastapi import FastAPI, WebSocket, WebSocketDisconnect, Depends
from fastapi.middleware.cors import CORSMiddleware

from .config import get_settings
from .database import SessionLocal
from .security import rate_limiter
from .bootstrap import init_db, refresh_if_new_session, startup
from .services.store import store
from .services.alerts import run_alert_cycle
from .routers import auth, market, sectors, stocks, signals, portfolio, misc

warnings.filterwarnings("ignore", category=FutureWarning)
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
log = logging.getLogger("stockvision")
settings = get_settings()


async def _scheduler():
    """Tác vụ nền mỗi 5 phút: với nguồn thật, nạp phiên mới khi nguồn đã có; rồi chạy chu kỳ cảnh báo."""
    while True:
        await asyncio.sleep(300)
        try:
            await asyncio.to_thread(refresh_if_new_session)
        except Exception as exc:  # pragma: no cover
            log.warning("Lỗi tự đồng bộ phiên mới: %s", exc)
        try:
            db = SessionLocal()
            run_alert_cycle(db)
            db.close()
        except Exception as exc:  # pragma: no cover
            log.warning("Lỗi chu kỳ cảnh báo: %s", exc)


DEFAULT_JWT_SECRET = "doi-khoa-nay-truoc-khi-trien-khai"


def _check_production_config() -> None:
    """Không cho chạy production với khóa ký mặc định/quá ngắn: ai biết khóa cũng tự tạo được token quản trị."""
    if settings.is_production and (settings.jwt_secret == DEFAULT_JWT_SECRET or len(settings.jwt_secret) < 32):
        raise RuntimeError("ENVIRONMENT=production yêu cầu JWT_SECRET ngẫu nhiên dài tối thiểu 32 ký tự "
                           "(tạo bằng: python -c \"import secrets; print(secrets.token_urlsafe(48))\")")
    if settings.is_production and not settings.email_enabled:
        log.warning("Chưa cấu hình SMTP: đăng ký không xác thực email và chưa tự đặt lại mật khẩu được (xem docs/tai-khoan.md).")


def _load_data() -> dict:
    info = startup()
    if store.state.raw:
        db = SessionLocal()
        try:
            run_alert_cycle(db)
        finally:
            db.close()
    return info


async def _load_data_bg():
    try:
        log.info("Sẵn sàng: %s", await asyncio.to_thread(_load_data))
    except Exception:  # pragma: no cover
        log.exception("Khởi tạo dữ liệu nền thất bại")


@asynccontextmanager
async def lifespan(app: FastAPI):
    log.info("Khởi động %s v%s – nguồn dữ liệu: %s", settings.app_name, settings.app_version, settings.data_provider)
    _check_production_config()
    tasks = []
    if settings.startup_blocking:
        log.info("Sẵn sàng: %s", await asyncio.to_thread(_load_data))
    else:
        # Mở cổng ngay (tài khoản dùng được liền), đồng bộ + tính toán chạy nền; API phân tích trả 503 tới khi xong.
        await asyncio.to_thread(init_db)
        tasks.append(asyncio.create_task(_load_data_bg()))
    tasks.append(asyncio.create_task(_scheduler()))
    yield
    for t in tasks:
        t.cancel()


app = FastAPI(title=settings.app_name, version=settings.app_version, lifespan=lifespan, dependencies=[Depends(rate_limiter)],
              description="API phân tích, dự báo và hỗ trợ ra quyết định đầu tư chứng khoán Việt Nam. Mọi phản hồi kèm `meta` ghi nguồn, chế độ (DEMO/REAL) và thời điểm dữ liệu.")
# Xác thực bằng header Authorization (không dùng cookie) nên cho phép mọi nguồn ("*") không mở đường cho CSRF.
_cors_any = "*" in settings.cors_list
app.add_middleware(CORSMiddleware, allow_origins=["*"] if _cors_any else settings.cors_list, allow_credentials=not _cors_any,
                   allow_methods=["*"], allow_headers=["*"], max_age=86400)
for r in (auth.router, market.router, sectors.router, stocks.router, signals.router, portfolio.router, misc.router):
    app.include_router(r)


@app.get("/api/health")
def healthcheck():
    return {"status": "ok", "time": datetime.utcnow().isoformat(), "data": store.meta(), "ready": store.get_analysis("features") is not None}


@app.websocket("/ws/quotes")
async def ws_quotes(ws: WebSocket):
    """Phát lại nến 1 phút của phiên gần nhất dưới dạng luồng giá (DEMO) – với nguồn thật thay bằng WebSocket nhà cung cấp."""
    await ws.accept()
    try:
        msg = await ws.receive_text()
        tickers = [t.upper() for t in json.loads(msg).get("tickers", [])][:20]
        from .analysis.radar import store_intraday
        series = {t: store_intraday(store, t) for t in tickers if store.raw(t) is not None}
        n = max((len(s) for s in series.values()), default=0)
        for i in range(0, n, 3):
            payload = {"ts": datetime.utcnow().isoformat(), "mode": store.meta()["mode"], "quotes": []}
            for t, s in series.items():
                if i < len(s):
                    row = s.iloc[i]
                    ref = float(store.raw(t)["close"].iloc[-2])
                    payload["quotes"].append({"ticker": t, "time": row["time"].strftime("%H:%M"), "price": float(row["close"]), "volume": float(s["volume"].iloc[: i + 1].sum()),
                                              "change_pct": round((float(row["close"]) / ref - 1) * 100, 2)})
            await ws.send_json(payload)
            await asyncio.sleep(1.0)
        await ws.send_json({"done": True})
    except WebSocketDisconnect:
        return
    except Exception as exc:  # pragma: no cover
        await ws.send_json({"error": str(exc)})
