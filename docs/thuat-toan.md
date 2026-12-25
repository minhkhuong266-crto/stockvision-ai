# Tài liệu thuật toán StockVision AI (phiên bản `sv-rules-0.1`)

Mọi tính toán nằm trong `backend/app/analysis/` và chạy bằng pandas/numpy; mô hình ngôn ngữ (nếu cấu hình) **không** tham gia tính số liệu. Tài liệu này mô tả công thức thực tế trong mã nguồn, không phải mô tả lý tưởng.

## 0. Luồng dữ liệu
```
Provider (Demo | vnstock) → data_sync (upsert, khử trùng lặp, gắn nguồn/thời điểm)
→ MarketStore (DataFrame đã enrich chỉ báo) → engine.recompute_all:
   features → bảng ngành + RRG → Rating → Radar/Smart Money/bẫy → quét tín hiệu
   → Market Health, chu kỳ, cảnh báo đảo chiều, dự báo, sóng ngành
```
Kết quả lưu trong bộ nhớ (`store.state.analysis`) và tín hiệu/xếp hạng ghi vào CSDL. `recompute_all` chạy khi khởi động, khi admin bấm "Tính toán lại" và sau mỗi lần đồng bộ dữ liệu.

## 1. Chỉ báo kỹ thuật (`indicators.py`)
SMA/EMA/WMA 10-20-50-100-200, RSI 14 (Wilder, xử lý trường hợp không có phiên giảm → 100), MACD 12-26-9, Bollinger 20±2σ và `bb_width`, ATR 14 và `atr_pct`, ADX/±DI 14, Stochastic 14-3, OBV, MFI 14, CMF 20, VWAP 20, Supertrend 10×3, Ichimoku 9-26-52, Fibonacci 120 phiên, volume profile 24 mức, hỗ trợ/kháng cự bằng gom cụm đỉnh/đáy cục bộ (cửa sổ 5, dung sai 1,5 %), 6 mẫu nến đảo chiều. Hàm `enrich()` thêm toàn bộ cột đặc trưng (lợi suất 1/5/20/60/120 phiên, đỉnh/đáy 52 tuần, biên độ 20 phiên, drawdown, độ dốc MA…).

## 2. Market Health Score (`market.py::compute_health`)
Sáu thành phần, mỗi thành phần 0–100, tổng hợp theo trọng số (mặc định 25/20/20/15/10/10, admin chỉnh được, tổng phải bằng 100):

| Thành phần | Trọng số | Công thức |
|---|---|---|
| Xu hướng chỉ số | 25 | 50 ±15 (giá so MA20) ±15 (MA50) ±10 (MA200) ± độ dốc MA20 (kẹp ±10) |
| Độ rộng | 20 | 0,5·%trên MA20 + 0,5·%trên MA50 + (tăng−giảm)/tổng·25 |
| Dòng tiền | 20 | 50 + CMF·150 + (MFI−50)·0,6 + 8·dấu(khối ngoại ròng 5 phiên) |
| Thanh khoản | 15 | 50 + (GTGD/TB20 − 1)·120 |
| Sức mạnh ngành | 10 | trung bình điểm 5 ngành mạnh nhất |
| Biến động & rủi ro | 10 | 100 − min(50, max(0, ATR%−0,7)·20) − min(45, drawdown·1,2) |

Dải màu: 0–20 Rủi ro rất cao · 21–40 Tiêu cực · 41–55 Trung tính · 56–70 Tích cực · 71–85 Tăng trưởng mạnh · 86–100 Tăng rất mạnh (kiểm tra quá nhiệt). Lịch sử 60 phiên được tính lại từng phiên để vẽ biểu đồ.

## 3. Chu kỳ thị trường 9 giai đoạn (`market.py::detect_cycle`)
Luật dựa trên vị trí giá so MA20/50/200, độ dốc MA50, lợi suất 20/60 phiên, RSI, biên độ 20 phiên, xu hướng khối lượng (TB10/TB60) và **số phiên phân phối** trong 25 phiên (giảm > 0,2 % với khối lượng cao hơn phiên trước). Ví dụ: giá > MA20 > MA50, MA50 dốc lên → *5 Xác nhận xu hướng tăng*; thêm RSI > 70 → *6 Tăng tốc*; ≥ 4 phiên phân phối → *7 Có dấu hiệu phân phối*. Mỗi kết luận kèm `reasons`.

