"use client";

import clsx from "clsx";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { HelpCircle, X } from "lucide-react";
import { useUI } from "@/store/ui";
import { fmt, scoreColor } from "@/lib/format";
import { stockHref } from "@/lib/routes";

/* ---------------------------------------------------------------- Card */
export function Card({ title, subtitle, right, children, className, padded = true }: { title?: ReactNode; subtitle?: ReactNode; right?: ReactNode; children: ReactNode; className?: string; padded?: boolean }) {
  return (
    <section className={clsx("card", className)}>
      {(title || right) && (
        <header className="flex flex-wrap items-start justify-between gap-3 px-4 pt-3 pb-2">
          <div className="min-w-[12rem] flex-1">
            {title && <h3 className="text-sm font-semibold">{title}</h3>}
            {subtitle && <p className="text-xs text-muted mt-0.5">{subtitle}</p>}
          </div>
          {right && <div className="min-w-0 max-w-full">{right}</div>}
        </header>
      )}
      <div className={clsx(padded && "px-4 pb-4", !title && padded && "pt-4")}>{children}</div>
    </section>
  );
}

/* ---------------------------------------------------------------- PageHeader */
export function PageHeader({ title, desc, right }: { title: string; desc?: string; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
      <div>
        <h1 className="text-xl md:text-2xl font-bold">{title}</h1>
        {desc && <p className="text-sm text-muted mt-1">{desc}</p>}
      </div>
      {right}
    </div>
  );
}

/* ---------------------------------------------------------------- Badge */
export function Badge({ children, color, className }: { children: ReactNode; color?: string; className?: string }) {
  return (
    <span className={clsx("pill", className)} style={color ? { background: `color-mix(in oklab, ${color} 18%, transparent)`, color } : undefined}>
      {children}
    </span>
  );
}

export function DemoBadge({ isDemo, asOf, compact }: { isDemo?: boolean; asOf?: string | null; compact?: boolean }) {
  if (isDemo === undefined) return null;
  return (
    <span className="pill border whitespace-nowrap" style={{ borderColor: isDemo ? "var(--ref)" : "var(--up)", color: isDemo ? "var(--ref)" : "var(--up)" }} title={isDemo ? "Dữ liệu mô phỏng, không phải dữ liệu thị trường thật" : "Dữ liệu thật"}>
      {isDemo ? "DEMO" : "REAL"}
      {asOf && <span className={clsx("text-muted font-normal", compact && "max-sm:hidden")}>· {asOf}</span>}
    </span>
  );
}

/* ---------------------------------------------------------------- StatTile */
export function StatTile({ label, value, sub, valueClass, color, children }: { label: ReactNode; value: ReactNode; sub?: ReactNode; valueClass?: string; color?: string; children?: ReactNode }) {
  return (
    <div className="card px-4 py-3">
      <div className="text-xs text-muted">{label}</div>
      <div className={clsx("text-lg md:text-xl font-semibold num mt-0.5", valueClass)} style={color ? { color } : undefined}>
        {value}
      </div>
      {sub && <div className="text-xs text-muted mt-0.5">{sub}</div>}
      {children}
    </div>
  );
}

/* ---------------------------------------------------------------- ScoreBar */
export function ScoreBar({ value, max = 100, color, height = 6 }: { value: number; max?: number; color?: string; height?: number }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div className="w-full rounded-full bg-card-2" style={{ height }}>
      <div className="rounded-full" style={{ width: `${pct}%`, height, background: color ?? scoreColor(value) }} />
    </div>
  );
}

export function ScorePill({ score, digits = 0 }: { score: number | null | undefined; digits?: number }) {
  return (
    <span className="pill num font-semibold" style={{ background: `color-mix(in oklab, ${scoreColor(score)} 20%, transparent)`, color: scoreColor(score) }}>
      {fmt(score, digits)}
    </span>
  );
}

/* ---------------------------------------------------------------- Tabs */
export function Tabs<T extends string>({ tabs, value, onChange, className }: { tabs: { key: T; label: ReactNode }[]; value: T; onChange: (k: T) => void; className?: string }) {
  return (
    <div className={clsx("flex gap-1 overflow-x-auto border-b border-border", className)}>
      {tabs.map((t) => (
        <button key={t.key} onClick={() => onChange(t.key)} className={clsx("px-3 py-2 text-sm whitespace-nowrap border-b-2 -mb-px transition-colors", value === t.key ? "border-brand text-text font-semibold" : "border-transparent text-muted hover:text-text")}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

/* ---------------------------------------------------------------- Skeleton / Empty / Error */
export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx("skeleton", className ?? "h-5 w-full")} />;
}

export function Loading({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className={clsx("h-5", i % 3 === 0 ? "w-2/3" : "w-full")} />
      ))}
    </div>
  );
}

