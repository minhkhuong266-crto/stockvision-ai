# PROGRESS.md – Tiến độ StockVision AI

Cập nhật: 2026-12-25 · Phiên bản 0.1.0 · Thuật toán `sv-rules-0.1`

## 1. Đã hoàn thành

### Hạ tầng
- [x] Monorepo `backend/` (FastAPI, SQLAlchemy 2, pandas/numpy/scikit-learn), `frontend/` (Next.js 16, React 19, TypeScript, Tailwind 4, Lightweight Charts 5, ECharts 6, Zustand, TanStack Query), `docs/`, `scripts/`.
- [x] Data Provider Adapter: `DemoProvider` (mô phỏng có nhãn DEMO) và `VnstockProvider` (dữ liệu thật qua vnstock thế hệ 6: `Market(source).equity/index(...).ohlcv`, `foreign_flow`, `Fundamental(fhsc).ratio`).
- [x] Nguồn thật lỗi (thiếu khóa, mất mạng) → kiểm tra trước khi đồng bộ, không xóa dữ liệu cũ, không rơi về DEMO; `meta.error` + hộp cảnh báo đỏ trên Tổng quan/Cài đặt.
- [x] CSDL 20 bảng + Alembic migration `0001_initial` (đã chạy thử trên SQLite; nhánh TimescaleDB hypertable cho PostgreSQL).
- [x] `docker-compose.yml` (TimescaleDB/PG16, Redis, backend, frontend), 2 Dockerfile, `.env.example` (gốc + backend), `db/init/01-extensions.sql`.
- [x] Xác thực JWT, phân quyền user/admin, giới hạn tần suất, nhật ký kiểm toán, 2 tài khoản thử nghiệm tự tạo (chỉ ở chế độ phát triển).
- [x] Mọi phản hồi có `meta{source, mode, as_of, is_demo}`; frontend hiển thị nhãn DEMO/REAL và độ trễ dữ liệu.
- [x] PWA manifest, giao diện tối mặc định + sáng, font Be Vietnam Pro, bảng màu theo đặc tả, 20 mục menu desktop, 5 mục mobile, chế độ Người mới/Chuyên nghiệp.

### Phân tích (backend)
- [x] 20+ chỉ báo kỹ thuật, hỗ trợ/kháng cự, mẫu nến, volume profile, Fibonacci, Ichimoku.
- [x] Market Health Score 6 thành phần (trọng số admin chỉnh), lịch sử 60 phiên, 6 dải màu.
- [x] Chu kỳ 9 giai đoạn, cảnh báo đảo chiều sớm 6 họ.
- [x] Dự báo xác suất 1/2/3/5/10/20 phiên, walk-forward, hiệu chuẩn, chỉ hiện xác suất khi đạt ngưỡng, 3 kịch bản/khung.
- [x] Sector Strength Score, RRG 4 góc + vệt lịch sử, phát hiện ngành nổi sóng 7 tiêu chí.
- [x] StockVision Rating 8 tiêu chí (A+…E) kèm giải thích, lịch sử xếp hạng.
- [x] Radar 9 thành phần + dải, Smart Money Score, 7 loại bẫy.
- [x] 14 chiến lược, 11 loại tín hiệu có id/thời điểm/phiên bản/lịch sử/điều kiện vô hiệu, theo dõi mục tiêu/dừng lỗ, báo cáo hiệu suất.
- [x] Định giá P/E, P/B, PEG, DCF FCFF/FCFE, EV/EBITDA, DDM, thu nhập thặng dư (ngân hàng), 3 kịch bản, độ nhạy, ghi đè giả định.
- [x] 30 bộ lọc sẵn, bộ lọc AND/OR/NOT, lọc ngôn ngữ tự nhiên tiếng Việt, lưu bộ lọc.
- [x] Danh mục: giá vốn bình quân, phí/thuế, cổ tức, chia tách, nhập CSV/Excel, Sharpe/Sortino/MaxDD/PF, Portfolio Health Score, stress test, beta.
- [x] Quản trị vốn: công thức khối lượng, giải ngân 3 bước, dừng lỗ ATR/trailing, tỷ trọng theo sức khỏe, phân bổ 3 mức rủi ro.
- [x] Backtest theo sự kiện: phí/thuế/trượt giá, giới hạn thanh khoản, T+2, lọc thị trường, kiểm soát thiên lệch, walk-forward, Sortino, lợi suất tháng.
- [x] Nhật ký + phân tích hành vi 7 lỗi + báo cáo tuần/tháng; giao dịch ảo MP/LO T+2.
- [x] Tin tức: khử trùng lặp, cảm xúc, ảnh hưởng, tác động chính sách.
- [x] Cảnh báo 12 loại: chống trùng, giới hạn tần suất, giờ yên lặng, ưu tiên, trong ứng dụng + Telegram.
- [x] Trợ lý AI: lớp quy tắc + dữ liệu (11 ý định) và lớp LLM có thể đổi nhà cung cấp, 7 quy định bắt buộc.
- [x] Bản tin AI theo 5 phiên, màn hình "Hôm nay nên làm gì?" (12 dòng + 5 Top 10).
- [x] WebSocket `/ws/quotes` (phát lại nến phút ở DEMO).

