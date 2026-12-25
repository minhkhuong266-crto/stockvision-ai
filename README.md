# StockVision AI

> Nhìn thấy cơ hội – Nhận diện rủi ro – Làm chủ quyết định.

Ứng dụng web phân tích, dự báo và hỗ trợ ra quyết định đầu tư chứng khoán Việt Nam, xây dựng theo đặc tả `StockVision_AI.docx`.
Hệ thống gồm **backend FastAPI** (thu thập dữ liệu, 14 chiến lược, 11 loại tín hiệu, xếp hạng, radar, định giá, backtest, quản trị vốn, trợ lý AI) và **frontend Next.js** (20 màn hình tiếng Việt, giao diện tối, PWA).

**Trạng thái dữ liệu:** mặc định chạy ở chế độ **DEMO** với dữ liệu *mô phỏng* (nhãn DEMO hiển thị ở mọi màn hình). Có hai đường tới dữ liệu thật, xem [docs/ket-noi-du-lieu-thuc.md](docs/ket-noi-du-lieu-thuc.md):
- `DATA_PROVIDER=public` – nguồn công khai, **không cần khóa** (giá từ biểu đồ DNSE Entrade; khối ngoại, báo cáo tài chính, tin từ CafeF). Dữ liệu cuối ngày, không chính thức, có thể bị đổi hoặc chặn, chỉ nên dùng cá nhân. Đã chạy trên dữ liệu thật ngày 25/12/2026.
- `DATA_PROVIDER=vnstock` – **vnstock thế hệ 6**, cần khóa Open API của một công ty chứng khoán (SSI/DNSE/TCBS/FHSC) do bạn tự đăng ký. Chưa thử được trên dữ liệu thật vì chưa có khóa.

---

## Cài trên iPhone qua link GitHub

**Link cài: <https://minhkhuong266-crto.github.io/stockvision-ai/>** (phát hành từ kho này, cập nhật tự động mỗi lần đẩy mã).

Ứng dụng là PWA: đưa giao diện lên **GitHub Pages**, mở link bằng Safari → *Chia sẻ* → *Thêm vào MH chính*.

1. Đẩy kho này lên GitHub (kho **Public**), bật *Settings → Pages → Source: GitHub Actions* – workflow `.github/workflows/deploy-pages.yml` tự build và phát hành tại `https://<tai-khoan>.github.io/<ten-kho>/`.
2. Chạy máy chủ API ở nơi có HTTPS: trên máy tính của bạn bằng cách bấm đúp `scripts\start-public-server.cmd` (tự mở đường hầm Cloudflare và in địa chỉ), hoặc Render + Neon miễn phí với `render.yaml`.
3. Mở link trên iPhone, cài, nhập địa chỉ máy chủ, đăng ký tài khoản.

Chi tiết: [docs/cai-tren-iphone.md](docs/cai-tren-iphone.md) · [docs/trien-khai-may-chu.md](docs/trien-khai-may-chu.md) · [docs/tai-khoan.md](docs/tai-khoan.md).

Tài khoản: đăng ký + xác thực email, đăng nhập bằng email/số điện thoại/Google, quên mật khẩu, xác thực hai lớp, quản lý thiết bị đăng nhập, đổi email, xóa tài khoản.

---

## 1. Cấu trúc thư mục
```
stockvision-ai/
├── backend/              # FastAPI + SQLAlchemy + pandas/numpy/scikit-learn
│   ├── app/
│   │   ├── analysis/     # chỉ báo, chiến lược, tín hiệu, xếp hạng, radar, định giá, rủi ro, backtest, sóng ngành, dự báo
│   │   ├── providers/    # Data Provider Adapter: DemoProvider, VnstockProvider
│   │   ├── routers/      # REST API (/api/...)
│   │   ├── services/     # đồng bộ dữ liệu, engine tính toán, copilot, LLM, cảnh báo, giao dịch ảo, bản tin
│   │   ├── models.py     # 20 bảng CSDL
│   │   └── main.py
│   ├── alembic/          # migration CSDL
│   ├── tests/            # pytest (88 kiểm thử)
│   ├── requirements.txt
│   └── .env.example
├── frontend/             # Next.js 16 + React 19 + Tailwind 4 + Lightweight Charts + ECharts
├── db/init/              # SQL khởi tạo TimescaleDB/pgvector
├── docs/                 # tài liệu (xem mục 6)
├── scripts/              # chạy trên Windows, sao lưu/phục hồi
├── .github/workflows/    # CI + phát hành giao diện lên GitHub Pages
├── render.yaml           # dựng máy chủ API trên Render (miễn phí)
├── docker-compose.yml
├── .env.example
└── PROGRESS.md           # tiến độ, việc đã/chưa làm
```