export function Empty({ text = "Chưa có dữ liệu" }: { text?: string }) {
  return <div className="text-sm text-muted py-6 text-center">{text}</div>;
}

export function ErrorBox({ error }: { error: unknown }) {
  const msg = error instanceof Error ? error.message : String(error);
  return <div className="rounded-lg border border-down/40 bg-down/10 text-down text-sm px-3 py-2">Lỗi: {msg}</div>;
}

/* ---------------------------------------------------------------- Explain (chế độ người mới) */
const TERMS: Record<string, string> = {
  "Market Health Score": "Điểm sức khỏe thị trường 0–100 tổng hợp từ xu hướng chỉ số, độ rộng, dòng tiền, thanh khoản, sức mạnh ngành và biến động.",
  RSI: "Chỉ báo động lượng 0–100; trên 70 là quá mua, dưới 30 là quá bán.",
  MACD: "Hiệu hai đường trung bình động hàm mũ; histogram dương mở rộng cho thấy động lượng tăng.",
  MA20: "Giá trung bình 20 phiên gần nhất, dùng làm xu hướng ngắn hạn.",
  MA50: "Giá trung bình 50 phiên, đại diện xu hướng trung hạn.",
  "Vượt nền": "Giá đóng cửa vượt đỉnh vùng tích lũy với khối lượng tăng mạnh.",
  "Tích lũy": "Giá dao động trong biên hẹp, khối lượng thấp, trước khi có xu hướng mới.",
  "Phân phối": "Lực bán lớn trao tay cổ phiếu ở vùng giá cao; khối lượng cao nhưng giá không tăng.",
  "P/E": "Giá chia lợi nhuận mỗi cổ phiếu; thấp hơn ngành là rẻ tương đối.",
  "P/B": "Giá chia giá trị sổ sách mỗi cổ phiếu.",
  ROE: "Lợi nhuận sau thuế trên vốn chủ sở hữu.",
  ATR: "Biên độ dao động trung bình, dùng để đặt dừng lỗ.",
  CMF: "Dòng tiền Chaikin: dương là tiền vào, âm là tiền ra.",
  RRG: "Bản đồ luân chuyển dòng tiền ngành: 4 vùng Dẫn dắt / Suy yếu / Tụt hậu / Cải thiện.",
  "Smart Money": "Điểm suy luận dấu hiệu dòng tiền lớn từ giá, khối lượng và khối ngoại.",
  Radar: "Điểm mức độ sẵn sàng bùng nổ 0–100 dựa trên nền giá, co hẹp biến động, dòng tiền và sức mạnh ngành.",
  "Điểm AI": "StockVision Rating 0–100 từ 8 tiêu chí: chất lượng, tăng trưởng, định giá, kỹ thuật, dòng tiền, sức mạnh tương đối, ngành, an toàn.",
  Drawdown: "Mức sụt giảm từ đỉnh tài sản gần nhất.",
  Sharpe: "Lợi nhuận vượt lãi suất phi rủi ro chia độ lệch chuẩn.",
  "Tỷ lệ lợi nhuận/rủi ro": "Khoảng cách tới mục tiêu chia khoảng cách tới dừng lỗ; trên 2 là tốt.",
  "T+2": "Cổ phiếu mua ngày T bán được từ phiên chiều T+2.",
  "Mua thăm dò": "Mua tỷ trọng nhỏ khi tín hiệu mới xuất hiện, chờ xác nhận.",
  "Mua xác nhận": "Xu hướng đã được xác nhận bằng giá và khối lượng.",
  Beta: "Độ nhạy của cổ phiếu so với VN-Index; beta 1,5 nghĩa là biến động gấp rưỡi chỉ số.",
};

