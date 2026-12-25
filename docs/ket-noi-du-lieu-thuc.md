# Kết nối dữ liệu thật

Hệ thống dùng lớp **Data Provider Adapter** (`backend/app/providers/`). Mọi phần còn lại (đồng bộ, phân tích, API, giao diện) không phụ thuộc nguồn; khi đổi nguồn, nhãn `meta.mode` tự chuyển từ `DEMO` sang `REAL`.

Có hai đường tới dữ liệu thật:

| | `DATA_PROVIDER=public` (mục 1) | `DATA_PROVIDER=vnstock` (mục 2) |
|---|---|---|
| Cần khóa / đăng ký | Không | Có – khóa Open API của một công ty chứng khoán |
| Tính chính thức | **Không chính thức**, có thể bị đổi hoặc chặn bất cứ lúc nào | Chính thức, theo điều khoản của nguồn |
| Đã chạy trên dữ liệu thật | Có (25/12/2026) | Chưa – chưa có khóa để thử |

> Cập nhật 24/12/2026: adapter vnstock viết lại cho **vnstock thế hệ 6**. Các bản vnstock cũ (3.x, 5.x) đã ngừng hoạt động từ 10/11/2026 và **không còn trên PyPI**; `pip install vnstock` sẽ báo "No matching distribution".

## 1. Cách nhanh nhất: nguồn công khai, không cần khóa

Adapter `backend/app/providers/public_provider.py`. Không cần cài thêm gì (dùng `httpx` đã có sẵn).

### 1.1 Lấy gì, từ đâu

| Dữ liệu | Nguồn |
|---|---|
| Nến ngày và nến 1 phút của cổ phiếu, chỉ số, hợp đồng VN30F1M | Biểu đồ của DNSE Entrade (`services.entrade.com.vn/chart-api`) |
| Khối ngoại mua/bán ròng theo phiên | CafeF (`cafef.vn/du-lieu/Ajax/PageNew`) |
| Giá trị giao dịch theo phiên của chỉ số (khớp lệnh + thỏa thuận) | CafeF (lịch sử giá chỉ số, khoảng một năm gần nhất) |
| Báo cáo tài chính 12 quý gần nhất (kết quả kinh doanh + cân đối kế toán rút gọn) | CafeF |
| Số cổ phiếu lưu hành, sàn niêm yết hiện tại | CafeF |
| Tin công bố của doanh nghiệp (tiêu đề, tóm tắt, đường dẫn về bài gốc) | CafeF |

### 1.2 Điều cần biết trước
- Đây là những địa chỉ mà **chính trang web của họ gọi**, không phải API có tài liệu hay cam kết. Nguồn có thể đổi định dạng hoặc chặn truy cập bất cứ lúc nào. Khi đó ứng dụng **báo lỗi nguồn và giữ dữ liệu cũ**, không bao giờ rơi về dữ liệu mô phỏng.
- Không nguồn nào ở đây công bố điều khoản cho phép phát lại dữ liệu cho người khác → **chỉ nên dùng cá nhân**. Máy chủ mở ra Internet nên đặt `ALLOW_REGISTRATION=false` (đóng đăng ký tài khoản mới, tài khoản đã có vẫn dùng bình thường).
- Adapter gọi thưa và không giả làm trình duyệt: nghỉ giữa các lượt gọi, thử lại có giãn cách, tạm ngừng 90 giây với máy chủ đang lỗi. Đo ngày 25/12/2026: lần nạp đầu khoảng 500 lượt gọi trong 2,5 phút; mỗi ngày sau đó khoảng 450 lượt. VNDirect và TCBS chặn truy cập tự động nên không dùng.
- **Chỉ có dữ liệu cuối ngày**: nến ngày của hôm nay chỉ được lưu sau 15:00, khi nguồn đã có (ngày 25/12/2026: 15:07 chưa có, 15:11 đã có; ứng dụng nạp lúc 15:27). Trong giờ giao dịch ứng dụng hiển thị phiên liền trước.

### 1.3 Thử nguồn trước khi chuyển ứng dụng
Chạy được khi `DATA_PROVIDER` còn là `demo`; chỉ đọc, không ghi gì vào cơ sở dữ liệu:
```powershell
cd backend
.\.venv\Scripts\python.exe -m app.manage check-data public        # thêm mã để thử mã khác: check-data VCB public
```
Dòng 2 (VN-Index) và 3 (cổ phiếu, kiểm luôn đơn vị giá và độ mới) phải **ĐẠT**.

