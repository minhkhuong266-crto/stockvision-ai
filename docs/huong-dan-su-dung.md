# Hướng dẫn sử dụng StockVision AI

## Bắt đầu
1. Mở http://localhost:3000. Giao diện tối là mặc định; nút mặt trời/mặt trăng ở góc phải để đổi sáng/tối.
2. Nhãn **DEMO** cạnh ô tìm kiếm cho biết đang dùng dữ liệu mô phỏng, kèm ngày dữ liệu. Khi kết nối dữ liệu thật nhãn đổi thành **REAL**.
3. Bấm **Đăng nhập** (tài khoản thử `demo@stockvision.local` / `Demo123!`) để dùng Danh mục, Giao dịch ảo, Nhật ký, Cảnh báo, Trợ lý AI có lưu lịch sử và bảng "Hôm nay nên làm gì?".
4. Nút **Người mới / Chuyên nghiệp**: chế độ Người mới rút gọn menu còn 9 mục và hiện dấu **?** cạnh thuật ngữ để giải thích; chế độ Chuyên nghiệp hiện đủ 20 mục.
5. Ô tìm kiếm trên cùng: gõ mã (FPT, HPG…) và Enter để mở trang cổ phiếu.
6. Trên điện thoại, thanh dưới cùng có 5 mục: Tổng quan, Thị trường, Radar AI, Danh mục, Trợ lý AI. Ứng dụng cài được như PWA (Thêm vào màn hình chính).

