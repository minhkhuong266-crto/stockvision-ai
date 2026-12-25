# PROGRESS.md – Tiến độ StockVision AI

Cập nhật: 2026-12-25 · Phiên bản 0.1.0 · Thuật toán `sv-rules-0.1`

## 1. Đã hoàn thành

### Hạ tầng
- [x] Monorepo `backend/` (FastAPI, SQLAlchemy 2, pandas/numpy/scikit-learn), `frontend/` (Next.js 16, React 19, TypeScript, Tailwind 4, Lightweight Charts 5, ECharts 6, Zustand, TanStack Query), `docs/`, `scripts/`.
- [x] Data Provider Adapter: `DemoProvider` (mô phỏng có nhãn DEMO), `PublicProvider` (dữ liệu thật từ nguồn công khai không cần khóa: giá từ biểu đồ DNSE Entrade; khối ngoại, BCTC quý, số cổ phiếu, sàn, tin từ CafeF – **đã chạy trên dữ liệu thật 25/12/2026**) và `VnstockProvider` (dữ liệu thật qua vnstock thế hệ 6, cần khóa – chưa thử được trên dữ liệu thật).
- [x] Tự nạp phiên mới với nguồn thật: tác vụ nền hỏi nguồn sau giờ đóng cửa, có phiên mới thì nạp phần thiếu và tính lại (có kiểm thử với nguồn giả; đã thấy nó tự chạy trên máy chủ thật lúc 15:27 ngày 25/12/2026 – mới quan sát một phiên).
- [x] Đổi nguồn dữ liệu thì xóa cả kết quả tính từ nguồn cũ (tín hiệu, lịch sử điểm, backtest, thông báo); dữ liệu người dùng tự nhập giữ nguyên. Chỉ tiêu nguồn không có (dòng tiền, cổ tức…) để trống thay vì ghi 0 hay "âm".
- [x] Mỗi lần đồng bộ với nguồn thật, 7 ngày cuối đã lưu được tải lại và đối chiếu: bù khối ngoại công bố muộn, sửa lệch nhỏ, và nạp lại toàn bộ lịch sử của mã khi nguồn điều chỉnh lại giá quá khứ.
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
- [x] WebSocket `/ws/quotes` (phát lại nến phút của phiên gần nhất).

### Giao diện (20 màn hình)
- [x] Tổng quan, Thị trường, Dòng tiền, Sóng ngành, Radar AI, Tín hiệu, Bộ lọc, Biểu đồ, Doanh nghiệp, Định giá, Danh mục, Quản trị vốn, Tin tức, Trợ lý AI, Backtest, Giao dịch ảo, Nhật ký, Cảnh báo, Hiệu suất AI, Cài đặt (gồm trang Quản trị), Đăng nhập/Đăng ký, trang cổ phiếu 7 tab.

### Tài khoản và bản cài trên điện thoại (bổ sung 2026-12-24)
- [x] Hệ thống tài khoản: đăng ký + xác thực email bằng mã 6 số, đăng nhập bằng email hoặc số điện thoại, *Ghi nhớ đăng nhập*, quên/đặt lại/đổi mật khẩu, đổi email, hồ sơ + ảnh đại diện, xóa tài khoản.
- [x] Phiên đăng nhập: access token 60 phút + refresh token xoay vòng (bảng `auth_sessions`), danh sách thiết bị, đăng xuất từ xa, khóa tạm sau 5 lần sai, giới hạn tần suất theo IP.
- [x] Xác thực hai lớp TOTP (QR + 8 mã dự phòng). Đăng nhập với Google (mã đã viết, cần `GOOGLE_CLIENT_ID`).
- [x] Quản trị: gán gói Free/Pro, khóa/mở, cấp mật khẩu tạm; `ADMIN_EMAILS`; production tắt/khóa tài khoản thử và bắt buộc `JWT_SECRET` mạnh.
- [x] Đóng đăng ký tài khoản mới bằng `ALLOW_REGISTRATION=false` (chặn cả đăng ký qua Google; tài khoản đã có vẫn đăng nhập; màn hình Đăng nhập/Đăng ký báo rõ).
- [x] Gửi email qua SMTP (mã xác thực, thông báo bảo mật); chưa có SMTP thì chế độ phát triển hiện mã trên màn hình.
- [x] PWA cho iPhone: manifest, biểu tượng + 11 ảnh khởi động, service worker, vùng an toàn (tai thỏ), menu dưới + ngăn kéo đủ 20 màn hình, trang hướng dẫn `/install`, `/terms`, `/privacy`.
- [x] Xuất tĩnh cho GitHub Pages (`npm run build:pages`), workflow `deploy-pages.yml` + `ci.yml`; địa chỉ máy chủ API đổi được ngay trong ứng dụng.
- [x] Chạy trên iPhone thật qua link GitHub (25/12/2026): người dùng mở link, ứng dụng tự kết nối máy chủ và đăng ký được tài khoản.
- [x] Cấu hình máy chủ miễn phí: `render.yaml`, Dockerfile nhận `$PORT`, `STARTUP_BLOCKING=false`, chuẩn hóa `postgres://`.
- [x] Migration `0002_accounts` + tự nâng cấp CSDL cũ khi khởi động.