### 1.4 Bật
Đặt `DATA_PROVIDER=public` trong `backend/.env` (máy chủ công khai: `backend/.env.production`) rồi khởi động lại backend.
- Lần đầu sau khi đổi nguồn, hệ thống xóa dữ liệu thị trường mô phỏng **và mọi kết quả tính từ nó** (tín hiệu, lịch sử điểm, kết quả backtest, thông báo đã phát) rồi nạp 3 năm dữ liệu thật. Dữ liệu người dùng tự nhập (danh mục, giao dịch, lệnh giả lập, danh sách theo dõi, quy tắc cảnh báo, nhật ký) **giữ nguyên** – lệnh giả lập khớp lúc còn dữ liệu mô phỏng vẫn mang giá mô phỏng; đặt lại ở màn hình Giao dịch giả lập nếu cần.
- Nguồn lỗi lúc khởi động: không xóa gì, `/api/health` và `/api/system` trả `data.error`, giao diện hiện hộp đỏ "Nguồn dữ liệu thật đang lỗi".
- Gõ sai tên nguồn (ví dụ `DATA_PROVIDER=pubic`): backend từ chối chạy thay vì lặng lẽ dùng dữ liệu mô phỏng.

### 1.5 Giới hạn (đo ngày 25/12/2026 – ghi rõ để không hiểu nhầm)
- **Không có**: dòng tiền kinh doanh, dòng tiền tự do, cổ tức, NIM/nợ xấu/CASA của ngân hàng, cơ cấu cổ đông, giao dịch tự doanh. Hệ quả: các ô này để trống; định giá DCF và chiết khấu cổ tức ghi "Không áp dụng"; điểm chất lượng chấm mức trung tính cho phần dòng tiền và ghi "chưa có số liệu dòng tiền KD"; chiến lược cổ tức không phát tín hiệu; chiến lược giá trị bỏ điều kiện dòng tiền và nói rõ trong lý do; bộ lọc "Dòng tiền kinh doanh tốt" và "Trả cổ tức cao" trả về rỗng.
- **Giá trị giao dịch (GTGD)**: nguồn giá chỉ cho khối lượng.
  - Cổ phiếu: GTGD = khối lượng khớp lệnh × giá đóng cửa – xấp xỉ, lệch vài phần trăm so với số của sở và không gồm giao dịch thỏa thuận (FPT 24/12/2026: 339 tỷ so với 350 tỷ khớp lệnh thật).
  - Chỉ số: số thật của CafeF cho khoảng một năm gần nhất (VN-Index 24/12/2026: 13,06 nghìn tỷ). Phiên cũ hơn, phiên CafeF để trống và phiên vừa đóng cửa mà CafeF chưa kịp cập nhật là **số ước lượng** (khối lượng × điểm chỉ số × hệ số đo từ các phiên có số thật), được thay bằng số thật ở lần đồng bộ sau.
  - VN30F1M: số hợp đồng × điểm × 100.000 đ.
- **Nợ/Vốn chủ** tính bằng tổng nợ phải trả (nguồn không tách nợ vay) nên cao hơn tỷ lệ nợ vay thông thường.
- **Tổng tài sản** của nguồn sai với nhiều mã (nhỏ hơn cả vốn chủ) → adapter dùng nợ phải trả + vốn chủ.
- **Ngày công bố báo cáo** nguồn không cho → ước lượng cuối quý + 30 ngày. **EPS từng quý** tính theo số cổ phiếu lưu hành hiện tại.
- **Chỉ số**: có VNINDEX, VN30, HNXINDEX, UPCOM, VN100, VN30F1M; không có VNMID, VNSML. VN100 chỉ có khoảng 330 phiên, UPCoM thiếu khoảng 200 phiên trong 3 năm.
- **Giá điều chỉnh**: chuỗi 3 năm của 62 mã không có phiên nào nhảy quá 16% nên nhiều khả năng đã điều chỉnh chia tách/cổ tức, nhưng nguồn không công bố cách điều chỉnh. Mỗi lần đồng bộ, hệ thống tải lại 7 ngày cuối đã lưu và so với nguồn: giá đóng cửa lệch quá 0,2% (hoặc giá trị giao dịch lệch quá 2 lần) nghĩa là nguồn đã điều chỉnh lại quá khứ → **nạp lại toàn bộ lịch sử giá của mã đó** (nếu không, chuỗi cũ nối với nến mới sẽ tạo một phiên "sụt giá" giả và tín hiệu sai). Tín hiệu và lịch sử điểm đã ghi trước đó của mã không được tính lại.
- **Số liệu công bố muộn**: CafeF công bố khối ngoại sau khi DNSE có nến ngày (đo ngày 25/12/2026: nến ngày có lúc ~15:10, khối ngoại ~15:32), nên lúc nạp phiên mới cột khối ngoại của phiên đó còn bằng 0. Tác vụ nền nhận ra tình huống này (phiên mới nhất không mã nào có khối ngoại trong khi các phiên trước có), 20 phút một lần hỏi nguồn về 3 mã giao dịch nhiều nhất, tối đa 12 lần; nguồn có số thì đồng bộ thêm một lượt – bước tải lại 7 ngày cuối sẽ bù khối ngoại và thay giá trị giao dịch ước lượng của chỉ số bằng số thật. Trong khoảng chờ đó (thường dưới 1 giờ sau khi nạp phiên) khối ngoại của phiên mới nhất hiển thị 0.
- **Ngày nghỉ lễ**: hệ thống không có lịch nghỉ; ngày lễ rơi vào thứ Hai–thứ Sáu sẽ hiện "dữ liệu trễ" cho tới phiên kế tiếp.
- Phiên mà một sàn không có giao dịch (ví dụ HNX ngày 24/12/2026 trên cả hai nguồn) thì các mã sàn đó dừng ở phiên trước.

