# Quy ước mã nguồn frontend (Next.js 16 / React 19 / Tailwind 4)

Thư mục: `frontend/src`. Mọi trang là **client component** (`"use client"` dòng đầu), lấy dữ liệu bằng TanStack Query.
Không dùng server component async, không dùng `params` dạng Promise: trong route động dùng `useParams()` từ `next/navigation`; query string dùng `useSearchParams()` (bọc trong `<Suspense>` nếu Next yêu cầu).

## Gọi API (`@/lib/api`)
- `getData<T>(path)` → trả `data` của phong bì `{meta, data}`. `apiGet<Envelope<T>>(path)` khi cần `meta` (DEMO badge).
- `postData<T>(path, body)`, `apiPost`, `apiPut`, `apiPatch`, `apiDelete`, `apiUpload(path, file)`.
- Token tự gắn từ store `useAuth` (zustand, persist). Endpoint cần đăng nhập: bật query với `enabled: !!token` và hiển thị lời nhắc đăng nhập (link `/login`) khi chưa có token.
- Lỗi: `ApiError` có `.status`, `.message` (tiếng Việt từ backend).
- Backend chạy ở `http://localhost:8000`; mẫu phản hồi đầy đủ (rút gọn mảng) ở `docs/api-samples/*.json` (xem `INDEX.md`). Mã nguồn router ở `backend/app/routers/*.py` là nguồn sự thật về tên trường.

## Thành phần dùng chung (`@/components/ui`)
`Card({title, subtitle, right, children})`, `PageHeader({title, desc, right})`, `Badge({children, color})`, `DemoBadge({isDemo, asOf})`, `StatTile({label, value, sub, color})`, `ScoreBar({value, color})`, `ScorePill({score})`, `Tabs({tabs:[{key,label}], value, onChange})`, `Skeleton`, `Loading`, `Empty({text})`, `ErrorBox({error})`, `Explain({term})` (nút ? giải thích thuật ngữ ở chế độ Người mới), `Modal({open, onClose, title, children, wide})`, `TickerLink({ticker})` → `/stock/[ticker]`, `DataTable({rows, columns:[{key,label,render,sortValue,align}], rowKey, defaultSort, pageSize})` (sắp xếp + phân trang sẵn).

## Biểu đồ (`@/components/charts`)
- `EChart({option, height, onClick})` – wrapper Apache ECharts tự resize/theme; `axisStyle(theme)`.
- `CandleChart({candles, overlays, priceLines, height, intraday, markers})` – Lightweight Charts v5 (nến + khối lượng + MA/BB + đường ngang).
- `Heatmap({sectors, sizeBy})` – treemap ngành/mã.
- `Gauge({value, label})`, `Sparkline({data})`.
- `TickerSearch({onPick})` trong `@/components/layout/AppShell` (ô tìm mã, có thể dùng lại trong trang).

## Định dạng (`@/lib/format`)
`fmt(n, digits)`, `fmtPrice`, `fmtMoney` (tỷ/nghìn tỷ), `fmtVol`, `fmtPct(n, digits, sign)`, `fmtDate`, `fmtDateTime`, `changeClass(change)` → `t-up|t-down|t-ref`, `changeColor`, `scoreColor(score)`, `GRADE_COLORS`, `SIGNAL_LABELS`, `SIGNAL_COLORS`, `STATUS_LABELS`, `QUADRANT_LABELS/COLORS`, `SENTIMENT_LABELS`, `CATEGORY_LABELS`.

## Lớp CSS sẵn (globals.css)
`card`, `btn-primary`, `btn-ghost`, `input`, `pill`, `table-base`, `num` (số tabular), `t-up/t-down/t-ref/t-ceil/t-floor`, `skeleton`, `prose-sv`.
Màu Tailwind: `bg-bg bg-card bg-card-2 bg-nav border-border text-text text-muted text-brand text-blue text-up text-down text-ref text-ceil text-floor` (và `bg-brand/20` v.v.).

## Store
- `useAuth()` → `{token, user, setAuth, logout}`; `user.role === "admin"` để hiện mục quản trị.
- `useUI()` → `{theme, mode: "beginner"|"pro", toggleTheme, setMode}`.

## Nguyên tắc UI (theo đặc tả)
- Giao diện tiếng Việt, tối mặc định, mọi số liệu có đơn vị; mọi điểm số có giải thích "vì sao" khi backend cung cấp (`reasons`, `explanations`, `components`).
- Luôn hiển thị nhãn DEMO/REAL và thời điểm dữ liệu (`meta.as_of`) ở đầu trang qua `DemoBadge`.
- Không có nút chết: mọi nút phải gọi API hoặc điều hướng; nếu tính năng chưa có backend, ghi rõ "Chưa khả dụng – cần cấu hình X".
- Không bịa số liệu phía client; chỉ hiển thị những gì API trả về.
- Trạng thái: loading (`Loading`), lỗi (`ErrorBox`), rỗng (`Empty`).
- Responsive: lưới `grid-cols-1 md:grid-cols-2 xl:grid-cols-3`, bảng bọc `overflow-x-auto`.

## Lưu ý CSS và đường dẫn (bổ sung khi làm bản cài trên điện thoại)
- Các lớp `.btn`, `.btn-primary`, `.btn-ghost`, `.pill`, `.input`, `.card` trong `globals.css` nằm **ngoài** `@layer` nên thắng mọi utility của Tailwind. Muốn ẩn/đổi kích thước phần tử mang các lớp này phải dùng biến thể quan trọng: `max-sm:!hidden`, `!px-2`, `!py-1` (viết `hidden sm:inline-flex` sẽ không có tác dụng).
- Liên kết tới trang cổ phiếu luôn qua `stockHref(ticker)` (`/stock?t=FPT`) – bản tĩnh không có route động.
- Tệp tĩnh tự viết đường dẫn (ảnh, biểu tượng) phải bọc `withBase(...)` để chạy đúng dưới tiền tố GitHub Pages; `<Link>` và `router.push` thì Next tự thêm.
- Địa chỉ API lấy bằng `getApiUrl()` / `useApiUrl()` (`lib/config.ts`), không đọc thẳng `NEXT_PUBLIC_API_URL`.