## 4. Cảnh báo đảo chiều sớm (`market.py::reversal_warnings`)
Sáu họ cảnh báo: phân phối (≥ 4 phiên/25), phân kỳ RSI âm, độ rộng suy yếu khi chỉ số lập đỉnh, khối ngoại bán ròng kéo dài, thanh khoản cạn khi tăng, quá nhiệt (RSI > 75 và cách MA20 > 2·ATR). Mức độ `low|medium|high`.

## 5. Dự báo xác suất (`forecast.py`)
- Mục tiêu: lớp **tăng / đi ngang / giảm** cho 1, 2, 3, 5, 10, 20 phiên. Ngưỡng lớp = phân vị 1/3 của |lợi suất h phiên| trên 70 % dữ liệu đầu → ba lớp cân bằng, tránh mô hình "luôn đoán đi ngang".
- Đặc trưng: lợi suất 1/5/20, RSI, vị trí so MA20/50, độ dốc MA, ATR%, CMF, khoảng cách đỉnh/đáy 20, biến động.
- Mô hình: Logistic Regression đa lớp + chuẩn hóa, **walk-forward** (huấn luyện cửa sổ mở rộng từ 250 phiên, dự báo khối 60 phiên tiếp theo, lặp đến hết).
- Hiệu chuẩn: đo độ chính xác ngoài mẫu và bảng độ tin cậy theo nhóm xác suất. **Chỉ hiển thị xác suất** khi độ chính xác ngoài mẫu ≥ cơ sở (tỉ lệ lớp lớn nhất) + 2 điểm % và ≥ 120 mẫu ngoài mẫu; ngược lại trả `calibrated=false` kèm lý do.
- Ba kịch bản cho mỗi khung: điều kiện, hỗ trợ/kháng cự (đáy/đỉnh 20 phiên), tín hiệu xác nhận và điều kiện vô hiệu.

## 6. Sóng ngành và RRG (`sectors.py`)
- **Sector Strength Score** = pha trộn hạng phần trăm của: lợi suất 5/20/60 phiên, sức mạnh tương đối 20 phiên so VN-Index, thay đổi GTGD, khối ngoại ròng, % mã trên MA20, độ rộng ngành. Nhãn dòng tiền (Vào mạnh/Vào/Trung tính/Ra) dựa trên RS20 và khối lượng; pha ngành theo vị trí so MA.
- **RRG**: RS = 100·giá ngành/VN-Index; RS-Ratio = 100 + (RS/TB50(RS) − 1)·100, làm mượt 10 phiên; RS-Momentum = 100 + %thay đổi 10 phiên của RS-Ratio. Góc phần tư: Leading (>100,>100), Weakening (>100,<100), Lagging (<100,<100), Improving (<100,>100). Lưu vệt 6 điểm (mỗi 5 phiên) để hoạt hình.
- **Ngành chuẩn bị nổi sóng** – 7 tiêu chí: RS cải thiện, GTGD tăng so TB20, % mã trên MA20 tăng, khối ngoại mua ròng, góc RRG Improving/Leading, biên độ ngành co hẹp trước đó, số mã vượt đỉnh 20 phiên tăng. Ứng viên khi đạt ≥ 4/7.

## 7. StockVision Rating (`rating.py`)
Tổng 100 điểm, 8 tiêu chí (trọng số mặc định 15/15/10/15/15/10/10/10, admin chỉnh được):
1. **Chất lượng** – ROE (5→25 %), biên ròng (2→20 %), dòng tiền KD dương, nợ/vốn chủ.
2. **Tăng trưởng** – LNST TTM (−10→40 %), doanh thu (−10→30 %).
3. **Định giá** – P/E và P/B so trung vị ngành, PEG.
4. **Kỹ thuật** – trên MA20/50/200, MACD, RSI vùng 45–70, ADX.
5. **Dòng tiền** – CMF, MFI, độ dốc OBV, khối ngoại 20 phiên.
6. **Sức mạnh tương đối** – RS 20/60 so VN-Index.
7. **Sức mạnh ngành** – điểm ngành.
8. **An toàn** – thanh khoản, biến động (ATR%), drawdown, nợ.
Mỗi tiêu chí kèm câu "vì sao" (`explanations`). Hạng: A+ ≥ 90, A ≥ 80, B+ ≥ 70, B ≥ 60, C ≥ 50, D ≥ 40, E < 40. Lịch sử điểm lưu bảng `rating_history`.
Riêng ngân hàng/chứng khoán, bộ chỉ tiêu cơ bản mô phỏng có NIM, CIR, NPL, LDR, CASA / dư nợ margin, tự doanh… và được hiển thị ở tab Cơ bản.