### Giao diện (20 màn hình)
- [x] Tổng quan, Thị trường, Dòng tiền, Sóng ngành, Radar AI, Tín hiệu, Bộ lọc, Biểu đồ, Doanh nghiệp, Định giá, Danh mục, Quản trị vốn, Tin tức, Trợ lý AI, Backtest, Giao dịch ảo, Nhật ký, Cảnh báo, Hiệu suất AI, Cài đặt (gồm trang Quản trị), Đăng nhập/Đăng ký, trang cổ phiếu 7 tab.

### Tài khoản và bản cài trên điện thoại (bổ sung 2026-12-24)
- [x] Hệ thống tài khoản: đăng ký + xác thực email bằng mã 6 số, đăng nhập bằng email hoặc số điện thoại, *Ghi nhớ đăng nhập*, quên/đặt lại/đổi mật khẩu, đổi email, hồ sơ + ảnh đại diện, xóa tài khoản.
- [x] Phiên đăng nhập: access token 60 phút + refresh token xoay vòng (bảng `auth_sessions`), danh sách thiết bị, đăng xuất từ xa, khóa tạm sau 5 lần sai, giới hạn tần suất theo IP.
- [x] Xác thực hai lớp TOTP (QR + 8 mã dự phòng). Đăng nhập với Google (mã đã viết, cần `GOOGLE_CLIENT_ID`).
- [x] Quản trị: gán gói Free/Pro, khóa/mở, cấp mật khẩu tạm; `ADMIN_EMAILS`; production tắt/khóa tài khoản thử và bắt buộc `JWT_SECRET` mạnh.
- [x] Gửi email qua SMTP (mã xác thực, thông báo bảo mật); chưa có SMTP thì chế độ phát triển hiện mã trên màn hình.
- [x] PWA cho iPhone: manifest, biểu tượng + 11 ảnh khởi động, service worker, vùng an toàn (tai thỏ), menu dưới + ngăn kéo đủ 20 màn hình, trang hướng dẫn `/install`, `/terms`, `/privacy`.
- [x] Xuất tĩnh cho GitHub Pages (`npm run build:pages`), workflow `deploy-pages.yml` + `ci.yml`; địa chỉ máy chủ API đổi được ngay trong ứng dụng.
- [x] Chạy trên iPhone thật qua link GitHub (25/12/2026): người dùng mở link, ứng dụng tự kết nối máy chủ và đăng ký được tài khoản.
- [x] Cấu hình máy chủ miễn phí: `render.yaml`, Dockerfile nhận `$PORT`, `STARTUP_BLOCKING=false`, chuẩn hóa `postgres://`.
- [x] Migration `0002_accounts` + tự nâng cấp CSDL cũ khi khởi động.

