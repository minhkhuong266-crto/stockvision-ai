"use client";

import { Suspense, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { getData } from "@/lib/api";
import { changeClass, fmt, fmtMoney, fmtPct, GRADE_COLORS, scoreColor, SIGNAL_COLORS, SIGNAL_LABELS } from "@/lib/format";
import { Card, DataTable, DemoBadge, Empty, ErrorBox, Explain, Loading, PageHeader, TickerLink, type Column } from "@/components/ui";
import { FundamentalsPanel } from "@/components/stock/FundamentalsPanel";
import { TickerPicker, useInstrument } from "@/components/stock/TickerPicker";
import type { FeatureRow } from "@/components/stock/types";

export default function CompanyPage() {
  return (
    <Suspense fallback={<Loading rows={6} />}>
      <CompanyInner />
    </Suspense>
  );
}

const PEER_COLS: Column<FeatureRow>[] = [
  { key: "ticker", label: "Mã", render: (r) => <span><TickerLink ticker={r.ticker} /><div className="text-[10px] text-muted truncate max-w-36">{r.name}</div></span>, sortValue: (r) => r.ticker },
  { key: "close", label: "Giá", align: "right", render: (r) => fmt(r.close, 0) },
  { key: "change_pct", label: "%", align: "right", render: (r) => <span className={changeClass(r.change_pct)}>{fmtPct(r.change_pct)}</span> },
  { key: "market_cap", label: "Vốn hóa", align: "right", render: (r) => fmtMoney(r.market_cap) },
  { key: "pe", label: <Explain term="P/E">P/E</Explain>, align: "right", render: (r) => fmt(r.pe, 1) },
  { key: "pb", label: <Explain term="P/B">P/B</Explain>, align: "right", render: (r) => fmt(r.pb, 2) },
  { key: "roe", label: <Explain term="ROE">ROE %</Explain>, align: "right", render: (r) => fmt(r.roe, 1) },
  { key: "profit_growth", label: "Tăng trưởng LN %", align: "right", render: (r) => { const v = typeof r.profit_growth === "number" ? r.profit_growth : null; return <span className={changeClass(v)}>{fmtPct(v, 1)}</span>; }, sortValue: (r) => (typeof r.profit_growth === "number" ? r.profit_growth : null) },
  { key: "rs20", label: "RS20", align: "right", render: (r) => <span className={changeClass(r.rs20)}>{fmtPct(r.rs20, 1)}</span> },
  { key: "ai_score", label: <Explain term="Điểm AI">Điểm AI</Explain>, align: "right", render: (r) => <span className="pill num" style={{ background: `color-mix(in oklab, ${(r.grade && GRADE_COLORS[r.grade]) || scoreColor(r.ai_score)} 20%, transparent)`, color: (r.grade && GRADE_COLORS[r.grade]) || scoreColor(r.ai_score) }}>{r.grade} {fmt(r.ai_score, 0)}</span> },
  { key: "signal_type", label: "Tín hiệu", render: (r) => (r.signal_type ? <span className="text-xs" style={{ color: SIGNAL_COLORS[r.signal_type] }}>{SIGNAL_LABELS[r.signal_type] ?? r.signal_type}</span> : <span className="text-xs text-muted">–</span>), sortValue: (r) => r.signal_type ?? "" },
];

function CompanyInner() {
  const search = useSearchParams();
  const router = useRouter();
  const ticker = (search.get("ticker") ?? "").toUpperCase();
  const pick = useCallback((t: string) => router.replace(`/company?ticker=${encodeURIComponent(t)}`), [router]);
  const inst = useInstrument(ticker);
  const item = inst.data?.item ?? null;
  const sector = item && !item.is_index ? item.sector : null;
  const peers = useQuery({ queryKey: ["stocks-sector", sector], queryFn: () => getData<FeatureRow[]>(`/api/stocks?sector=${encodeURIComponent(sector!)}&sort=market_cap&limit=60`), enabled: !!sector });

  return (
    <div className="space-y-4">
      <PageHeader title="Phân tích doanh nghiệp" desc="Báo cáo tài chính theo quý/năm, chất lượng lợi nhuận, cổ đông, cổ tức và so sánh cùng ngành." right={<DemoBadge isDemo={inst.data?.meta.is_demo} asOf={inst.data?.meta.as_of} />} />
      <div className="card px-4 py-3">
        {ticker ? <TickerPicker ticker={ticker} onPick={pick} item={item} /> : (
          <div className="flex flex-wrap items-center gap-3">
            <div className="text-sm text-muted">Chọn một mã cổ phiếu để xem phân tích cơ bản.</div>
            <TickerPicker ticker="" onPick={pick} placeholder="Nhập mã cổ phiếu (FPT, VCB, HPG...)" />
          </div>
        )}
        {ticker && inst.data && !item && <p className="text-xs text-down mt-1">Không tìm thấy mã “{ticker}”.</p>}
        {item?.is_index && <p className="text-xs text-ref mt-1">Chỉ số không có báo cáo tài chính. Hãy chọn một mã cổ phiếu.</p>}
      </div>

      {!ticker && (
        <Card title="Gợi ý">
          <p className="text-sm text-muted">Nhập mã ở ô tìm kiếm phía trên. Trang này tái sử dụng tab “Cơ bản” của trang cổ phiếu và bổ sung bảng so sánh toàn ngành (giá, định giá, sức mạnh tương đối, điểm AI, tín hiệu).</p>
        </Card>
      )}

      {ticker && item && !item.is_index && (
        <>
          <FundamentalsPanel key={ticker} ticker={ticker} showPeers={false} />
          <Card title={`So sánh ngành ${sector}`} subtitle={`Toàn bộ mã cùng ngành theo bảng đặc trưng mới nhất · ${peers.data?.length ?? 0} doanh nghiệp · bấm tiêu đề cột để sắp xếp`} padded={false}>
            {peers.isLoading && <div className="p-4"><Loading rows={5} /></div>}
            {peers.error && <div className="p-4"><ErrorBox error={peers.error} /></div>}
            {peers.data && peers.data.length === 0 && <Empty text="Không có doanh nghiệp cùng ngành" />}
            {peers.data && peers.data.length > 0 && <DataTable rows={peers.data} columns={PEER_COLS} rowKey={(r) => r.ticker} defaultSort="market_cap" pageSize={30} compact />}
          </Card>
        </>
      )}
    </div>
  );
}