## 2. Nguồn có khóa: thư viện `vnstock` thế hệ 6

### 2.1 Điều cần biết trước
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

### 2.2 Cài đặt
```powershell
cd backend; .\.venv\Scripts\Activate.ps1
pip install -U --extra-index-url https://vnstocks.com/api/packages "vnstock>=6.0.0,<7" "vnstock-oapi>=0.1.0,<1"
vnstock doctor
```
(`vnstock doctor` liệt kê nguồn nào đã có khóa; dòng "Chưa có khoá" ở nguồn bạn không dùng chỉ là thông tin.)

### 2.3 Khai báo khóa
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

### 2.4 Thử khóa trước khi chuyển ứng dụng
Chạy được ngay cả khi `DATA_PROVIDER` còn là `demo` – lệnh gọi thẳng adapter vnstock, chỉ đọc, không ghi vào cơ sở dữ liệu và không in giá trị khóa:
```powershell
cd backend
.\.venv\Scripts\python.exe -m app.manage check-data vnstock        # thêm mã để thử mã khác: check-data VCB vnstock
```
Lệnh in lần lượt: biến khóa nào đã điền, VN-Index 14 ngày, một cổ phiếu 30 ngày (kiểm tra luôn đơn vị giá và độ mới), khối ngoại, nến phút, báo cáo tài chính. Dòng 2 và 3 phải **ĐẠT**; dòng 4–6 không bắt buộc – thiếu mục nào thì màn hình tương ứng thiếu số liệu. Khi chưa có khóa, dòng 2–3 báo `Chưa có khoá: ... code=VNSTOCK_CREDENTIAL_MISSING`.

### 2.5 Khởi động và kiểm tra
Khi bước 2.4 đạt, đặt `DATA_PROVIDER=vnstock` rồi khởi động lại backend. Khi khởi động, `data_sync` **gọi thử nến 14 ngày của VN-Index trước**; nếu thiếu khóa/mất mạng thì:
- không xóa dữ liệu cũ, không rơi về dữ liệu mô phỏng;
- `GET /api/system` và `/api/health` trả `data.error` ghi rõ nguyên nhân (ví dụ `Chưa có khoá: SSI_API_KEY, SSI_API_SECRET ... code=VNSTOCK_CREDENTIAL_MISSING`);
- Tổng quan và Cài đặt → Hệ thống hiện hộp đỏ "Nguồn dữ liệu thật đang lỗi".

Khi khóa hợp lệ, lần đầu sẽ tải lịch sử giá ngày cho 62 mã trong `providers/universe.py` + 8 chỉ số và BCTC quý (nếu có khóa fhsc); mất vài phút tùy hạn mức nguồn. Các lần sau chỉ tải phần thiếu. Admin có thể bấm **Cài đặt → Quản trị → Đồng bộ dữ liệu**.

### 2.6 Giới hạn của adapter vnstock 6 (ghi rõ để không hiểu nhầm)
- **Khối ngoại ròng theo phiên**: lấy qua `equity(...).foreign_flow(interval="1D")` ở nguồn `dnse`/`fhsc`/`ssi`; nguồn `tcbs` không có → bằng 0.
- **Nến trong phiên** (`interval=1m`): phụ thuộc nguồn; nếu nguồn không có, Radar dùng nến ngày.
- **Báo cáo tài chính**: chỉ `fhsc`; adapter dùng bảng `ratio(period="quarter")` (40 chỉ số nguồn tính sẵn). Thiếu khóa fhsc → tab Cơ bản/Định giá thiếu số liệu, log cảnh báo một lần.
- **Tin tức**: vnstock 6 không có luồng tin → trang Tin tức trống cho tới khi cắm nguồn tin (RSS, API báo chí) vào `get_news()`.
- Tự doanh, lệnh lớn, bước giá: không có.
- Hạn mức tần suất do nguồn đặt; vũ trụ 62 mã + 8 chỉ số mỗi ngày nằm trong mức cá nhân thông thường. Không mở rộng toàn sàn khi chưa kiểm tra hạn mức (`vnstock keys check <nguồn>`).
- Người dùng tự chịu trách nhiệm về điều khoản Open API của nguồn (`vnstock-oapi terms <nguồn>`).

