# Kết nối dữ liệu thật

Hệ thống dùng lớp **Data Provider Adapter** (`backend/app/providers/`). Mọi phần còn lại (đồng bộ, phân tích, API, giao diện) không phụ thuộc nguồn; khi đổi nguồn, nhãn `meta.mode` tự chuyển từ `DEMO` sang `REAL`.

> Cập nhật 24/12/2026: adapter viết lại cho **vnstock thế hệ 6**. Các bản vnstock cũ (3.x, 5.x) đã ngừng hoạt động từ 10/11/2026 và **không còn trên PyPI**; `pip install vnstock` sẽ báo "No matching distribution".

## 1. Cách nhanh nhất: thư viện `vnstock` thế hệ 6

### 1.1 Điều cần biết trước
- vnstock 6 **không tự chọn nguồn** và **không còn nguồn công khai miễn khóa**. Mỗi lời gọi đi qua cổng Open API của một công ty chứng khoán và cần **khóa Open API của chính bạn** ở nguồn đó. Bản Cộng đồng của vnstock miễn phí cho cá nhân; khóa nguồn do nguồn cấp theo điều khoản của họ.
- Nguồn có nến lịch sử cổ phiếu + chỉ số Việt Nam: `ssi`, `dnse`, `tcbs`, `fhsc`. Báo cáo tài chính/chỉ số tài chính chỉ có ở `fhsc`.
- Cách lấy khóa (theo tài liệu vnstock, https://vnstocks.com/docs/vnstock/v6/tham-khao/lay-khoa-open-api):

| Nguồn | Nơi đăng ký | Khóa cần lấy | Ghi chú |
|---|---|---|---|
| `ssi` | https://developers.ssi.com.vn/ | API Key + API Secret | Không cần OTP khi gọi dữ liệu |
| `dnse` | Đăng nhập EntradeX → trang Lightspeed API (`entradex.dnse.com.vn/thong-tin-ca-nhan/light-speed`) | API Key + API Secret (Secret chỉ hiện một lần) | Cần tài khoản DNSE, OTP lúc đăng ký khóa |
| `tcbs` | https://developers.tcbs.com.vn/ | API Key | Mỗi phiên làm việc phải mở bằng OTP (`vnstock auth tcbs`) → không hợp chạy tự động |
| `fhsc` | https://invest.fhsc.com.vn/tai-khoan → Quản lý API | API Key (+ Secret, không cần cho dữ liệu) | Phải khai báo IP gọi API (tối đa 5), khóa hạn 30 ngày; **nguồn duy nhất có BCTC** |

Khuyến nghị cho máy cá nhân chạy cuối ngày: `ssi` cho giá (không OTP) và `fhsc` cho báo cáo tài chính nếu cần tab Cơ bản/Định giá.

### 1.2 Cài đặt
```powershell
cd backend; .\.venv\Scripts\Activate.ps1
pip install -U --extra-index-url https://vnstocks.com/api/packages "vnstock>=6.0.0,<7" "vnstock-oapi>=0.1.0,<1"
vnstock doctor
```
(`vnstock doctor` liệt kê nguồn nào đã có khóa; dòng "Chưa có khoá" ở nguồn bạn không dùng chỉ là thông tin.)

### 1.3 Khai báo khóa
Chọn **một** trong hai cách:

**Cách A – điền vào `backend/.env`** (adapter nạp các biến `*_API_KEY`, `*_API_SECRET` vào môi trường khi khởi động):
```
DATA_PROVIDER=vnstock
VNSTOCK_SOURCE=ssi                 # nguồn giá: ssi | dnse | tcbs | fhsc
VNSTOCK_FUNDAMENTAL_SOURCE=fhsc    # nguồn BCTC (chỉ fhsc có)
SSI_API_KEY=...
SSI_API_SECRET=...
FHSC_API_KEY=...                   # bỏ trống nếu không có; tab Cơ bản sẽ thiếu số liệu
```
Không đưa `.env` vào Git. Tên biến theo từng nguồn: `SSI_API_KEY/SSI_API_SECRET`, `DNSE_API_KEY/DNSE_API_SECRET`, `TCBS_API_KEY`, `FHSC_API_KEY`.

**Cách B – lưu vào Keyring của Windows** (khóa không nằm trong tệp nào):
```powershell
vnstock keys set ssi        # hỏi lần lượt API Key, API Secret, ký tự nhập bị ẩn
vnstock keys check ssi      # gửi một yêu cầu nhẹ để xác nhận khóa dùng được
```
Rồi chỉ cần `DATA_PROVIDER=vnstock` và `VNSTOCK_SOURCE=ssi` trong `.env`.

### 1.4 Thử khóa trước khi chuyển ứng dụng
Chạy được ngay cả khi `DATA_PROVIDER` còn là `demo` – lệnh gọi thẳng adapter vnstock, chỉ đọc, không ghi vào cơ sở dữ liệu và không in giá trị khóa:
```powershell
cd backend
.\.venv\Scripts\python.exe -m app.manage check-data        # thêm mã ở cuối để thử mã khác, mặc định FPT
```
Lệnh in lần lượt: biến khóa nào đã điền, VN-Index 14 ngày, một cổ phiếu 30 ngày (kiểm tra luôn đơn vị giá và độ mới), khối ngoại, nến phút, báo cáo tài chính. Dòng 2 và 3 phải **ĐẠT**; dòng 4–6 không bắt buộc – thiếu mục nào thì màn hình tương ứng thiếu số liệu. Khi chưa có khóa, dòng 2–3 báo `Chưa có khoá: ... code=VNSTOCK_CREDENTIAL_MISSING`.

### 1.5 Khởi động và kiểm tra
Khi bước 1.4 đạt, đặt `DATA_PROVIDER=vnstock` rồi khởi động lại backend. Khi khởi động, `data_sync` **gọi thử nến 14 ngày của VN-Index trước**; nếu thiếu khóa/mất mạng thì:
- không xóa dữ liệu cũ, không rơi về dữ liệu mô phỏng;
- `GET /api/system` và `/api/health` trả `data.error` ghi rõ nguyên nhân (ví dụ `Chưa có khoá: SSI_API_KEY, SSI_API_SECRET ... code=VNSTOCK_CREDENTIAL_MISSING`);
- Tổng quan và Cài đặt → Hệ thống hiện hộp đỏ "Nguồn dữ liệu thật đang lỗi".

Khi khóa hợp lệ, lần đầu sẽ tải lịch sử giá ngày cho 62 mã trong `providers/universe.py` + 8 chỉ số và BCTC quý (nếu có khóa fhsc); mất vài phút tùy hạn mức nguồn. Các lần sau chỉ tải phần thiếu. Admin có thể bấm **Cài đặt → Quản trị → Đồng bộ dữ liệu**.

### 1.6 Giới hạn của adapter vnstock 6 (ghi rõ để không hiểu nhầm)
- **Khối ngoại ròng theo phiên**: lấy qua `equity(...).foreign_flow(interval="1D")` ở nguồn `dnse`/`fhsc`/`ssi`; nguồn `tcbs` không có → bằng 0.
- **Nến trong phiên** (`interval=1m`): phụ thuộc nguồn; nếu nguồn không có, Radar dùng nến ngày.
- **Báo cáo tài chính**: chỉ `fhsc`; adapter dùng bảng `ratio(period="quarter")` (40 chỉ số nguồn tính sẵn). Thiếu khóa fhsc → tab Cơ bản/Định giá thiếu số liệu, log cảnh báo một lần.
- **Tin tức**: vnstock 6 không có luồng tin → trang Tin tức trống cho tới khi cắm nguồn tin (RSS, API báo chí) vào `get_news()`.
- Tự doanh, lệnh lớn, bước giá: không có.
- Hạn mức tần suất do nguồn đặt; vũ trụ 62 mã + 8 chỉ số mỗi ngày nằm trong mức cá nhân thông thường. Không mở rộng toàn sàn khi chưa kiểm tra hạn mức (`vnstock keys check <nguồn>`).
- Người dùng tự chịu trách nhiệm về điều khoản Open API của nguồn (`vnstock-oapi terms <nguồn>`).

## 2. Viết adapter cho nhà cung cấp khác (SSI FastConnect trực tiếp, FireAnt, Vietstock…)
Tạo `backend/app/providers/ten_nguon.py` kế thừa `DataProvider` (`providers/base.py`) và cài đủ:

| Phương thức | Trả về |
|---|---|
| `list_instruments()` | danh sách `InstrumentInfo(ticker, name, exchange, sector, shares_outstanding, is_index)` |
| `get_daily_bars(ticker, start, end)` | DataFrame `date, open, high, low, close, volume, value, foreign_net` (giá đơn vị đồng) |
| `get_intraday(ticker, session_date)` | DataFrame `time, open, high, low, close, volume` (nến 1 phút) |
| `get_fundamentals(ticker)` | list `{period, published_at, data{...}}` – khóa gợi ý: `revenue, net_profit, eps, roe, roa, pe, pb, debt_to_equity, ocf, fcf, dividend_yield`, ngân hàng thêm `nim, cir, npl, ldr, casa` |
| `get_news(since)` | list `NewsRecord(title, summary, source, url, published_at, tickers, sectors)` |
| `meta()` | `ProviderMeta(name, mode="REAL", description, as_of)` |

Đăng ký trong `providers/__init__.py::get_provider()` theo giá trị `DATA_PROVIDER`, thêm biến khóa API vào `config.py` và `.env.example`. Nguyên tắc: khi lỗi mạng/khóa sai phải **ném lỗi rõ ràng**, không được âm thầm rơi về dữ liệu mô phỏng (bước kiểm tra trước trong `data_sync.sync_all` áp dụng cho mọi provider `mode="REAL"`).

## 3. Dữ liệu thời gian thực
`/ws/quotes` hiện phát lại nến phút (DEMO). Với nguồn có WebSocket (SSI FastConnect streaming, DNSE Lightspeed, hoặc `vnstock_pipeline[stream]`), thay thân hàm `ws_quotes` trong `main.py` bằng việc đăng ký kênh của nhà cung cấp và chuyển tiếp từng tick; giữ nguyên định dạng gói `{ticker, time, price, volume, change_pct}` để frontend không đổi.

## 4. Lịch đồng bộ
`main.py::_scheduler` chạy mỗi 5 phút (hiện chỉ chu kỳ cảnh báo). Để tự đồng bộ cuối ngày, thêm vào vòng lặp: nếu giờ hiện tại ≥ 15:15 và chưa đồng bộ hôm nay → `sync_all(db)` rồi `recompute_all(db)`. Lưu ý nguồn `tcbs` cần OTP mỗi phiên nên không hợp với lịch tự động.

## 5. Kiểm tra sau khi kết nối
1. `GET /api/system` → `data.mode == "REAL"`, `data.error == null`, `freshness.stale == false`.
2. Giao diện không còn nhãn DEMO; nhãn REAL kèm ngày dữ liệu; không có hộp đỏ lỗi nguồn.
3. Chạy `pytest` với `DATA_PROVIDER=vnstock` để xác nhận toàn bộ API vẫn 200.