### Kiểm thử và tài liệu
- [x] 88 kiểm thử pytest (chỉ báo, rủi ro, danh mục, bộ lọc, API tích hợp, 24 ca cho tài khoản, 3 ca cho lệnh thử nguồn dữ liệu, 13 ca cho adapter nguồn công khai chạy với máy chủ giả, 8 ca cho số liệu thiếu/câu chữ/giá trần sàn, 6 ca cho đổi nguồn/đối chiếu ngày cuối/tự nạp phiên mới/bù số liệu muộn) – đạt 88/88.
- [x] Lệnh `python -m app.manage check-data [MÃ] [public|vnstock]`: thử nguồn dữ liệu thật từng bước (chỉ số, cổ phiếu, đơn vị giá, khối ngoại, nến phút, BCTC) mà không ghi vào CSDL, không in khóa.
- [x] Máy chủ công khai trên máy cá nhân: `scripts\start-public-server.ps1` (production + đường hầm Cloudflare, cấu hình và CSDL riêng), công cụ `python -m app.manage make-admin`, lấy IP thật qua `CF-Connecting-IP`.
- [x] Kiểm thử thủ công giao diện trên trình duyệt (xem `docs/bao-cao-kiem-thu.md`); luồng tài khoản chạy thử ở khung 375×812.
- [x] 15 tài liệu trong `docs/` + README cài đặt Windows 11.

## 2. Chưa làm / cần cấu hình thêm (ghi rõ để không hiểu nhầm)

