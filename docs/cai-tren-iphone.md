# Cài StockVision AI lên iPhone qua link GitHub

Tài liệu này mô tả cách biến StockVision AI thành ứng dụng cài được trên iPhone (và Android, máy tính) chỉ bằng một đường link GitHub.

> **Link đang chạy:** <https://minhkhuong266-crto.github.io/stockvision-ai/> – phát hành từ kho <https://github.com/minhkhuong266-crto/stockvision-ai> ngày 25/12/2026. Mục 2 bên dưới đã làm xong cho kho này; chỉ cần làm lại nếu tạo kho khác.

## 1. Cách hoạt động

```
iPhone (Safari)  ──►  https://<tai-khoan>.github.io/<ten-kho>/     giao diện (trang tĩnh, GitHub Pages lưu miễn phí)
        │
        └────────►  https://<may-chu-api>                          tài khoản + dữ liệu + phân tích (FastAPI)
```

- **Giao diện** được build thành trang tĩnh và đưa lên **GitHub Pages**. Đây là "link cài đặt".
- **Máy chủ API** (đăng nhập, dữ liệu, tính toán) chạy ở nơi khác vì GitHub không chạy được Python. Xem [trien-khai-may-chu.md](trien-khai-may-chu.md).
- Ứng dụng là **PWA** (Progressive Web App): cài từ Safari bằng "Thêm vào MH chính", có biểu tượng riêng, mở toàn màn hình, tự cập nhật.

> **Không phải ứng dụng App Store.** Tệp cài `.ipa` gốc cần máy Mac + tài khoản Apple Developer (99 USD/năm) và phải qua TestFlight/App Store – GitHub không phát hành được loại này cho iPhone thường. PWA là cách duy nhất cài "qua link" mà không cần các thứ trên.

## 2. Đưa ứng dụng lên GitHub (làm một lần)

Yêu cầu: tài khoản GitHub và Git trên máy (`winget install Git.Git`).

1. **Tạo kho** trên GitHub, ví dụ `stockvision-ai`. Kho phải ở chế độ **Public** – GitHub Pages miễn phí chỉ hoạt động với kho công khai (kho riêng tư cần gói GitHub Pro).
   Tệp `.env`, cơ sở dữ liệu `*.db` và thư mục build đã nằm trong `.gitignore` nên không bị đưa lên.
2. **Đẩy mã lên** (chạy trong thư mục `stockvision-ai`):

   ```powershell
   git init -b main
   git add .
   git commit -m "StockVision AI"
   git remote add origin https://github.com/<tai-khoan>/stockvision-ai.git
   git push -u origin main
   ```
3. **Bật Pages**: trên GitHub mở kho → *Settings* → *Pages* → *Build and deployment* → *Source*: chọn **GitHub Actions**.
4. Mở tab *Actions* → workflow **"Phát hành ứng dụng lên GitHub Pages"** tự chạy (khoảng 2–3 phút; có thể bấm *Run workflow* để chạy lại). Khi xong, link ứng dụng là:

   ```
   https://<tai-khoan>.github.io/stockvision-ai/
   ```
5. *(Tùy chọn)* Gắn sẵn địa chỉ máy chủ API để người dùng không phải tự nhập: *Settings* → *Secrets and variables* → *Actions* → tab *Variables* → *New repository variable* → tên `API_URL`, giá trị `https://...` → chạy lại workflow.

Mỗi lần `git push` thay đổi trong `frontend/`, GitHub tự build và phát hành lại; ứng dụng đã cài tự nhận bản mới ở lần mở kế tiếp.

## 3. Cài lên iPhone

1. Mở link ở mục 2 bằng **Safari**.
2. Bấm nút **Chia sẻ** (ô vuông có mũi tên lên) → **Thêm vào MH chính** → **Thêm**.
3. Mở ứng dụng từ biểu tượng StockVision trên màn hình chính.
4. Lần đầu: nếu chưa gắn `API_URL`, ứng dụng hỏi **địa chỉ máy chủ** – dán địa chỉ `https://...` của máy chủ API rồi bấm *Kết nối*.
5. **Đăng ký** tài khoản hoặc đăng nhập.

Trong ứng dụng cũng có trang hướng dẫn: menu người dùng → *Cài lên điện thoại* (đường dẫn `/install`).