## 8. Radar AI – điểm sẵn sàng bùng nổ (`radar.py::radar_score`)
9 thành phần (điểm tối đa): thời gian tích lũy (12), độ chặt nền (12), co hẹp biến động ATR hiện tại/ATR 20–40 phiên trước (10), cải thiện dòng tiền CMF + OBV (14), cạn kiệt thanh khoản khi điều chỉnh – KL phiên giảm/KL phiên tăng (10), sức mạnh tương đối 20/60 (12), sức mạnh ngành (10), khoảng cách tới kháng cự (8), chất lượng doanh nghiệp (10). Dải: 0–39 chưa đủ điều kiện · 40–59 đang hình thành · 60–79 gần đạt điều kiện · 80–89 sẵn sàng · 90–100 rất sẵn sàng (nhãn trả về trong `bands`).

**Smart Money Score** (`smart_money`): vị trí đóng cửa trong biên nến 20 phiên, độ dốc OBV, MFI, CMF, giá so VWAP20, khối ngoại/GTGD 10 phiên, tỉ lệ nến tăng → trạng thái: Dòng tiền tăng tốc / Có dấu hiệu tích lũy / Hấp thụ lực bán / Phân phối / Suy yếu / Trung tính.

**Bẫy** (`detect_traps`): bull trap (vượt đỉnh 20 rồi đóng cửa dưới trong 1–3 phiên), phá vỡ giả thanh khoản thấp (KL < 1,2× TB20), bear trap, giá tăng – dòng tiền giảm (ret5 > 0 & CMF < 0 & OBV giảm), kéo cuối phiên (từ nến phút: > 1,2 % trong 30 phút cuối), biến động bất thường (> 3·ATR), quá nhiệt (RSI > 80, cách MA20 > 3·ATR).

## 9. Chiến lược và tín hiệu (`strategies.py`, `signals.py`)
14 chiến lược, mỗi chiến lược trả về vùng mua, dừng lỗ, 2 mục tiêu, thời gian nắm giữ, lý do và độ mạnh: Breakout, Pullback, Retest, Trend Following, Momentum, Mean Reversion, CANSLIM, SEPA, VCP, Wyckoff, Đầu tư tăng trưởng, giá trị, cổ tức, Sóng ngành.
Quét tín hiệu mỗi phiên (`scan_bar`):
- Chiến lược mạnh nhất kích hoạt → `mua_xac_nhan` (hoặc `mua_tham_do` với nhóm thăm dò: pullback, mean reversion, wyckoff, value, dividend, growth). Nếu VN-Index dưới MA50 → hạ cấp `theo_doi` kèm cảnh báo.
- `chuan_bi_mua`: giá trong 3 % dưới đỉnh 20 phiên, KL > 1,1× TB, trên MA50, nền chặt.
- `canh_bao_rui_ro`: chỉ khi mã có tín hiệu mua gần đây hoặc thủng MA20, tối đa 1 lần/5 phiên.
- `dung_ngoai`: thị trường xấu và mã dưới MA50.
- Theo dõi tín hiệu mở (`track_open_signals`): chạm mục tiêu 1 → `chot_loi_mot_phan` và dời dừng lỗ về hòa vốn; mục tiêu 2 → `chot_loi`; thủng dừng lỗ → `cat_lo`; quá thời hạn → hết hiệu lực; giữ trên MA20 → `nam_giu`; vượt đỉnh với KL tăng và lãi > 3 % → `mua_gia_tang`.
- Mỗi tín hiệu: `id = SV-YYYYMMDD-MÃ-loại-chiến_lược`, thời điểm, `algo_version`, R:R, điều kiện vô hiệu, lịch sử sự kiện. Khử trùng lặp 25 phiên/mã/loại.
- **Hiệu suất AI** tính từ tín hiệu đã đóng: tỉ lệ thắng, lợi nhuận trung bình, profit factor, theo chiến lược/tháng/trạng thái. Dữ liệu DEMO là ngẫu nhiên có cấu trúc nên kết quả thường thấp – hệ thống báo cáo trung thực, không làm đẹp.

## 10. Định giá (`valuation.py`)
P/E và P/B mục tiêu theo trung vị ngành, PEG, DCF-FCFF (WACC từ beta, lãi suất phi rủi ro 4 %, phần bù 7 %), DCF-FCFE, EV/EBITDA; ngân hàng dùng mô hình thu nhập thặng dư thay cho DCF; DDM khi có cổ tức ổn định; so sánh ngang hàng. Ba kịch bản (thận trọng/cơ sở/lạc quan) thay đổi tăng trưởng và chiết khấu; bảng độ nhạy WACC × g. Người dùng gửi giả định riêng qua `POST /api/stocks/{mã}/valuation`.