| Hạng mục | Trạng thái | Cần gì để hoàn thành |
|---|---|---|
| **Rà từng màn hình trên iPhone thật** | **Mới thử luồng chính** | Ngày 25/12/2026 người dùng mở link <https://minhkhuong266-crto.github.io/stockvision-ai/> trên iPhone, ứng dụng tự kết nối máy chủ và đăng ký được tài khoản (máy chủ ghi nhận phiên từ iPhone, iOS 18.7). Chưa rà lần lượt 20 màn hình, chế độ ngoại tuyến và việc nhận bản mới trên iPhone. Xem `docs/cai-tren-iphone.md`. |
| **Máy chủ API công khai (HTTPS)** | **Chạy tạm trên máy người dùng** | Người dùng chọn máy tính + Cloudflare Tunnel: `scripts\start-public-server.cmd` (đã chạy và kiểm thử 25/12/2026). Hạn chế: máy phải bật, **địa chỉ đổi mỗi lần chạy lại**; đã bật `PUBLISH_API_URL=true` nên script tự gắn địa chỉ mới vào ứng dụng (nhánh này chạy trọn vòng và đạt ngày 25/12/2026 lúc chuyển sang dữ liệu thật; ứng dụng mất kết nối vài phút trong lúc GitHub build lại). Máy chủ đang đóng đăng ký tài khoản mới (`ALLOW_REGISTRATION=false`). Để chạy 24/7 với địa chỉ cố định: Render + Neon – `render.yaml`/Dockerfile chưa chạy thử trên Render thật. Xem `docs/trien-khai-may-chu.md`. |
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
| **Dữ liệu thật** | **Chạy được qua nguồn công khai (không chính thức)** | `DATA_PROVIDER=public`: ngày 25/12/2026 nạp 3 năm dữ liệu thật cho 62 mã + 6 chỉ số vào CSDL tạm (khoảng 500 lượt gọi, 2,5 phút), 72/72 endpoint trả 200 với nhãn REAL. Nguồn không có cam kết, có thể bị đổi/chặn; chỉ nên dùng cá nhân. Đường chính thức (`DATA_PROVIDER=vnstock` hoặc SSI FastConnect) vẫn chờ khóa của người dùng – SSI yêu cầu đăng ký trải nghiệm FastConnect v3 và chờ duyệt. Xem `docs/ket-noi-du-lieu-thuc.md`. |
| Dữ liệu thật đầy đủ | Phụ thuộc nguồn | Nguồn công khai **không có**: dòng tiền kinh doanh/tự do, cổ tức, NIM/nợ xấu/CASA, cơ cấu cổ đông, tự doanh, chỉ số VNMID/VNSML, lịch nghỉ lễ; chỉ cập nhật sau khi đóng cửa (chưa có giá trong phiên); vũ trụ vẫn là 62 mã cố định. vnstock 6: BCTC chỉ ở `fhsc`, không có tin tức. |
| Đối chiếu số liệu thật với nguồn thứ ba | Mới đối chiếu chéo một phần | Giá đóng cửa và khối lượng FPT/PVS 4 phiên gần nhất khớp giữa DNSE và CafeF; EPS 4 quý của FPT tính ra 5.452 đ so với 5.480 đ CafeF công bố. Chưa đối chiếu hệ thống cho cả 62 mã, chưa so với bảng giá của sở. |
| Nến trong phiên nhiều phiên | Chỉ phiên gần nhất | Nguồn công khai có nến phút nhiều phiên nhưng ứng dụng mới dùng phiên gần nhất. |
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
- 2026-12-25 (chiều, tiếp): SSI chưa cấp khóa ngay (phải đăng ký trải nghiệm FastConnect v3 và chờ duyệt; điều khoản cấm đưa dữ liệu cho bên thứ ba) → người dùng chọn **nguồn công khai**. Thêm `providers/public_provider.py` (`DATA_PROVIDER=public`: giá từ biểu đồ DNSE Entrade; khối ngoại, BCTC 12 quý, số cổ phiếu, sàn, tin từ CafeF; VNDirect và TCBS chặn truy cập tự động nên không dùng). Chạy thử trên CSDL tạm với dữ liệu thật: 62 mã + 6 chỉ số, 3 năm, khoảng 500 lượt gọi trong 2,5 phút, 72/72 endpoint trả 200 nhãn REAL. Sửa những chỗ dữ liệu thật làm lộ ra: chỉ tiêu thiếu (dòng tiền, cổ tức) bị hiểu thành 0/"âm" trong xếp hạng, bộ lọc, chiến lược, DCF; sàn niêm yết lỗi thời trong danh mục tĩnh (BSR đã lên HOSE) → đọc từ nguồn; nến phẳng giả của chỉ số ở phiên không có số liệu; độ tươi dữ liệu báo trễ vào sáng thứ Hai; tín hiệu/lịch sử điểm mô phỏng lẫn vào thống kê sau khi đổi nguồn. Thêm tự nạp phiên mới sau giờ đóng cửa, đối chiếu 7 ngày cuối ở mỗi lần đồng bộ, `ALLOW_REGISTRATION` (đóng đăng ký), `DATA_PROVIDER` sai tên thì từ chối chạy. pytest 84/84, tsc + eslint sạch.
- 2026-12-25 (15:00): chuyển máy chủ công khai sang dữ liệu thật (`DATA_PROVIDER=public`, `ALLOW_REGISTRATION=false` trong `backend/.env.production`; CSDL cũ sao lưu ở `data/backups/`). Nhánh tự gắn địa chỉ mới vào ứng dụng của script chạy trọn vòng lần đầu và đạt. Ứng dụng trên GitHub Pages hiện nhãn REAL. Soát màn hình Tổng quan thì thấy **GTGD của chỉ số sai thang đo** (VN-Index hiện 1,05 nghìn tỷ vì adapter lấy khối lượng × điểm số) → lấy giá trị giao dịch thật của chỉ số từ CafeF (13,06 nghìn tỷ), VN30F1M nhân hệ số hợp đồng 100.000 đ/điểm, bước đối chiếu ngày cuối tự nạp lại lịch sử khi giá trị giao dịch đổi thang đo. Kiểm thử trên máy Linux của GitHub làm lộ lỗi bộ đếm "20 phút mới hỏi lại nguồn" bỏ qua lần hỏi đầu trên máy vừa khởi động → sửa. pytest 85/85.
- 2026-12-25 (15:30): phần tự nạp phiên mới chạy thật lần đầu (15:07 nguồn chưa có nến hôm nay, 15:27 có → nạp 63 nến, tính lại 18 giây). Phát hiện CafeF công bố khối ngoại muộn hơn giá khoảng 20 phút nên phiên vừa nạp có khối ngoại bằng 0 → tác vụ nền hỏi lại (20 phút một lần, tối đa 12 lần) và đồng bộ thêm khi nguồn đã có. Soát trang cổ phiếu: giá trần/sàn làm tròn sai bước giá (FPT 48.680/42.320 thay vì 48.650/42.350) → tính theo bước giá từng sàn; câu "doanh thu tăng -19,8% (TTM)" gộp nhầm nhãn (lợi nhuận là 4 quý, doanh thu là quý gần nhất so với cùng kỳ) → viết lại. pytest 88/88.