# Ước tính chi phí vận hành hàng tháng

Giá tham khảo tháng 12/2026, quy đổi 1 USD ≈ 26.000 đồng. Chi phí thực tế thay đổi theo nhà cung cấp; cần kiểm tra lại trước khi quyết định.

## Phương án 1 – Máy cá nhân Windows (0 đồng)
| Khoản | Chi phí |
|---|---|
| Phần mềm (Python, Node, SQLite) | 0 |
| Dữ liệu DEMO, hoặc vnstock 6 với khóa Open API miễn phí của CTCK (SSI/DNSE/TCBS/FHSC, theo điều khoản từng nguồn) | 0 |
| Trợ lý AI chạy quy tắc (không LLM) hoặc Ollama cục bộ | 0 |
| Điện/máy tính bật trong giờ giao dịch | không đáng kể |
| **Tổng** | **0 đồng** |

## Phương án 2 – VPS cá nhân + LLM đám mây
| Khoản | Mức | Ước tính/tháng |
|---|---|---|
| VPS 2 vCPU / 4 GB (Vultr, DigitalOcean, Hetzner, hoặc VN như Viettel IDC, BKHOST) | 1 máy | 150.000 – 350.000 đ |
| Tên miền `.vn` / `.com` | 1 | 20.000 – 70.000 đ (trả năm) |
| Chứng chỉ HTTPS (Let's Encrypt qua Caddy) | | 0 |
| Sao lưu ngoài (Backblaze B2 ~5 GB) | | < 10.000 đ |
| LLM: Claude Haiku 5.5 hoặc GPT-4o-mini, ~300 câu hỏi/tháng × ~4.000 token | | 15.000 – 60.000 đ |
| LLM: Claude Sonnet 5.6 cùng mức dùng | | 80.000 – 250.000 đ |
| Telegram Bot | | 0 |
| **Tổng (dùng Haiku/4o-mini)** | | **≈ 200.000 – 500.000 đ** |

## Phương án 3 – Dữ liệu thật trả phí
| Nguồn (tham khảo) | Ghi chú | Ước tính/tháng |
|---|---|---|
| vnstock 6 (bản Cộng đồng) + khóa Open API của CTCK | miễn phí cho cá nhân; hạn mức và phạm vi do nguồn đặt; BCTC chỉ ở FHSC | 0 |
| SSI FastConnect Data | cần mở tài khoản SSI; gói dữ liệu real-time cho khách hàng | 0 – theo thỏa thuận |
| DNSE / EntradeX API | khách hàng mở tài khoản | 0 – theo thỏa thuận |
| FireAnt / Vietstock / Fiintrade gói dữ liệu | gói cá nhân | 300.000 – 2.000.000 đ |
| Dữ liệu BCTC chuẩn hóa (FiinPro, Wichart) | gói chuyên nghiệp | 1.000.000 – 5.000.000+ đ |

## Phương án 4 – Vận hành nhiều người dùng (tham khảo)
VPS 4 vCPU / 8 GB (500.000 – 900.000 đ) + PostgreSQL quản lý (≈ 400.000 đ) + LLM theo số người dùng (≈ 50.000 đ/người hoạt động) + dữ liệu thật thương mại. Khoảng **2 – 8 triệu đồng/tháng** cho vài chục người dùng, chưa gồm chi phí pháp lý nếu cung cấp dịch vụ tư vấn.

## Mẹo giảm chi phí
- Bật LLM chỉ cho câu hỏi dạng diễn giải; câu hỏi số liệu đã được lớp quy tắc trả lời miễn phí.
- Giữ `DEMO_YEARS=3`, vũ trụ 62 mã; mở rộng toàn sàn mới cần RAM lớn hơn.
- Sao lưu nén `pg_dump -Fc` chỉ vài chục MB.
