# Tài liệu API StockVision AI

- Địa chỉ gốc: `http://localhost:8000` (Swagger tương tác tại `/docs`, OpenAPI tại `/openapi.json`).
- Mọi phản hồi (trừ nhóm `auth` và vài lệnh ghi trả `{ok:true}`) có dạng:
```json
{ "meta": { "source": "demo", "mode": "DEMO", "description": "...", "as_of": "2026-12-24", "loaded_at": "...", "is_demo": true },
  "data": ... }
```
- Xác thực: `Authorization: Bearer <token>` (JWT HS256, hạn 7 ngày). Giới hạn 600 yêu cầu/phút/IP (HTTP 429).
- Lỗi: `{"detail": "thông báo tiếng Việt"}` với mã 400/401/403/404/422/429.
- Mẫu phản hồi thật (rút gọn) cho ~52 endpoint: `docs/api-samples/`.

## Xác thực `/api/auth`
| Phương thức | Đường dẫn | Mô tả |
|---|---|---|
| POST | `/register` | `{email, password(≥8), full_name}` → `{token, user}` |
| POST | `/login` | form `username`, `password` (OAuth2) → `{token, user}` |
| GET | `/me` | thông tin người dùng |
| PATCH | `/me` | `{full_name?, mode? (beginner/pro), risk_per_trade?, password?}` |
| DELETE | `/me` | xóa tài khoản và dữ liệu cá nhân |

## Thị trường `/api/market`
| GET | `/indices` | 8 chỉ số: giá, thay đổi, GTGD, thanh khoản so TB20, sparkline 30 phiên, nến 3 phút trong phiên |
| GET | `/health` | Market Health hiện tại (điểm, nhãn, 6 thành phần, độ rộng) + lịch sử 60 phiên |
| GET | `/cycle` | giai đoạn 1–9, lý do, số liệu |
| GET | `/forecast` | dự báo VN-Index 1/2/3/5/10/20 phiên: `horizons[]` với `calibrated`, `accuracy_oos`, `baseline`, `probabilities` (chỉ khi calibrated), `scenarios[3]`, `reliability` |
| GET | `/reversal` | cảnh báo đảo chiều sớm |
| GET | `/breadth` | độ rộng hiện tại |
| GET | `/heatmap?period=intraday|1d|1w|1m|3m|6m|1y` | treemap ngành → mã (vốn hóa, GTGD, % thay đổi, khối ngoại, điểm AI, đóng góp chỉ số) |
| GET | `/briefing?session=` | bản tin AI theo phiên (trước giờ / đầu phiên / giữa phiên / cuối phiên / sau phiên) |
| GET | `/today` | "Hôm nay nên làm gì": 12 dòng tóm tắt + 5 danh sách Top 10 (cá nhân hóa nếu đăng nhập) |
| GET | `/status` | trạng thái dữ liệu, độ trễ |

## Ngành `/api/sectors`
| GET | `` | bảng ngành: điểm, nhãn dòng tiền, xu hướng, pha, ret5/20/60, khối ngoại, GTGD, số mã |
| GET | `/rrg` | RS-Ratio/RS-Momentum, góc phần tư, vệt lịch sử |
| GET | `/waves` | ngành chuẩn bị nổi sóng (7 tiêu chí) |
| GET | `/{tên}` | chi tiết ngành và danh sách mã |

## Cổ phiếu `/api/stocks`
| GET | `?sector=&sort=&desc=&limit=` | bảng đặc trưng mọi mã (giá, điểm AI, hạng, tín hiệu, radar, smart money, RS, P/E, P/B, ROE…) |
| GET | `/search?q=` | tìm mã/tên (ưu tiên khớp mã) |
| GET | `/{mã}/candles?tf=1m|5m|15m|30m|1h|4h|1D|1W|1M&limit=` | nến + chỉ báo + overlay + vùng hỗ trợ/kháng cự + mẫu nến |
| GET | `/{mã}/overview` | Rating 8 tiêu chí kèm giải thích, tín hiệu hiện tại, radar, smart money, bẫy, điểm mạnh/rủi ro |
| GET | `/{mã}/fundamentals` | BCTC quý/TTM, chỉ số riêng ngân hàng/chứng khoán |
| GET/POST | `/{mã}/valuation` | định giá đa phương pháp, 3 kịch bản, độ nhạy; POST gửi `{growth?, discount_rate?, terminal_growth?, ...}` |
| GET | `/{mã}/flow` | dòng tiền: khối ngoại, CMF/MFI/OBV, smart money |
| GET | `/{mã}/news` | tin liên quan |
| GET | `/{mã}/signals` | lịch sử tín hiệu |
| GET/POST/DELETE | `/watchlist/mine`, `/watchlist/{mã}` | danh sách theo dõi (đăng nhập) |