### Kiểm thử và tài liệu
- [x] 60 kiểm thử pytest (chỉ báo, rủi ro, danh mục, bộ lọc, API tích hợp, 23 ca cho tài khoản, 3 ca cho lệnh thử nguồn dữ liệu) – đạt 60/60.
- [x] Lệnh `python -m app.manage check-data`: thử khóa nguồn dữ liệu thật từng bước (chỉ số, cổ phiếu, đơn vị giá, khối ngoại, nến phút, BCTC) mà không ghi vào CSDL, không in khóa.
- [x] Máy chủ công khai trên máy cá nhân: `scripts\start-public-server.ps1` (production + đường hầm Cloudflare, cấu hình và CSDL riêng), công cụ `python -m app.manage make-admin`, lấy IP thật qua `CF-Connecting-IP`.
- [x] Kiểm thử thủ công giao diện trên trình duyệt (xem `docs/bao-cao-kiem-thu.md`); luồng tài khoản chạy thử ở khung 375×812.
- [x] 15 tài liệu trong `docs/` + README cài đặt Windows 11.

## 2. Chưa làm / cần cấu hình thêm (ghi rõ để không hiểu nhầm)

| Hạng mục | Trạng thái | Cần gì để hoàn thành |
|---|---|---|
| **Rà từng màn hình trên iPhone thật** | **Mới thử luồng chính** | Ngày 25/12/2026 người dùng mở link <https://minhkhuong266-crto.github.io/stockvision-ai/> trên iPhone, ứng dụng tự kết nối máy chủ và đăng ký được tài khoản (máy chủ ghi nhận phiên từ iPhone, iOS 18.7). Chưa rà lần lượt 20 màn hình, chế độ ngoại tuyến và việc nhận bản mới trên iPhone. Xem `docs/cai-tren-iphone.md`. |
| **Máy chủ API công khai (HTTPS)** | **Chạy tạm trên máy người dùng** | Người dùng chọn máy tính + Cloudflare Tunnel: `scripts\start-public-server.cmd` (đã chạy và kiểm thử 25/12/2026). Hạn chế: máy phải bật, **địa chỉ đổi mỗi lần chạy lại**; đã bật `PUBLISH_API_URL=true` nên script tự gắn địa chỉ mới vào ứng dụng, nhưng nhánh tự gắn này chưa chạy trọn vòng (các lệnh `gh` của nó đã chạy tay đạt). Để chạy 24/7 với địa chỉ cố định: Render + Neon – `render.yaml`/Dockerfile chưa chạy thử trên Render thật. Xem `docs/trien-khai-may-chu.md`. |
| Gửi email thật (mã xác thực, quên mật khẩu) | Cần cấu hình | Điền `SMTP_*` trong `backend/.env`. Chưa có SMTP ở production: đăng ký không xác thực email, không dùng được "Quên mật khẩu". |
| Đăng nhập Google | Mã đã viết, chưa thử với Google thật | Cần `GOOGLE_CLIENT_ID` (xem `docs/tai-khoan.md`). |
| OTP qua SMS/Zalo, đăng nhập Apple, passkey/Face ID | Chưa làm | Nhà cung cấp SMS/ZNS (có phí); tài khoản Apple Developer; WebAuthn. |
| Thanh toán gói Pro, giới hạn tính năng theo gói | Chưa làm | Cổng thanh toán + pháp nhân. Hiện gói do quản trị viên gán tay, mọi tài khoản dùng đủ tính năng. |
| Ứng dụng iOS gốc (.ipa / App Store) | Không làm | Cần máy Mac + Apple Developer 99 USD/năm. Bản hiện tại là PWA. |
| Thông báo đẩy trên điện thoại | Chưa làm | VAPID key + Web Push (iOS 16.4+ chỉ hỗ trợ khi đã cài lên màn hình chính). |
| So sánh màn hình đăng nhập với AIStockTrader | Không làm được | Không tìm thấy trang của ứng dụng này; làm theo Finbox và thông lệ chung. |
| Kênh cảnh báo Email / Zalo / Push | Chưa làm | Zalo OA API key, VAPID key cho Web Push; nối cảnh báo vào bộ gửi SMTP đã có. Telegram đã có (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`). |
| Celery + Redis cho tác vụ nền | Chưa dùng | Hiện dùng vòng lặp asyncio 5 phút trong tiến trình API. Redis đã khai báo trong compose nhưng backend chưa dùng. |
| pgvector (tìm kiếm ngữ nghĩa tin tức) | Chưa dùng | Extension được bật trong `db/init`; cần mô hình embedding (LLM provider) và bảng `news_embeddings`. |
| XGBoost / LightGBM / PyTorch | Chưa dùng | Dự báo hiện dùng Logistic Regression (scikit-learn) để minh bạch; cắm mô hình khác vào `forecast.py` cùng quy trình walk-forward. |
| shadcn/ui | Thay bằng bộ thành phần Tailwind tự viết (`components/ui`) | Có thể thay dần; không ảnh hưởng chức năng. |
| Kiểm thử Playwright / Vitest | Chưa viết | Đã kiểm thử thủ công; cần thêm kịch bản e2e cho 20 trang. |
| Docker chạy thử | Chưa chạy được | Máy phát triển không cài Docker; cấu hình viết theo chuẩn, cần chạy `docker compose up -d --build` trên máy có Docker và báo lỗi nếu có. |
| **Dữ liệu thật** | **Chờ khóa Open API của người dùng** | Adapter vnstock 6 đã viết và chạy tới bước xác thực (báo đúng `VNSTOCK_CREDENTIAL_MISSING`). Cần người dùng đăng ký khóa ở một nguồn (`ssi`/`dnse`/`tcbs`/`fhsc`), điền vào `backend/.env`, đặt `DATA_PROVIDER=vnstock`. Chưa kiểm thử được trên dữ liệu thật vì chưa có khóa. Xem `docs/ket-noi-du-lieu-thuc.md`. |
| Dữ liệu thật đầy đủ | Phụ thuộc nguồn | vnstock 6: BCTC chỉ ở `fhsc`; tin tức không có (trang Tin tức trống ở chế độ REAL); tự doanh, lệnh lớn, dữ liệu toàn sàn không có. |
| Nến trong phiên nhiều phiên | DEMO chỉ sinh phiên gần nhất | Nguồn thật cần cung cấp lịch sử nến phút. |
| `/api/market/forecast` theo chỉ số khác | Chỉ VN-Index | Mở rộng vòng lặp `run_forecast` cho VN30/HNX. |
| Độ rộng thị trường theo lịch sử | Chỉ snapshot hiện tại | Lưu `breadth` theo phiên vào bảng mới. |
| Sửa bản ghi nhật ký / sửa luật cảnh báo | Chỉ thêm/xóa/bật-tắt | Thêm PATCH tương ứng. |
| Đa ngôn ngữ | Chỉ tiếng Việt | Tách chuỗi sang i18n nếu cần tiếng Anh. |
## 3. Quyết định kỹ thuật đáng chú ý
- SQLite cho máy cá nhân (không cần cài gì thêm), PostgreSQL/TimescaleDB khi chạy Docker; cùng một mã SQLAlchemy.
- Toàn bộ phân tích giữ trong RAM (`MarketStore`) và tính lại khi có dữ liệu mới – đơn giản, nhanh với 70 mã; với toàn sàn cần cache Redis/parquet.
- Xác suất dự báo bị ẩn khi mô hình không vượt mức cơ sở ngoài mẫu – tuân thủ yêu cầu không trình bày dự báo thiếu kiểm chứng.
- Cảnh báo rủi ro chỉ phát khi liên quan tín hiệu mua gần đây hoặc thủng MA20 để tránh nhiễu (trước đó sinh > 1.600 cảnh báo trên dữ liệu DEMO).
- Hạt giống DEMO 99 được chọn sau khi quét nhiều hạt giống để có chu kỳ thị trường đủ pha.

## 4. Nhật ký thay đổi
- 2026-12-23: khởi tạo backend, provider DEMO, toàn bộ module phân tích, API; smoke test 75 endpoint.
- 2026-12-24: frontend 20 màn hình; pytest 34 ca; sửa RSI khi không có phiên giảm, xếp hạng tìm kiếm mã, kiểm tra tổng trọng số admin, `as_of` trong câu trả lời copilot, đường tài sản bắt đầu từ giao dịch đầu, Sortino/lợi suất tháng cho backtest, Supertrend luôn NaN (ATR đầu chuỗi), thang RRG quá rộng (±400 → ±15), kiểu trường chuỗi trong bộ lọc, nhật ký nhận tổng tài sản để phát hiện "tập trung vốn"; Docker/Alembic/tài liệu.
- 2026-12-24 (chiều): chuyển sang dữ liệu thật – phát hiện vnstock cũ không còn trên PyPI; cài vnstock 6.0.4 từ kho `vnstocks.com/api/packages`; viết lại `vnstock_provider.py` theo API thế hệ 6; thêm `VNSTOCK_SOURCE`, `VNSTOCK_FUNDAMENTAL_SOURCE`, biến khóa `*_API_KEY` vào cấu hình; kiểm tra nguồn trước khi đồng bộ; `meta.error`; cập nhật tài liệu kết nối. Dừng ở bước chờ khóa Open API.
- 2026-12-24 (tối): hệ thống tài khoản đầy đủ (OTP email, SĐT, refresh token xoay vòng, thiết bị, 2FA, Google, quản trị), PWA cho iPhone, xuất tĩnh GitHub Pages (`/stock/[ticker]` → `/stock?t=`), workflow CI + Pages, `render.yaml`; sửa thanh trên cùng bị chật ở 375 px; thêm bước sửa tên tệp prefetch khi build tĩnh trên Windows (Next ghi `__next.market\__PAGE__.txt` thay vì `__next.market.__PAGE__.txt`); production tự khóa tài khoản thử còn mật khẩu mặc định; xóa tài khoản dọn chi tiết nhật ký kiểm toán. pytest 54/54, tsc + eslint sạch.
- 2026-12-25: cài Git + GitHub CLI; đưa mã lên kho công khai `minhkhuong266-crto/stockvision-ai`; bật GitHub Pages (nguồn: GitHub Actions); workflow phát hành và kiểm thử chạy đạt lần đầu; link cài <https://minhkhuong266-crto.github.io/stockvision-ai/> hoạt động (kiểm tra bằng Edge: service worker kích hoạt, không lỗi console). Còn lại: máy chủ API công khai và thử trên iPhone thật.
- 2026-12-25 (sáng): máy chủ API công khai trên máy người dùng – cài cloudflared; thêm `scripts/start-public-server.ps1` + `.cmd` (tạo `backend/.env.production` với khóa ký ngẫu nhiên, CSDL riêng `data/stockvision-prod.db`, chạy uvicorn cổng 8010 chỉ nghe nội bộ, mở quick tunnel, tùy chọn `-Publish`/`-Admin`); backend đọc thêm tệp cấu hình qua `SV_ENV_FILE`; `client_ip` ưu tiên `CF-Connecting-IP` (phần đầu `X-Forwarded-For` giả mạo được); thêm `app/manage.py` (cấp quyền quản trị khi chưa có SMTP); thêm BOM cho các tệp `.ps1` để PowerShell 5.1 hiện đúng tiếng Việt. Kiểm thử qua đường hầm: vòng tài khoản đầy đủ + trang GitHub Pages thật tải dữ liệu, không lỗi CORS. pytest 57/57.
- 2026-12-25 (trưa): người dùng đồng ý gắn địa chỉ máy chủ vào ứng dụng – đặt biến `API_URL` của kho và phát hành lại; ứng dụng tự bỏ địa chỉ nhập tay cũ khi địa chỉ mặc định của bản build đổi (`sv-api-url-base` trong `frontend/src/lib/config.ts`); script nhận `PUBLISH_API_URL=true` trong `.env.production` để bấm đúp cũng tự gắn địa chỉ.
- 2026-12-25 (trưa, tiếp): người dùng thử trên iPhone thật và báo chạy được – mở link GitHub Pages, ứng dụng tự kết nối máy chủ (không phải nhập địa chỉ), đăng ký tài khoản thành công; CSDL máy chủ có đúng một tài khoản, tạo lúc 11:07 từ iPhone (iOS 18.7) qua đường hầm Cloudflare. Chưa rà từng màn hình trên iPhone.
- 2026-12-25 (chiều): quay lại phần dữ liệu thật – thêm lệnh `python -m app.manage check-data` để thử khóa từng bước trước khi chuyển ứng dụng (bắt lỗi sai đơn vị giá và dữ liệu cũ, che giá trị khóa trong thông báo lỗi); chạy khi chưa có khóa báo đúng `VNSTOCK_CREDENTIAL_MISSING`. pytest 60/60. Vẫn chờ người dùng lấy khóa Open API.