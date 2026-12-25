"""Lớp gọi mô hình ngôn ngữ có thể thay nhà cung cấp (anthropic | openai | openai_compatible | none).

Quy định bắt buộc được đưa vào system prompt: không tự tạo số liệu, không tạo nguồn giả, ghi thời gian dữ liệu,
phân biệt dữ kiện / nhận định / dự báo, báo rõ khi thiếu dữ liệu. Mọi phép tính được thực hiện bằng mã (ở copilot), LLM chỉ diễn giải.
"""
from __future__ import annotations

import httpx

from ..config import get_settings

SYSTEM_RULES = """Bạn là trợ lý đầu tư của StockVision AI, trả lời bằng tiếng Việt, ngắn gọn, có cấu trúc.
QUY ĐỊNH BẮT BUỘC:
1. Chỉ dùng số liệu trong phần DỮ LIỆU được cung cấp. Không tự tạo số liệu tài chính, không suy đoán giá hiện tại.
2. Không tạo nguồn tin hoặc đường dẫn. Nếu dữ liệu có ghi nguồn/thời điểm thì nhắc lại.
3. Luôn ghi thời điểm cập nhật dữ liệu và nhãn DEMO nếu dữ liệu là mô phỏng.
4. Phân biệt rõ: [Dữ kiện] - [Nhận định] - [Dự báo]. Nêu mức độ bất định.
5. Nếu thiếu dữ liệu để trả lời, nói rõ thiếu gì thay vì đoán.
6. Không đưa khuyến nghị mua/bán cá nhân hóa; trình bày kịch bản và điều kiện để người dùng tự quyết định.
7. Không cam kết lợi nhuận hay tỷ lệ thắng."""


def available() -> bool:
    s = get_settings()
    return s.llm_provider.lower() != "none" and bool(s.llm_api_key)


async def complete(system_extra: str, user_prompt: str, max_tokens: int = 900) -> str | None:
    """Trả về văn bản hoặc None nếu không cấu hình / lỗi (người gọi sẽ dùng câu trả lời quy tắc)."""
    s = get_settings()
    if not available():
        return None
    provider = s.llm_provider.lower()
    system = SYSTEM_RULES + "\n" + system_extra
    try:
        async with httpx.AsyncClient(timeout=60) as client:
            if provider == "anthropic":
                model = s.llm_model or "claude-sonnet-5-6"
                r = await client.post((s.llm_base_url or "https://api.anthropic.com") + "/v1/messages",
                                      headers={"x-api-key": s.llm_api_key, "anthropic-version": "2023-06-01", "content-type": "application/json"},
                                      json={"model": model, "max_tokens": max_tokens, "system": system, "messages": [{"role": "user", "content": user_prompt}]})
                r.raise_for_status()
                data = r.json()
                return "".join(b.get("text", "") for b in data.get("content", []) if b.get("type") == "text")
            # openai và các API tương thích (Gemini OpenAI-compatible, Groq, Ollama, vLLM, ...)
            base = s.llm_base_url or "https://api.openai.com/v1"
            model = s.llm_model or "gpt-4o-mini"
            r = await client.post(base.rstrip("/") + "/chat/completions", headers={"Authorization": f"Bearer {s.llm_api_key}"},
                                  json={"model": model, "max_tokens": max_tokens, "messages": [{"role": "system", "content": system}, {"role": "user", "content": user_prompt}]})
            r.raise_for_status()
            return r.json()["choices"][0]["message"]["content"]
    except Exception:
        return None


def status() -> dict:
    s = get_settings()
    return {"provider": s.llm_provider, "configured": available(), "model": s.llm_model, "base_url": s.llm_base_url,
            "note": "Khi chưa cấu hình, trợ lý dùng câu trả lời dựa trên quy tắc và dữ liệu trong hệ thống."}