export function Explain({ term, children }: { term: string; children?: ReactNode }) {
  const mode = useUI((s) => s.mode);
  const [open, setOpen] = useState(false);
  const text = TERMS[term];
  return (
    <span className="inline-flex items-center gap-1">
      {children ?? term}
      {mode === "beginner" && text && (
        <span className="relative">
          <button type="button" className="text-muted hover:text-brand" onClick={() => setOpen((o) => !o)} aria-label={`Giải thích ${term}`}>
            <HelpCircle size={13} />
          </button>
          {open && (
            <span className="absolute z-30 left-0 top-5 w-64 rounded-lg border border-border bg-card p-2 text-xs text-text shadow-xl">
              <span className="flex justify-between gap-2">
                <b>{term}</b>
                <button onClick={() => setOpen(false)}>
                  <X size={12} />
                </button>
              </span>
              <span className="block mt-1 text-muted">{text}</span>
            </span>
          )}
        </span>
      )}
    </span>
  );
}

/* ---------------------------------------------------------------- Modal */
export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; wide?: boolean }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div className={clsx("card w-full max-h-[90vh] overflow-auto", wide ? "max-w-3xl" : "max-w-lg")} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <h3 className="font-semibold">{title}</h3>
          <button onClick={onClose} className="text-muted hover:text-text">
            <X size={18} />
          </button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- TickerLink */
export function TickerLink({ ticker, className }: { ticker: string; className?: string }) {
  return (
    <Link href={stockHref(ticker)} className={clsx("font-semibold text-brand hover:underline", className)}>
      {ticker}
    </Link>
  );
}

/* ---------------------------------------------------------------- DataTable */
export type Column<T> = { key: string; label: ReactNode; render?: (row: T) => ReactNode; sortValue?: (row: T) => number | string | null | undefined; align?: "left" | "right"; className?: string };

export function DataTable<T extends Record<string, unknown>>({ rows, columns, rowKey, defaultSort, defaultDesc = true, pageSize = 50, compact, onRowClick }: { rows: T[]; columns: Column<T>[]; rowKey: (r: T) => string; defaultSort?: string; defaultDesc?: boolean; pageSize?: number; compact?: boolean; onRowClick?: (r: T) => void }) {
  const [sort, setSort] = useState<string | undefined>(defaultSort);
  const [desc, setDesc] = useState(defaultDesc);
  const [page, setPage] = useState(0);
  const col = columns.find((c) => c.key === sort);
  const sorted = [...rows];
  if (col) {
    const sv = col.sortValue ?? ((r: T) => r[col.key] as number | string | null | undefined);
    sorted.sort((a, b) => {
      const va = sv(a), vb = sv(b);
      if (va === vb) return 0;
      if (va === null || va === undefined) return 1;
      if (vb === null || vb === undefined) return -1;
      const c = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb));
      return desc ? -c : c;
    });
  }
  const pages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const slice = sorted.slice(page * pageSize, (page + 1) * pageSize);
  return (
    <div className="overflow-x-auto">
      <table className={clsx("table-base", compact && "[&_td]:py-1 [&_th]:py-1")}>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} className={clsx(c.align === "right" && "text-right", "cursor-pointer select-none", c.className)} onClick={() => { if (sort === c.key) setDesc(!desc); else { setSort(c.key); setDesc(true); } setPage(0); }}>
                {c.label}
                {sort === c.key && <span className="ml-1 text-brand">{desc ? "▼" : "▲"}</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {slice.map((r) => (
            <tr key={rowKey(r)} onClick={onRowClick ? () => onRowClick(r) : undefined} className={onRowClick ? "cursor-pointer" : undefined}>
              {columns.map((c) => (
                <td key={c.key} className={clsx(c.align === "right" && "text-right num", c.className)}>
                  {c.render ? c.render(r) : (r[c.key] as ReactNode) ?? "–"}
                </td>
              ))}
            </tr>
          ))}
          {slice.length === 0 && (
            <tr>
              <td colSpan={columns.length} className="text-center text-muted py-6">Không có dữ liệu</td>
            </tr>
          )}
        </tbody>
      </table>
      {pages > 1 && (
        <div className="flex items-center justify-end gap-2 py-2 text-xs text-muted">
          <button className="btn-ghost !py-0.5" disabled={page === 0} onClick={() => setPage(page - 1)}>Trước</button>
          <span>Trang {page + 1}/{pages}</span>
          <button className="btn-ghost !py-0.5" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>Sau</button>
        </div>
      )}
    </div>
  );
}