## 11. Quản trị vốn (`risk.py`)
- **Khối lượng** = (Tổng tài sản × % rủi ro) / (Giá mua − Dừng lỗ + phí mua + phí/thuế bán + trượt giá), làm tròn lô 100, giới hạn tỷ trọng tối đa 25 % và tiền mặt khả dụng; kế hoạch giải ngân 40 % thăm dò / 40 % xác nhận / 20 % gia tăng kèm điều kiện.
- **Dừng lỗ**: cố định %, 2·ATR, trailing theo đỉnh − 2·ATR, dưới MA20/hỗ trợ.
- **Tỷ trọng theo sức khỏe thị trường**: < 40 → tối đa 20 %, 40–55 → 40 %, 56–70 → 65 %, > 70 → 85–100 %.
- **Stress test** −3/−5/−10/−20 % theo beta 120 phiên từng mã (có cảnh báo tương quan tăng khi hoảng loạn).
- **Phân bổ 3 mức rủi ro** từ danh sách mã xếp hạng cao, giới hạn 1 mã/ngành và tỷ trọng theo sức khỏe thị trường.

## 12. Danh mục (`portfolio.py`)
Giá vốn bình quân gia quyền gồm phí; bán tính thuế 0,1 %; cổ tức tiền vào tiền mặt; cổ tức cổ phiếu/chia tách tăng số lượng (giá vốn bình quân giảm); đường tài sản 250 phiên so VN-Index; CAGR, MaxDD, Sharpe, Sortino, profit factor, tỉ lệ thắng; **Portfolio Health Score** 7 thành phần (tập trung mã, tập trung ngành, tiền mặt, tương quan trung bình, margin, mã dưới MA20, phù hợp sức khỏe thị trường) kèm danh sách rủi ro cụ thể.

## 13. Backtest (`backtest.py`)
Mô phỏng theo ngày, **khớp giá mở cửa phiên kế tiếp** (tránh look-ahead), phí 0,15 %, thuế bán 0,1 %, trượt giá 0,3 %, giới hạn khối lượng ≤ 5 % KL phiên, T+2 trước khi bán, lọc thị trường (VN-Index trên MA50 hoặc trên MA20 dốc lên), dừng lỗ/mục tiêu/thời hạn theo chiến lược hoặc ATR, tối đa N vị thế. `bias_controls` liệt kê các kiểm soát thiên lệch đã áp dụng. Walk-forward chia dữ liệu thành các khối liên tiếp và báo cáo từng khối. Dữ liệu DEMO không bị thiên lệch sống sót vì vũ trụ cố định, nhưng khi dùng dữ liệu thật cần nguồn có mã đã hủy niêm yết.

## 14. Nhật ký và hành vi (`journal_ai.py`)
Phát hiện: mua đuổi (> 6 %/3 phiên trước khi mua), bán hoảng loạn, không tuân thủ dừng lỗ, giao dịch quá nhiều, tỷ trọng quá lớn, lặp lỗi cùng mã, lệch kế hoạch; điểm kỷ luật 0–100; báo cáo tuần/tháng.

## 15. Tin tức (`news_ai.py`)
Khử trùng lặp bằng băm tiêu đề chuẩn hóa; cảm xúc theo từ điển tiếng Việt; mức ảnh hưởng 1–5; ánh xạ chính sách → ngành hưởng lợi/bất lợi với mức chắc chắn; ghi rõ "nhận định tự động".

## 16. Cảnh báo (`services/alerts.py`)
12 loại; chống trùng lặp theo khóa (luật, mã, nội dung) trong 24 giờ; giới hạn tần suất 10 cảnh báo/luật/giờ; giờ yên lặng; ưu tiên; kênh trong ứng dụng và Telegram (Bot API). Email/Zalo/push chưa triển khai (xem PROGRESS.md).

## 17. Giới hạn và hướng nâng cấp
- Dự báo dùng Logistic Regression để đảm bảo minh bạch và chạy nhanh trên máy cá nhân; XGBoost/LightGBM/PyTorch có thể cắm vào `forecast.py` cùng quy trình walk-forward.
- Dữ liệu tự doanh, lệnh lớn, bước giá/khớp lệnh chi tiết không có trong DEMO và phụ thuộc nhà cung cấp dữ liệu thật.
- Ngưỡng trong luật tín hiệu được đặt theo kinh nghiệm; nên hiệu chỉnh bằng backtest trên dữ liệu thật trước khi tin dùng.
