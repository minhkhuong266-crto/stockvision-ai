from __future__ import annotations

from fastapi import HTTPException

from ..services.store import store
from ..services.engine import clean


def meta() -> dict:
    return store.meta()


def wrap(data, **extra) -> dict:
    return clean({"meta": {**meta(), **extra}, "data": data})


def need_ticker(ticker: str) -> str:
    t = ticker.upper()
    if store.instrument(t) is None:
        raise HTTPException(status_code=404, detail=f"Không tìm thấy mã {t}")
    return t


def analysis(key: str):
    v = store.get_analysis(key)
    if v is None:
        raise HTTPException(status_code=503, detail="Hệ thống đang tính toán, thử lại sau vài giây")
    return v
