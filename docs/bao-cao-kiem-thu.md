# Báo cáo kiểm thử – 2026-12-24

Môi trường: Windows 11 Pro, Python 3.14.3, Node 25.9, SQLite, dữ liệu DEMO seed 99 (kiểm thử tự động dùng `DEMO_YEARS=2` để chạy nhanh).

## 1. Kiểm thử tự động backend (pytest)
Lệnh: `cd backend; pytest` → **34 passed, 0 failed** (lần chạy cuối sau toàn bộ sửa lỗi).

| Tệp | Số ca | Nội dung |
|---|---|---|
| `tests/test_indicators.py` | 10 | SMA/EMA khớp pandas; RSI trong [0,100] và =100 khi chỉ tăng; MACD histogram = MACD − signal; Bollinger upper ≥ mid ≥ lower; ATR dương; ADX trong [0,100]; `enrich()` tạo đủ cột; hỗ trợ/kháng cự bao quanh giá; mẫu nến hợp lệ |
| `tests/test_risk_portfolio.py` | 7 | Khối lượng theo % rủi ro làm tròn lô 100 và không vượt tiền mặt; kế hoạch dừng lỗ; tỷ trọng theo sức khỏe thị trường tăng dần; stress test đúng dấu/độ lớn; giá vốn bình quân có phí; bán tính thuế và lãi thực hiện; cổ tức/chia tách đổi số lượng và tiền |
| `tests/test_screener.py` | 5 | 30 bộ lọc sẵn chạy không lỗi; AND/OR/NOT lồng nhau; so sánh `between`/`in`; mô tả điều kiện tiếng Việt; phân tích câu tự nhiên ra đúng trường/toán tử |
| `tests/test_api.py` | 12 | `/api/health` + meta DEMO; đăng ký/đăng nhập/me/đổi chế độ/xóa tài khoản; thị trường (indices, health, cycle, forecast, heatmap, briefing, today); ngành + RRG + waves; cổ phiếu (list, search ưu tiên khớp mã, candles mọi khung, overview, fundamentals, valuation POST, flow, news, signals); tín hiệu + hiệu suất + radar; bộ lọc 3 dạng; danh mục (tạo, giao dịch, nhập CSV, chi tiết, stress, allocate); giao dịch ảo (khớp, từ chối lẻ lô, từ chối bán trước T+2); nhật ký; cảnh báo (tạo luật, chạy, đọc); copilot có `as_of`/`is_demo`; backtest có `bias_controls`; admin (trọng số sai tổng bị từ chối 400, đúng tổng được lưu, recompute, overview, 403 với user thường) |

Lỗi phát hiện và đã sửa nhờ kiểm thử: RSI trả NaN khi không có phiên giảm; tìm kiếm "fp" trả FRT trước FPT; admin lưu được trọng số tổng ≠ 100; câu trả lời copilot thiếu `as_of`.

## 2. Kiểm thử thủ công giao diện (trình duyệt, dev server, đăng nhập `demo@stockvision.local`)
| Màn hình | Kết quả |
|---|---|
| Đăng nhập/Đăng ký | Đăng nhập tài khoản thử → chuyển về Tổng quan, token lưu, menu đổi tên người dùng |
| Tổng quan | 8 chỉ số + sparkline, gauge 72 "Tăng trưởng mạnh", 6 thành phần, độ rộng, lịch sử 60 phiên, bản tin, chu kỳ giai đoạn 5, cảnh báo phân phối, heatmap 7 kỳ, "Hôm nay nên làm gì?" |
| Thị trường | Chọn 8 chỉ số, nến phút, 4 tab; dự báo hiện 3 kịch bản và **ẩn xác suất** kèm lý do "35,0 % không vượt cơ sở 36,4 % + 2 điểm" (đúng yêu cầu) |
| Dòng tiền | Bảng 24 ngành sắp xếp được, 4 ô tóm tắt |
| Sóng ngành | RRG 4 góc với vệt lịch sử (sau sửa thang: 95–116), ngành nổi sóng |
| Radar AI | Phân bố dải điểm, bảng 62 mã, lọc theo mức độ/ngành |
| Tín hiệu | 179 tín hiệu 30 ngày, bộ lọc loại/chiến lược/trạng thái, chi tiết tín hiệu (đã sửa lỗi tiêu đề thẻ bị ép hẹp) |
| Bộ lọc | 30 bộ lọc sẵn theo nhóm với số mã, bộ lọc tùy chỉnh, ngôn ngữ tự nhiên |
| Cổ phiếu FPT (7 tab) | Giá, Rating D 44/100 với 8 tiêu chí, tín hiệu, radar, smart money; tab Kỹ thuật nến 1D 250 phiên + MA + hỗ trợ/kháng cự |
| Định giá, Doanh nghiệp, Biểu đồ | Hiển thị đúng với FPT/VCB (ngân hàng dùng thu nhập thặng dư) |
| Danh mục | Danh mục mẫu 300 triệu, 5 mã, tabs Tổng quan/Giao dịch/Rủi ro |
| Quản trị vốn | Gauge tỷ trọng 90 %, checklist đối chiếu danh mục, máy tính khối lượng |
| Giao dịch ảo | Tài khoản 100 triệu, 2 vị thế, lệnh MP/LO |
| Nhật ký | Phân tích 7 hành vi, điểm kỷ luật, báo cáo tuần/tháng |
| Cảnh báo | 16 sự kiện chưa đọc, quy tắc, chạy kiểm tra |
| Tin tức | 142 tin DEMO có nhãn, bộ lọc, biểu đồ cảm xúc |
| Trợ lý AI | Lịch sử hội thoại, câu trả lời tách Dữ kiện/Nhận định, trạng thái "Chưa cấu hình LLM" |
| Backtest | Biểu mẫu đầy đủ, chạy walk-forward trả biểu đồ/bảng (kiểm bởi tác tử phụ) |
| Hiệu suất AI | 431 tín hiệu đã đóng, tỉ lệ thắng 40,4 %, cảnh báo trung thực về dữ liệu DEMO |
| Cài đặt | 5 tab; mục chưa khả dụng (đổi mật khẩu riêng, Google, 2FA) ghi rõ |
| Mobile 375×812 | Thanh dưới 5 mục, thẻ chỉ số xếp 2 cột, không tràn ngang |
| Kiểu dữ liệu | `npx tsc --noEmit` → 0 lỗi trên toàn bộ frontend |

Lỗi phát hiện và đã sửa khi kiểm thử giao diện: thang RRG quá rộng (±400), Supertrend luôn null, kiểu trường chuỗi trong bộ lọc báo "number", tiêu đề thẻ bị ép hẹp khi bộ lọc dài, đường tài sản danh mục bắt đầu từ chuỗi 0 làm mất chỉ số hiệu suất, backtest thiếu Sortino/lợi suất tháng.

## 3. Chưa kiểm thử
- Docker Compose (máy phát triển không có Docker).
- Nguồn dữ liệu `vnstock` (cần mạng và thư viện; adapter viết theo tài liệu công khai).
- Gửi Telegram thật (cần token).
- Kiểm thử e2e tự động (Playwright) và unit test frontend (Vitest) chưa thiết lập.
