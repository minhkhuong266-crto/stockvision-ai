# Đổi nhà cung cấp mô hình ngôn ngữ (LLM)

Trợ lý AI hoạt động theo hai lớp:
1. **Lớp quy tắc + dữ liệu** (`services/copilot.py`): nhận diện ý định (thị trường, ngành, phân tích mã, so sánh, vì sao tăng/giảm, danh mục, stress test, phân bổ vốn, lọc tự nhiên, thuật ngữ), tính toán bằng Python và tạo câu trả lời có cấu trúc `[Dữ kiện] / [Nhận định] / [Dự báo]`. Lớp này luôn chạy, kể cả khi không có LLM.
2. **Lớp diễn giải LLM** (`services/llm.py`): nếu cấu hình, LLM viết lại phần giải thích dựa trên **đúng** dữ kiện lớp 1 cung cấp, với system prompt chứa 7 quy định bắt buộc (không tự tạo số liệu/nguồn, ghi thời điểm, tách dữ kiện – nhận định – dự báo, nói rõ khi thiếu dữ liệu, không khuyến nghị cá nhân hóa, không cam kết lợi nhuận). Nếu LLM lỗi hoặc hết hạn mức, hệ thống trả câu trả lời lớp 1 (trường `llm_used=false`).

## Cấu hình (`backend/.env`)
| Nhà cung cấp | LLM_PROVIDER | LLM_MODEL (ví dụ) | LLM_BASE_URL |
|---|---|---|---|
| Anthropic Claude | `anthropic` | `claude-sonnet-5-6` (mặc định), `claude-haiku-5-5` (rẻ), `claude-opus-5-6` | để trống |
| OpenAI | `openai` | `gpt-4o-mini` (mặc định) | để trống |
| Google Gemini (OpenAI-compatible) | `openai_compatible` | `gemini-2.5-flash` | `https://generativelanguage.googleapis.com/v1beta/openai` |
| Groq | `openai_compatible` | `llama-3.3-70b-versatile` | `https://api.groq.com/openai/v1` |
| Ollama (chạy cục bộ, miễn phí) | `openai_compatible` | `qwen2.5:7b` | `http://localhost:11434/v1` (LLM_API_KEY đặt giá trị bất kỳ, ví dụ `ollama`) |
| vLLM / LM Studio | `openai_compatible` | tên mô hình đã nạp | địa chỉ máy chủ `/v1` |

```
LLM_PROVIDER=anthropic
LLM_API_KEY=sk-ant-...
LLM_MODEL=claude-sonnet-5-6
```
Khởi động lại backend. Kiểm tra `GET /api/copilot/status` → `configured: true`, hoặc xem thẻ trạng thái ở màn hình **Trợ lý AI**.

## Thêm nhà cung cấp mới
Trong `services/llm.py::complete()` thêm nhánh `elif provider == "ten_moi":` gọi HTTP bằng `httpx` và trả về chuỗi văn bản. Giữ nguyên `SYSTEM_RULES`. Không thay đổi `copilot.py` vì dữ kiện luôn do mã tính.

## Chi phí và bảo mật
- Mỗi câu hỏi gửi tối đa ~900 token trả lời và vài nghìn token ngữ cảnh → vài trăm đồng đến vài nghìn đồng/câu tùy mô hình (xem `chi-phi-van-hanh.md`).
- Khóa API chỉ nằm ở backend, không bao giờ gửi xuống trình duyệt.
- Dữ liệu danh mục cá nhân được gửi tới LLM dưới dạng dữ kiện tóm tắt khi người dùng hỏi về danh mục; nếu không muốn, dùng Ollama cục bộ hoặc để `LLM_PROVIDER=none`.
