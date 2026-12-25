from __future__ import annotations

from functools import lru_cache

from ..config import get_settings
from .base import DataProvider


@lru_cache
def get_provider() -> DataProvider:
    s = get_settings()
    name = s.data_provider.strip().lower()
    if name == "vnstock":
        from .vnstock_provider import VnstockProvider
        return VnstockProvider()
    if name == "public":
        from .public_provider import PublicProvider
        return PublicProvider()
    if name != "demo":
        # Gõ sai tên nguồn mà lặng lẽ chạy dữ liệu mô phỏng thì người dùng tưởng đang xem dữ liệu thật.
        raise RuntimeError(f"DATA_PROVIDER={s.data_provider!r} không hợp lệ. Giá trị dùng được: demo, public, vnstock.")
    from .demo import DemoProvider
    return DemoProvider(seed=s.demo_seed, years=s.demo_years)