## Tín hiệu, bộ lọc, radar
| GET | `/api/signals?days=&signal_type=&strategy=&status=&limit=` | `{items[], summary{}, types[], strategies[]}` |
| GET | `/api/signals/open` | tín hiệu đang mở |
| GET | `/api/signals/{id}` | chi tiết + lịch sử sự kiện |
| GET | `/api/performance` | hiệu suất tín hiệu đã đóng |
| GET | `/api/screener/presets` | 30 bộ lọc sẵn + `fields` (nhãn trường) + `ops` |
| GET | `/api/screener/presets/{id}?sort=` | chạy bộ lọc sẵn |
| POST | `/api/screener/custom` | `{conditions: {op:and|or|not, children:[...]} | {field, op, value}, sort?, limit?}` |
| POST | `/api/screener/natural` | `{query: "câu tiếng Việt"}` → điều kiện đã hiểu + kết quả |
| GET | `/api/radar?min_score=&limit=&sector=` | `{items[], bands[], traps[]}` |

## Danh mục và rủi ro
| GET/POST | `/api/portfolios` | danh sách / tạo `{name, kind, cash, margin_debt}` |
| GET/DELETE | `/api/portfolios/{id}` | tổng hợp đầy đủ: vị thế, tiền, lãi lỗ, metrics, health, giao dịch, đường tài sản, stress, hướng dẫn tỷ trọng |
| POST/DELETE | `/api/portfolios/{id}/transactions[/{tid}]` | `{ticker, side: buy|sell|deposit|withdraw|dividend_cash|dividend_stock|split, quantity, price, trade_date, fee?, tax?, note?}` |
| POST | `/api/portfolios/{id}/import` | multipart `file` CSV/Excel cột `ticker, side, quantity, price, trade_date, fee, tax, note` → `{imported}` |
| POST | `/api/risk/position-size` | `{total_equity, risk_pct, entry, stop, cash_available?, max_position_pct?, slippage_pct?}` |
| POST | `/api/risk/stress` | `{holdings:[{ticker, market_value}], cash, shocks?}` |
| POST | `/api/risk/allocate` | `{amount}` → 3 phương án |

## Khác
| GET | `/api/news?sector=&sentiment=&category=&limit=` | tin đã phân tích |
| POST | `/api/copilot/ask` | `{question}` → `{kind, answer (markdown), facts[], data, as_of, is_demo, llm_used}` |
| GET | `/api/copilot/history`, `/api/copilot/status` | lịch sử; trạng thái LLM + câu hỏi mẫu + thuật ngữ |
| POST | `/api/backtest/run` | tham số xem `BacktestIn` trong `routers/misc.py` → `{summary, equity_curve, trades, bias_controls, walk_forward?, run_id}` |
| GET | `/api/backtest/runs`, `/api/backtest/strategies` | |
| GET/POST | `/api/paper`, `/api/paper/orders`, `/api/paper/reset` | giao dịch ảo: `{ticker, side, quantity, order_type: MP|LO, limit_price?}`; lệnh bị từ chối trả `status=rejected` + `reason` |
| GET/POST/DELETE | `/api/journal[/{id}]` | nhật ký + `analysis` + báo cáo tuần/tháng |
| GET | `/api/alerts` | `{events[], rules[], unread, kinds{}}` |
| POST/PATCH/DELETE | `/api/alerts/rules[/{id}]`, POST `/api/alerts/read`, `/api/alerts/run` | |
| GET/POST/DELETE | `/api/screens[/{id}]` | bộ lọc đã lưu |
| GET | `/api/system` | phiên bản, nguồn dữ liệu, độ tươi, LLM, trọng số, phí |
| PUT | `/api/admin/weights` | `{market_health?, rating?}` – tổng mỗi nhóm phải bằng 100 |
| POST | `/api/admin/recompute`, `/api/admin/sync?full=` | |
| GET | `/api/admin/overview`, PATCH `/api/admin/users/{id}?role=&is_active=` | |
| GET | `/api/health` | kiểm tra sống |

## WebSocket `/ws/quotes`
Gửi `{"tickers": ["FPT","HPG"]}` sau khi kết nối; máy chủ phát `{"ts", "mode", "quotes":[{ticker, time, price, volume, change_pct}]}` mỗi giây (DEMO phát lại nến 1 phút phiên gần nhất; với nguồn thật thay bằng luồng của nhà cung cấp), kết thúc bằng `{"done": true}`.