## 3. Viết adapter cho nhà cung cấp khác (SSI FastConnect trực tiếp, FireAnt, Vietstock…)
Tạo `backend/app/providers/ten_nguon.py` kế thừa `DataProvider` (`providers/base.py`) và cài đủ (`public_provider.py` là ví dụ đầy đủ, có kiểm thử bằng máy chủ giả trong `tests/test_public_provider.py`):

| Phương thức | Trả về |
|---|---|
| `list_instruments()` | danh sách `InstrumentInfo(ticker, name, exchange, sector, shares_outstanding, is_index)` |
| `get_daily_bars(ticker, start, end)` | DataFrame `date, open, high, low, close, volume, value, foreign_net` (giá đơn vị đồng) |
| `get_intraday(ticker, session_date)` | DataFrame `time, open, high, low, close, volume` (nến 1 phút) |
| `get_fundamentals(ticker)` | list `{period, published_at, data{...}}` – khóa gợi ý: `revenue, net_profit, eps, roe, roa, pe, pb, debt_to_equity, ocf, fcf, dividend_yield`, ngân hàng thêm `nim, cir, npl, ldr, casa` |
| `get_news(since)` | list `NewsRecord(title, summary, source, url, published_at, tickers, sectors)` |
| `meta()` | `ProviderMeta(name, mode="REAL", description, as_of)` |

Đăng ký trong `providers/__init__.py::get_provider()` theo giá trị `DATA_PROVIDER`, thêm biến khóa API vào `config.py` và `.env.example`. Nguyên tắc: khi lỗi mạng/khóa sai phải **ném lỗi rõ ràng**, không được âm thầm rơi về dữ liệu mô phỏng (bước kiểm tra trước trong `data_sync.sync_all` áp dụng cho mọi provider `mode="REAL"`). Chỉ tiêu nào nguồn không có thì trả `None` – đừng điền 0: phần phân tích phân biệt "thiếu" với "bằng 0/âm" (`tests/test_missing_data.py`).

## 4. Dữ liệu thời gian thực
`/ws/quotes` phát lại nến phút của phiên gần nhất. Với nguồn có WebSocket (SSI FastConnect streaming, DNSE Lightspeed, hoặc `vnstock_pipeline[stream]`), thay thân hàm `ws_quotes` trong `main.py` bằng việc đăng ký kênh của nhà cung cấp và chuyển tiếp từng tick; giữ nguyên định dạng gói `{ticker, time, price, volume, change_pct}` để frontend không đổi.

## 5. Lịch đồng bộ
Với nguồn thật, `main.py::_scheduler` (5 phút một lần) gọi `bootstrap.refresh_if_new_session()`: khi phiên gần nhất đã đóng cửa (sau 15:00, thứ Hai–thứ Sáu) mà cơ sở dữ liệu chưa có phiên đó, nó hỏi nguồn **một lượt** về VN-Index; nguồn đã có nến mới thì nạp phần còn thiếu và tính lại, chưa có thì 20 phút sau hỏi lại. Sau khi nạp, nó tiếp tục hỏi (thưa, có giới hạn) cho tới khi nguồn công bố nốt khối ngoại của phiên đó rồi đồng bộ thêm một lượt để bù. Không cần khởi động lại máy chủ mỗi ngày. Quản trị viên vẫn có thể bấm **Cài đặt → Quản trị → Đồng bộ dữ liệu**. Nguồn `tcbs` của vnstock cần OTP mỗi phiên nên không hợp với lịch tự động.

Đã quan sát trên máy chủ thật ngày 25/12/2026: 15:07 hỏi nguồn – chưa có nến hôm nay; 15:27 hỏi lại – đã có, nạp 63 nến của phiên 25/12 (khoảng 380 lượt gọi trong 1,5 phút), tính lại trong 18 giây, không cảnh báo. Mới quan sát một phiên; chưa biết nguồn có ngày nào công bố nến muộn hơn nhiều không. Ngoài ra có kiểm thử với nguồn giả (`tests/test_source_switch.py`).

## 6. Kiểm tra sau khi kết nối
1. `GET /api/system` → `data.mode == "REAL"`, `data.error == null`, `freshness.stale == false`.
2. Giao diện không còn nhãn DEMO; nhãn REAL kèm ngày dữ liệu; không có hộp đỏ lỗi nguồn.
3. So vài con số với một bảng giá bất kỳ: giá đóng cửa và khối lượng phiên gần nhất của 2–3 mã, điểm VN-Index.