Lưu ý trên iPhone:
- Mở link trong Zalo/Facebook/Messenger sẽ không thấy "Thêm vào MH chính" – bấm ⋯ → *Mở bằng Safari*.
- Bản đã cài có bộ nhớ riêng, tách khỏi Safari → đăng nhập lại một lần sau khi cài.
- Trang chạy HTTPS nên máy chủ API cũng **bắt buộc HTTPS**; địa chỉ `http://192.168...` trong mạng nội bộ sẽ bị trình duyệt chặn.

## 4. Build và xem thử trên máy

```powershell
cd frontend
$env:NEXT_PUBLIC_BASE_PATH = "/stockvision-ai"   # trùng tên kho
npm run build:pages                               # tạo thư mục out/
npm run preview:pages                             # http://localhost:4173/stockvision-ai/
```

| Biến | Ý nghĩa |
|---|---|
| `NEXT_PUBLIC_BASE_PATH` | Tiền tố đường dẫn = `/<ten-kho>`. Workflow tự lấy từ GitHub. Để trống nếu dùng tên miền riêng. |
| `NEXT_PUBLIC_API_URL` | Địa chỉ máy chủ API mặc định (`https://...`). Để trống: người dùng nhập trong ứng dụng. |
| `BUILD_ID` | Mã bản build để service worker dọn cache cũ (workflow dùng mã commit). |

Khác biệt của bản tĩnh so với bản chạy `npm run dev`: trang cổ phiếu dùng địa chỉ `/stock?t=FPT` (bản cũ `/stock/FPT` được chuyển hướng khi chạy máy chủ Next), không có chuyển hướng phía máy chủ.

## 5. Đã kiểm thử gì

- Build tĩnh 34 trang với tiền tố `/stockvision-ai`; manifest, 3 biểu tượng, 11 ảnh khởi động, service worker đều tải đúng đường dẫn; không còn yêu cầu 404.
- Chạy thử ở khung 375×812 (cỡ iPhone) trên trình duyệt máy tính: đăng ký → mã xác thực email → vào ứng dụng → menu *Thêm* → trang Tài khoản (hồ sơ, 2FA có mã QR, danh sách thiết bị) → đăng xuất → đăng nhập bằng số điện thoại → xóa tài khoản.

- Ngày 25/12/2026, trên kho GitHub thật: workflow **Phát hành ứng dụng lên GitHub Pages** (build 32 giây, phát hành 11 giây) và workflow **Kiểm thử** đều chạy đạt ngay lần đầu.
- Link đang chạy: trang chủ, `/login/`, `/install/`, `/stock/`, manifest, biểu tượng và `sw.js` đều trả mã 200. Mở bằng Microsoft Edge (khung cỡ điện thoại): service worker đăng ký và kích hoạt đúng phạm vi `/stockvision-ai/`, đã lưu cache khung giao diện, không có lỗi trên console; ứng dụng hiện màn hình *Kết nối máy chủ* như thiết kế vì lúc đó chưa gắn `API_URL`.
- Sau khi gắn `API_URL` (cùng ngày): mở link bằng Edge với hồ sơ trình duyệt trắng, ứng dụng tự gọi máy chủ và hiện dữ liệu, không phải nhập địa chỉ; trình duyệt từng nhập tay địa chỉ cũ tự bỏ địa chỉ đó.
- **Trên iPhone thật (25/12/2026):** người dùng mở link, ứng dụng tự kết nối máy chủ và đăng ký được tài khoản. Phía máy chủ ghi nhận đúng một tài khoản mới, phiên đăng nhập đến từ iPhone (iOS 18.7) qua đường hầm Cloudflare.

**Chưa kiểm thử được:**
- Rà lần lượt 20 màn hình trên iPhone (Safari dùng nhân trình duyệt khác với Edge) – mới thử luồng mở ứng dụng và đăng ký.
- Trên iPhone: chế độ ngoại tuyến, việc tự nhận bản mới sau khi phát hành lại, và việc tự nhận địa chỉ máy chủ mới sau khi khởi động lại máy chủ.

## 6. Giới hạn hiện tại

- Không có thông báo đẩy (Web Push) – cảnh báo xem trong ứng dụng hoặc qua Telegram.
- Không dùng được Face ID/Touch ID (passkey) để đăng nhập; phiên đăng nhập giữ 30 ngày khi chọn *Ghi nhớ đăng nhập*.
- Cần mạng để xem số liệu; khi mất mạng ứng dụng mở được khung giao diện và báo đang ngoại tuyến.
- iOS có thể xóa dữ liệu của PWA nếu không mở trong thời gian dài → cần đăng nhập lại.
