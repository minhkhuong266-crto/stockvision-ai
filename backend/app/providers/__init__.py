from __future__ import annotations

from functools import lru_cache

from ..config import get_settings
from .base import DataProvider


@lru_cache
def get_provider() -> DataProvider:
    s = get_settings()
    if s.data_provider.lower() == "vnstock":
        from .vnstock_provider import VnstockProvider
        return VnstockProvider()
    from .demo import DemoProvider
    return DemoProvider(seed=s.demo_seed, years=s.demo_years)
