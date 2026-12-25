# Bộ dữ liệu mẫu (DEMO) và nguồn gốc

## Đây là gì
Khi `DATA_PROVIDER=demo`, `providers/demo.py` **sinh** toàn bộ dữ liệu bằng thuật toán có hạt giống (`DEMO_SEED=99`, `DEMO_YEARS=3`). Dữ liệu này **không phải diễn biến thị trường thật** và luôn được gắn nhãn `mode=DEMO` trong API và giao diện. Mục đích: cho phép chạy, kiểm thử và trình diễn mọi tính năng mà không cần khóa API hay vi phạm điều khoản nguồn dữ liệu.

## Thành phần
| Thành phần | Số lượng | Cách tạo |
|---|---|---|
| Mã cổ phiếu | 62 mã thật của HOSE/HNX (FPT, HPG, VCB, SSI, MWG, VHM…) thuộc 24 ngành, lấy tên công ty, ngành, số cổ phiếu lưu hành, giá tham chiếu và beta gần đúng từ hiểu biết công khai (`providers/universe.py`). **Giá trong DEMO là mô phỏng, không phải giá lịch sử thật của các mã này.** |
| Chỉ số | 8 (VN-Index, VN30, HNX-Index, UPCoM, VN100, VNMidcap, VNSmallcap, VN30F1M) | tổng hợp theo vốn hóa từ các mã thành phần, chuẩn hóa về mức tham chiếu |
| Nến ngày | ~56.000 dòng (3 năm × 70 mã) | mô hình nhân tố: nhân tố thị trường theo chuỗi Markov 3 chế độ (tăng/đi ngang/giảm) + chu kỳ ngành + nhiễu riêng; khối lượng tương quan với biến động; khối ngoại ròng ngẫu nhiên có xu hướng theo chế độ; giá làm tròn bước giá |
| Nến phút | phiên gần nhất, mỗi mã | cầu Brown nối mở cửa → đóng cửa, khối lượng hình chữ U |
| Báo cáo tài chính | 12 quý/mã (744 bản ghi) | tăng trưởng theo ngành + nhiễu; ngân hàng có NIM/CIR/NPL/LDR/CASA, chứng khoán có margin/tự doanh |
| Tin tức | 135 tin | sinh từ mẫu câu theo chủ đề (KQKD, cổ tức, cổ đông lớn, chính sách, vĩ mô) gắn với mã/ngành, có từ "demo" trong nội dung |

## Nguồn gốc và thời điểm
Mỗi bản ghi mang `source="demo"` và `collected_at` khi đồng bộ; `Setting("data_source")` lưu mô tả nguồn; mọi phản hồi API kèm `meta.as_of` (phiên cuối) và `meta.loaded_at`.

## Lý do chọn seed 99
Khảo sát nhiều hạt giống cho thấy seed 99 tạo ra một chu kỳ có cả pha giảm, tích lũy và tăng trong 3 năm, phiên cuối ở pha "xác nhận xu hướng tăng" (VN-Index gần đỉnh 52 tuần) – thuận tiện để trình diễn đủ loại tín hiệu. Đổi `DEMO_SEED` và xóa `stockvision.db` để có một "thị trường" khác.

## Tái tạo
```powershell
Remove-Item backend\stockvision.db
# sửa DEMO_SEED / DEMO_YEARS trong backend\.env nếu muốn
uvicorn app.main:app   # dữ liệu được sinh lại và lưu
```
Xuất mẫu phản hồi API: xem `docs/api-samples/` (được tạo bằng cách gọi API thật trên dữ liệu DEMO, mảng rút gọn 3 phần tử).
