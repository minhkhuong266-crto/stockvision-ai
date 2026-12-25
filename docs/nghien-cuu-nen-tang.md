# Nghiên cứu hai nền tảng tham khảo

Ngày đọc: 24/12/2026. Chỉ đọc nội dung công khai, không đăng nhập. Mọi điểm không đọc được ghi "chưa xác minh".

**Phạm vi đọc và ghi chú phương pháp**
- Finbox: https://finbox.vn/ chuyển hướng tới https://about.finbox.vn/ (đọc được). Trang dùng thử (https://www.finbox.vn/trial/) chỉ trả về logo, không có nội dung giá.
- StockTraders AI: https://stocktradersai.vn/ chỉ trả về tiêu đề "StockTraders AI" (nội dung render bằng JavaScript), không đọc được tính năng, giá hay hướng dẫn.

## 1. Finbox

**Định vị:** "Finbox - AI Chứng khoán", ứng dụng hỗ trợ đầu tư dùng thuật toán AI để đưa ra tín hiệu mua - bán. Thành lập từ 2017, chủ thể là Công ty Cổ phần Đầu tư Finbox.

**Tính năng được mô tả công khai**
- Xác định xu hướng thị trường và tín hiệu.
- Xếp hạng doanh nghiệp: "Finbox Rating" cho toàn bộ doanh nghiệp trên sàn.
- Thư viện bộ lọc có sẵn, người dùng tự tạo bộ lọc riêng; trang nhắc xử lý "1700 mã".
- Biểu đồ kỹ thuật; thông báo và cảnh báo 24/7.
- Săn tin: AI thu thập và phân loại tin từ kênh tài chính và diễn đàn.
- Sức mạnh dòng tiền và bản đồ sức mạnh ngành được nhắc trong phần chỉ báo độc quyền, không có trang chi tiết.
- Dự báo sóng và chiến lược phân bổ vốn: không thấy. Chưa xác minh.

**Cách trình bày tín hiệu và điểm**
- Thuật ngữ: "điểm mua", "điểm bán", "chờ mua", "chờ bán", "xếp hạng cổ phiếu", "xu hướng thị trường", "tìm mã/ngành mạnh nhất".
- Quy trình 7 bước: Acquire, Organize, Analyze, Decide, Notify, Review, Upgrade.
- Tín hiệu gửi qua website, app, Zalo và Telegram.
- Trang nói mọi tín hiệu được lưu lịch sử và đánh giá công khai, nhưng số liệu cụ thể không có. Chưa xác minh.
- Nêu "hơn 150 chỉ số low level và hơn 50 chỉ số high level"; công thức và trọng số không công bố.

**Giá và gói:** có nút nâng cấp "gói Pro" và dùng thử "bản VIP". Không có bảng giá. Chưa xác minh.

**Hạn chế thấy được**
- Tuyên bố "hiệu suất vượt trội", "50.000+ người dùng" không kèm số liệu kiểm chứng.
- Nhãn "điểm mua/điểm bán" dễ bị hiểu là khuyến nghị đầu tư; phương pháp tính điểm không được giải thích.
- Không thấy tuyên bố miễn trừ rủi ro trong phần đã đọc. Chưa xác minh.

## 2. StockTraders AI

Định vị, tính năng, cách hiển thị và giá: **chưa xác minh** (trang chỉ trả về tên thương hiệu). Phần "cách tiếp cận theo sóng thị trường, dòng tiền ngành và chiến lược giải ngân" trong đặc tả được dùng làm giả thuyết thiết kế, không phải kết quả quan sát.

## Gợi ý cho StockVision AI (đã áp dụng trong thiết kế)

1. Nhãn hành động rõ ràng cho tín hiệu (theo dõi, chuẩn bị mua, mua thăm dò, mua xác nhận, ..., cắt lỗ) kèm điều kiện kích hoạt, điều kiện mất hiệu lực và thời hạn.
2. Lưu lịch sử mọi tín hiệu, có mã định danh và phiên bản thuật toán; công bố tỷ lệ đúng, lợi nhuận trung bình, drawdown trên trang "Hiệu suất AI".
3. Xếp hạng doanh nghiệp hiển thị từng thành phần điểm (8 tiêu chí, tổng 100) và lý do tăng/giảm.
4. Bộ lọc có thư viện 30 mẫu, tự tạo điều kiện AND/OR/NOT, lưu và gắn cảnh báo.
5. Sức mạnh ngành và luân chuyển dòng tiền (RRG) đặt ngay trên Dashboard.
6. Tin tức phân loại theo mã, ngành, sắc thái; luôn ghi nguồn và thời điểm; DEMO ghi rõ là mô phỏng.
7. Mỗi tín hiệu kèm cảnh báo rủi ro, thời điểm dữ liệu và nhãn nguồn dữ liệu.
8. Khác biệt với Finbox: công khai phương pháp, trọng số có thể chỉnh (trang Cài đặt/Admin), tách bạch điểm chất lượng với tín hiệu giao dịch.
9. Không cam kết tỷ lệ thắng; mọi số liệu hiệu suất đều từ backtest hoặc forward test có ghi rõ.