## Các màn hình
| Menu | Dùng để làm gì |
|---|---|
| **Tổng quan** | 8 chỉ số với biểu đồ nhỏ; đồng hồ Sức khỏe thị trường 0–100 và 6 thành phần; bản tin AI theo phiên; chu kỳ 9 giai đoạn; cảnh báo đảo chiều; bản đồ nhiệt (chọn kỳ: trong phiên → 1 năm, diện tích theo vốn hóa hoặc GTGD, bấm ô để mở mã); bảng "Hôm nay nên làm gì?" với 12 dòng tóm tắt và 5 danh sách Top 10. |
| **Thị trường** | Xu hướng & chu kỳ, Dự báo 1/2/3/5/10/20 phiên với 3 kịch bản (xác suất chỉ hiện khi mô hình đạt độ tin cậy ngoài mẫu), cảnh báo đảo chiều, độ rộng. |
| **Dòng tiền** | Bảng ngành (điểm, dòng tiền vào/ra, xu hướng, pha), cổ phiếu đang hút tiền (Smart Money), khối ngoại theo ngành. |
| **Sóng ngành** | Bản đồ RRG 4 góc (Dẫn dắt/Suy yếu/Tụt hậu/Cải thiện) với nút phát hoạt hình vệt lịch sử; ngành chuẩn bị nổi sóng (7 tiêu chí); bấm ngành để xem thành phần. |
| **Radar AI** | Danh sách mã có điểm sẵn sàng bùng nổ, lọc theo dải/ngành, bấm dòng để xem 9 thành phần và lý do; mục bẫy tăng/giảm giá. |
| **Tín hiệu** | Lọc theo loại (11 loại), chiến lược (14), trạng thái, số ngày; bấm dòng xem chi tiết: vùng mua, dừng lỗ, mục tiêu, R:R, lý do, điều kiện vô hiệu, lịch sử sự kiện, mã tín hiệu và phiên bản thuật toán. Tab "Đang mở" và "Thuật ngữ". |
| **Bộ lọc** | 30 bộ lọc sẵn theo nhóm; bộ lọc tùy chỉnh với nhóm VÀ/HOẶC/KHÔNG, lưu/tải; lọc bằng câu tiếng Việt (ví dụ: *"Tìm cổ phiếu ngân hàng có P/E dưới 10, ROE trên 15%, đang tích lũy ít nhất 20 phiên và chưa tăng quá 5% trong 1 tháng"*); xuất CSV. |
| **Biểu đồ** | Nến đa khung 1m → 1M, bật/tắt MA/EMA/Bollinger/Ichimoku/VWAP, RSI/MACD/khối lượng, vùng hỗ trợ–kháng cự và vùng mua/dừng lỗ/mục tiêu của tín hiệu gần nhất. |
| **Doanh nghiệp** | Báo cáo tài chính quý/TTM, biểu đồ tăng trưởng, chỉ tiêu riêng ngân hàng/chứng khoán, so sánh cùng ngành. |
| **Định giá** | P/E, P/B, PEG, DCF (FCFF/FCFE), EV/EBITDA, DDM, thu nhập thặng dư (ngân hàng); 3 kịch bản; bảng độ nhạy; nhập giả định riêng để tính lại. |
| **Danh mục** | Tạo danh mục, thêm giao dịch (mua/bán/nạp/rút/cổ tức/chia tách) hoặc nhập CSV/Excel; vị thế, giá vốn, lãi lỗ, tỷ trọng; Portfolio Health Score; phân bổ ngành; đường tài sản so VN-Index; Sharpe/Sortino/MaxDD; stress test. |
| **Quản trị vốn** | Máy tính khối lượng theo % rủi ro (có phí, thuế, trượt giá, lô 100) và kế hoạch giải ngân 3 bước; dừng lỗ ATR/trailing; tỷ trọng tối đa theo sức khỏe thị trường; stress test −3/−5/−10/−20 %; 3 phương án phân bổ; checklist kỷ luật. |
| **Tin tức** | Tin đã khử trùng lặp, cảm xúc, mức ảnh hưởng, mã/ngành liên quan, tác động chính sách. |
| **Trợ lý AI** | Hỏi bằng tiếng Việt: thị trường hôm nay, phân tích mã, so sánh, tại sao tăng/giảm, danh mục có rủi ro gì, giảm 5 % thì sao, phân bổ 100 triệu, lọc cổ phiếu, thuật ngữ. Câu trả lời tách **[Dữ kiện] / [Nhận định] / [Dự báo]**, ghi thời điểm dữ liệu; thẻ trạng thái cho biết đang dùng LLM hay chế độ quy tắc. |
| **Backtest** | Chọn chiến lược, vũ trụ, thời gian, vốn, phí/thuế/trượt giá, giới hạn thanh khoản, lọc thị trường, walk-forward → đường tài sản, drawdown, lợi suất tháng, bảng lệnh, danh sách kiểm soát thiên lệch; lịch sử lần chạy. |
| **Giao dịch ảo** | Tài khoản 100 triệu ảo, đặt lệnh MP/LO, phí thuế thật, quy tắc T+2, đặt lại tài khoản. |
| **Nhật ký** | Ghi lý do, kế hoạch, cảm xúc, lỗi; AI phát hiện mua đuổi, bán hoảng loạn, không cắt lỗ…; điểm kỷ luật; báo cáo tuần/tháng. |
| **Cảnh báo** | Tạo luật (giá, khối lượng, tín hiệu, dừng lỗ/mục tiêu, điểm AI, dòng tiền ngành, phân phối, tin, bộ lọc), kênh trong ứng dụng/Telegram, giờ yên lặng, ưu tiên; danh sách sự kiện và đánh dấu đã đọc; "Chạy kiểm tra ngay". |
| **Hiệu suất AI** | Tỉ lệ thắng, lợi nhuận trung bình, profit factor theo chiến lược và tháng, tín hiệu đã đóng gần đây. |
| **Cài đặt** | Hồ sơ, chế độ, mức rủi ro mỗi lệnh, xóa tài khoản; giao diện; thông tin hệ thống; **Quản trị** (admin): trọng số Market Health và Rating (tổng = 100), tính toán lại, đồng bộ dữ liệu, người dùng, nhật ký kiểm toán. |

## Quy trình gợi ý mỗi ngày (5 phút)
1. **Tổng quan** → xem Sức khỏe thị trường và bản tin. Dưới 40 điểm: ưu tiên giữ tiền mặt theo "Tỷ trọng tối đa" ở Quản trị vốn.
2. **Hôm nay nên làm gì?** → đọc 12 dòng tóm tắt; mở các mã trong "Chuẩn bị bùng nổ" và "Tín hiệu mua mới".
3. Với mỗi mã quan tâm: trang cổ phiếu → tab Tổng quan (vì sao điểm như vậy), Kỹ thuật (vùng mua, dừng lỗ), Dòng tiền, Tin tức.
4. **Quản trị vốn** → tính khối lượng theo % rủi ro trước khi đặt lệnh; ghi vào **Nhật ký** lý do và kế hoạch.
5. Cuối tuần: **Hiệu suất AI** và báo cáo kỷ luật tuần trong **Nhật ký**.

## Lưu ý quan trọng
- Mọi điểm số, tín hiệu, dự báo là kết quả thuật toán hỗ trợ ra quyết định, **không phải khuyến nghị đầu tư**.
- Dữ liệu DEMO là mô phỏng; đừng suy diễn về cổ phiếu thật từ số liệu DEMO.
- Khi API báo "Dữ liệu trễ N ngày" ở thanh trên, hãy đồng bộ lại (admin) trước khi dùng.
