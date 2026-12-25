"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { apiGet, type Envelope, type Meta } from "@/lib/api";
import { TickerSearch } from "@/components/layout/AppShell";
import { stockHref } from "@/lib/routes";

export type SearchItem = { ticker: string; name: string; sector: string; is_index: boolean };

/** Lấy thông tin tên/ngành của mã (kèm meta để hiện DEMO/REAL). */
export function useInstrument(ticker: string) {
  return useQuery({
    queryKey: ["instrument", ticker],
    queryFn: () => apiGet<Envelope<SearchItem[]>>(`/api/stocks/search?q=${encodeURIComponent(ticker)}`),
    enabled: !!ticker,
    select: (env): { meta: Meta; item: SearchItem | null } => ({ meta: env.meta, item: env.data.find((i) => i.ticker === ticker) ?? null }),
  });
}

/** Ô chọn mã dùng cho các trang Biểu đồ / Doanh nghiệp / Định giá. */
export function TickerPicker({ ticker, onPick, item, placeholder = "Đổi mã..." }: { ticker: string; onPick: (t: string) => void; item?: SearchItem | null; placeholder?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="min-w-0">
        <div className="text-lg font-bold leading-tight">
          {item && !item.is_index ? <Link href={stockHref(ticker)} className="hover:text-brand" title="Mở trang phân tích">{ticker}</Link> : ticker}
          {item && <span className="text-sm font-normal text-muted ml-2">{item.name}</span>}
        </div>
        {item && <div className="text-xs text-muted">{item.is_index ? "Chỉ số" : item.sector}</div>}
      </div>
      <TickerSearch onPick={(t) => onPick(t.toUpperCase())} placeholder={placeholder} className="!max-w-[260px]" />
    </div>
  );
}