## 2. Cài đặt trên Windows 11 (không cần Docker)

### Yêu cầu
| Thành phần | Phiên bản | Tải về |
|---|---|---|
| Python | 3.11 – 3.14 | https://www.python.org/downloads/ (tích **Add python.exe to PATH**) |
| Node.js | 20 trở lên (đã thử với 25) | https://nodejs.org/ |
| Git (tùy chọn) | bất kỳ | https://git-scm.com/ |

### Bước 1 – Backend
Mở **PowerShell** tại thư mục `stockvision-ai`:

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
copy .env.example .env
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

> Lần đầu khởi động mất khoảng 20–40 giây: hệ thống sinh dữ liệu DEMO 3 năm cho 62 mã + 8 chỉ số, tính toàn bộ chỉ báo và quét tín hiệu 250 phiên. Các lần sau nhanh hơn (dữ liệu đã lưu trong `stockvision.db`).
>
> Nếu gặp lỗi `The filename or extension is too long` khi `pip install`: đường dẫn thư mục quá dài. Tạo venv ở đường dẫn ngắn, ví dụ `python -m venv C:\svai-venv` rồi `C:\svai-venv\Scripts\Activate.ps1`.
>
> Nếu PowerShell chặn script: chạy `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` một lần.

Kiểm tra: mở http://127.0.0.1:8000/docs (Swagger) hoặc http://127.0.0.1:8000/api/health.

### Bước 2 – Frontend
Mở PowerShell thứ hai:

```powershell
cd frontend
npm install
npm run dev
```

Mở http://localhost:3000. Mặc định frontend gọi API ở `http://localhost:8000`; đổi bằng biến `NEXT_PUBLIC_API_URL` (tạo file `frontend/.env.local`).

### Chạy nhanh bằng script
`scripts\start-windows.ps1` mở hai cửa sổ chạy backend và frontend cùng lúc.

### Bản dựng sản phẩm (production) trên Windows
```powershell
cd frontend; npm run build; npm run start        # cổng 3000
cd backend;  uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 1
```

## 3. Chạy bằng Docker Compose

```bash
cp .env.example .env          # sửa JWT_SECRET, mật khẩu Postgres, NEXT_PUBLIC_API_URL nếu cần
docker compose up -d --build
```
Dịch vụ: `frontend` :3000, `backend` :8000, `db` (TimescaleDB/PostgreSQL 16) :5433, `redis`. Backend tự chạy `alembic upgrade head` rồi khởi động.

> Lưu ý trung thực: môi trường phát triển bản này **không có Docker**, nên `docker-compose.yml` và hai `Dockerfile` được viết theo chuẩn nhưng **chưa được chạy thử**. Nếu gặp lỗi, xem mục xử lý sự cố trong [docs/trien-khai-vps.md](docs/trien-khai-vps.md).

## 4. Tài khoản thử nghiệm cục bộ

| Vai trò | Email | Mật khẩu | Ghi chú |
|---|---|---|---|
| Nhà đầu tư | `demo@stockvision.local` | `Demo123!` | Có sẵn danh mục mẫu (FPT, HPG, VCB, SSI) và tài khoản giao dịch ảo 100 triệu |
| Quản trị | `admin@stockvision.local` | `Admin123!` | Vào **Cài đặt → Quản trị** để chỉnh trọng số, tính toán lại, đồng bộ |

Tài khoản được tạo tự động khi khởi động lần đầu và **chỉ tồn tại ở chế độ phát triển**: với `ENVIRONMENT=production` chúng không được tạo, và nếu đã có sẵn với mật khẩu mặc định thì bị khóa lúc khởi động. Người dùng thật tự đăng ký ở trang *Đăng ký*.

## 5. Kiểm thử

```powershell
cd backend; .\.venv\Scripts\Activate.ps1; pytest
```
Kết quả gần nhất: **88/88 đạt** – xem [docs/bao-cao-kiem-thu.md](docs/bao-cao-kiem-thu.md).
Frontend: `npm run typecheck`, `npx eslint src scripts`, `npm run build` (máy chủ Next) hoặc `npm run build:pages` (bản tĩnh cho GitHub Pages), và kiểm thử thủ công theo kịch bản trong báo cáo.

## 6. Tài liệu bàn giao

| Tài liệu | Nội dung |
|---|---|
| [docs/cai-tren-iphone.md](docs/cai-tren-iphone.md) | Cài lên iPhone/Android qua link GitHub Pages (PWA) |
| [docs/trien-khai-may-chu.md](docs/trien-khai-may-chu.md) | Máy chủ API cho bản cài trên điện thoại: máy tính + đường hầm, hoặc Render + Neon |
| [docs/tai-khoan.md](docs/tai-khoan.md) | Hệ thống tài khoản: tính năng, cấu hình email/Google, thiết kế bảo mật |
| [docs/huong-dan-su-dung.md](docs/huong-dan-su-dung.md) | Hướng dẫn sử dụng tiếng Việt cho từng màn hình || [docs/thuat-toan.md](docs/thuat-toan.md) | Mô tả thuật toán: Market Health, chu kỳ, dự báo, Rating, Radar, tín hiệu, định giá, rủi ro, backtest |
| [docs/api.md](docs/api.md) | Tài liệu API (REST + WebSocket) |
| [docs/ket-noi-du-lieu-thuc.md](docs/ket-noi-du-lieu-thuc.md) | Kết nối dữ liệu thật (nguồn công khai không cần khóa / vnstock / API nhà cung cấp) |
| [docs/doi-nha-cung-cap-ai.md](docs/doi-nha-cung-cap-ai.md) | Đổi nhà cung cấp mô hình ngôn ngữ (Anthropic / OpenAI / tương thích OpenAI / cục bộ) |
| [docs/trien-khai-vps.md](docs/trien-khai-vps.md) | Triển khai lên VPS với Docker, HTTPS, tên miền |
| [docs/sao-luu-phuc-hoi.md](docs/sao-luu-phuc-hoi.md) | Sao lưu và phục hồi dữ liệu |
| [docs/du-lieu-mau.md](docs/du-lieu-mau.md) | Nguồn gốc bộ dữ liệu mẫu (DEMO) |
| [docs/chi-phi-van-hanh.md](docs/chi-phi-van-hanh.md) | Ước tính chi phí vận hành hàng tháng |
| [docs/bao-cao-kiem-thu.md](docs/bao-cao-kiem-thu.md) | Báo cáo kiểm thử |
| [docs/nghien-cuu-nen-tang.md](docs/nghien-cuu-nen-tang.md) | Ghi chú nghiên cứu Finbox / StockTraders AI |
| [PROGRESS.md](PROGRESS.md) | Tiến độ, danh sách tính năng đã làm / chưa làm / cần cấu hình |

## 7. Nguyên tắc dữ liệu và AI (bắt buộc theo đặc tả)
- Không trình bày dữ liệu mô phỏng như dữ liệu thật: mọi phản hồi API có `meta.mode = DEMO|REAL`, `meta.source`, `meta.as_of`; giao diện luôn hiển thị nhãn.
- Trợ lý AI không tự tạo số liệu hay nguồn; mọi phép tính làm bằng mã Python đã kiểm thử, mô hình ngôn ngữ (nếu cấu hình) chỉ diễn giải.
- Xác suất dự báo chỉ hiển thị khi đã kiểm chứng ngoài mẫu (walk-forward) và vượt mức cơ sở.
- Mọi tín hiệu có mã định danh, thời điểm, phiên bản thuật toán (`sv-rules-0.1`) và lịch sử theo dõi.

## 8. Giấy phép và miễn trừ trách nhiệm
Phần mềm phục vụ nghiên cứu và hỗ trợ ra quyết định cá nhân, **không phải khuyến nghị đầu tư**. Người dùng chịu trách nhiệm về điều khoản sử dụng của nguồn dữ liệu thật mà mình kết nối.
