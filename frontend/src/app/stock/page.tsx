"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { Star, StarOff, LineChart, Building2, Calculator } from "lucide-react";
import { apiDelete, apiGet, apiPost, type Envelope } from "@/lib/api";
import { useAuth } from "@/store/auth";
import { changeClass, fmt, fmtMoney, fmtPct, fmtVol, GRADE_COLORS, scoreColor, SIGNAL_COLORS, SIGNAL_LABELS } from "@/lib/format";
import { Badge, DemoBadge, ErrorBox, Explain, Loading, PageHeader, Tabs } from "@/components/ui";
import { TechnicalPanel } from "@/components/stock/TechnicalPanel";
import { FundamentalsPanel } from "@/components/stock/FundamentalsPanel";
import { ValuationPanel } from "@/components/stock/ValuationPanel";
import { OverviewTab } from "@/components/stock/OverviewTab";
import { FlowTab } from "@/components/stock/FlowTab";
import { NewsTab } from "@/components/stock/NewsTab";
import { SignalsTab } from "@/components/stock/SignalsTab";
import type { FeatureRow, Overview } from "@/components/stock/types";
import { TickerSearch } from "@/components/layout/AppShell";
import { stockHref } from "@/lib/routes";

const TABS = [
  { key: "overview", label: "Tổng quan" }, { key: "technical", label: "Kỹ thuật" }, { key: "fundamentals", label: "Cơ bản" }, { key: "valuation", label: "Định giá" },
  { key: "flow", label: "Dòng tiền" }, { key: "news", label: "Tin tức" }, { key: "signals", label: "Lịch sử tín hiệu" },
] as const;
type TabKey = (typeof TABS)[number]["key"];
const isTab = (v: string | null): v is TabKey => !!v && TABS.some((t) => t.key === v);

export default function StockPage() {
  return (
    <Suspense fallback={<Loading rows={6} />}>
      <StockPageInner />
    </Suspense>
  );
}

function StockPageInner() {
  // Mã cổ phiếu nằm ở tham số ?t= (ví dụ /stock?t=FPT) để trang chạy được ở bản xuất tĩnh trên GitHub Pages.
  const search = useSearchParams();
  const ticker = (search.get("t") ?? search.get("ticker") ?? "").trim().toUpperCase();
  const router = useRouter();
  const param = search.get("tab");
  const tab: TabKey = isTab(param) ? param : "overview";
  const changeTab = (k: TabKey) => router.replace(stockHref(ticker, k), { scroll: false });

  const ov = useQuery({ queryKey: ["overview", ticker], queryFn: () => apiGet<Envelope<Overview>>(`/api/stocks/${encodeURIComponent(ticker)}/overview`), enabled: !!ticker, refetchInterval: 60_000 });
  const meta = ov.data?.meta;
  const d = ov.data?.data;

  if (!ticker) {
    return (
      <div className="space-y-4">
        <PageHeader title="Phân tích cổ phiếu" desc="Nhập mã để xem tổng quan, kỹ thuật, cơ bản, định giá, dòng tiền, tin tức và lịch sử tín hiệu." />
        <div className="card p-4"><TickerSearch className="!max-w-md" placeholder="Nhập mã cổ phiếu (FPT, HPG, VCB...)" /></div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <StockHeader ticker={ticker} d={d} isLoading={ov.isLoading} error={ov.error} right={<DemoBadge isDemo={meta?.is_demo} asOf={meta?.as_of} />} />

      <Tabs tabs={[...TABS]} value={tab} onChange={changeTab} />

      {tab === "overview" && (ov.isLoading ? <Loading rows={10} /> : ov.error ? <ErrorBox error={ov.error} /> : d ? <OverviewTab d={d} /> : null)}
      {tab === "technical" && <TechnicalPanel key={ticker} ticker={ticker} signal={d?.signal ?? null} height={460} />}
      {tab === "fundamentals" && <FundamentalsPanel key={ticker} ticker={ticker} />}
      {tab === "valuation" && <ValuationPanel key={ticker} ticker={ticker} />}
      {tab === "flow" && <FlowTab key={ticker} ticker={ticker} />}
      {tab === "news" && <NewsTab key={ticker} ticker={ticker} sector={d?.instrument.sector} />}
      {tab === "signals" && <SignalsTab key={ticker} ticker={ticker} />}
    </div>
  );
}

/* ------------------------------------------------------------------ header */
function StockHeader({ ticker, d, isLoading, error, right }: { ticker: string; d?: Overview; isLoading: boolean; error: unknown; right: React.ReactNode }) {
  const token = useAuth((s) => s.token);
  const qc = useQueryClient();
  const wl = useQuery({ queryKey: ["watchlist", token], queryFn: () => apiGet<Envelope<FeatureRow[]>>("/api/stocks/watchlist/mine"), enabled: !!token });
  const inWatch = !!wl.data?.data.some((w) => w.ticker === ticker);
  const toggle = useMutation({
    mutationFn: () => (inWatch ? apiDelete<{ ok: boolean }>(`/api/stocks/watchlist/${ticker}`) : apiPost<{ ok: boolean }>("/api/stocks/watchlist", { ticker })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["watchlist"] }),
  });

  if (error) {
    return (
      <>
        <PageHeader title={ticker} desc="Trang phân tích cổ phiếu" right={right} />
        <ErrorBox error={error} />
        <p className="text-sm text-muted">Chỉ số (VN-Index, VN30...) không có trang phân tích chi tiết – xem biểu đồ tại <Link href={`/chart?ticker=${ticker}`} className="text-brand underline">Biểu đồ</Link>.</p>
      </>
    );
  }
  if (isLoading || !d) {
    return (
      <>
        <PageHeader title={ticker} desc="Đang tải dữ liệu..." right={right} />
        <div className="card h-24 skeleton" />
      </>
    );
  }
  const q = d.quote;
  const cls = changeClass(q.change, { close: q.close, ceiling: q.ceiling ?? undefined, floor: q.floor ?? undefined });
  const gradeColor = GRADE_COLORS[d.rating.grade] ?? scoreColor(d.rating.score);
  const sig = d.signal;

  return (
    <>
      <PageHeader
        title={`${d.instrument.ticker} – ${d.instrument.name}`}
        desc={`${d.instrument.sector} · ${d.instrument.exchange} · ${fmtVol(d.instrument.shares_outstanding)} cổ phiếu lưu hành`}
        right={
          <div className="flex flex-wrap items-center gap-2">
            {right}
            <Link href={`/chart?ticker=${ticker}`} className="btn-ghost !py-1 text-xs"><LineChart size={14} /> Biểu đồ</Link>
            <Link href={`/company?ticker=${ticker}`} className="btn-ghost !py-1 text-xs hidden md:inline-flex"><Building2 size={14} /> Doanh nghiệp</Link>
            <Link href={`/valuation?ticker=${ticker}`} className="btn-ghost !py-1 text-xs hidden md:inline-flex"><Calculator size={14} /> Định giá</Link>
            {token ? (
              <button className={clsx("!py-1 text-xs", inWatch ? "btn-ghost" : "btn-primary")} disabled={toggle.isPending || wl.isLoading} onClick={() => toggle.mutate()} title={inWatch ? "Bỏ khỏi danh sách theo dõi" : "Thêm vào danh sách theo dõi"}>
                {inWatch ? <StarOff size={14} /> : <Star size={14} />} {toggle.isPending ? "..." : inWatch ? "Bỏ theo dõi" : "Theo dõi"}
              </button>
            ) : (
              <Link href={`/login?next=${encodeURIComponent(stockHref(ticker))}`} className="btn-ghost !py-1 text-xs" title="Đăng nhập để thêm vào danh sách theo dõi"><Star size={14} /> Theo dõi</Link>
            )}
          </div>
        }
      />
      {toggle.error && <ErrorBox error={toggle.error} />}

      <div className="card px-4 py-3 grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3 items-center">
        <div className="col-span-2 md:col-span-1">
          <div className={clsx("text-2xl md:text-3xl font-bold num", cls)}>{fmt(q.close, 0)}</div>
          <div className={clsx("text-sm num", cls)}>{(q.change ?? 0) > 0 ? "+" : ""}{fmt(q.change, 0)} ({fmtPct(q.change_pct)})</div>
          <div className="text-[11px] text-muted num">TC {fmt(q.ref, 0)} · <span className="t-ceil">Trần {fmt(q.ceiling, 0)}</span> · <span className="t-floor">Sàn {fmt(q.floor, 0)}</span></div>
        </div>
        <div>
          <div className="text-[11px] text-muted">Khối lượng · GTGD</div>
          <div className="text-sm font-semibold num">{fmtVol(q.volume)}</div>
          <div className="text-[11px] text-muted num">{fmtMoney(q.value)} · Vốn hóa {fmtMoney(q.market_cap)}</div>
        </div>
        <div>
          <div className="text-[11px] text-muted"><Explain term="Điểm AI">StockVision Rating</Explain></div>
          <div className="flex items-center gap-2"><span className="text-lg font-bold" style={{ color: gradeColor }}>{d.rating.grade}</span><span className="text-sm num" style={{ color: gradeColor }}>{fmt(d.rating.score, 0)}/100</span></div>
          <div className="text-[11px] text-muted">{d.rating.label}</div>
        </div>
        <div>
          <div className="text-[11px] text-muted">Tín hiệu hiện tại</div>
          {sig ? (
            <>
              <div className="text-sm font-semibold" style={{ color: SIGNAL_COLORS[sig.signal_type] }}>{SIGNAL_LABELS[sig.signal_type] ?? sig.signal_name}</div>
              <div className="text-[11px] text-muted num">{sig.bar_date} · {sig.strategy_name ?? sig.strategy}</div>
            </>
          ) : <div className="text-sm text-muted">Chưa có</div>}
        </div>
        <div>
          <div className="text-[11px] text-muted"><Explain term="Radar">Radar</Explain></div>
          <div className="text-sm font-semibold num" style={{ color: scoreColor(d.radar.score) }}>{fmt(d.radar.score, 0)}</div>
          <div className="text-[11px] text-muted">{d.radar.label}</div>
        </div>
        <div>
          <div className="text-[11px] text-muted"><Explain term="Smart Money">Smart Money</Explain></div>
          <div className="text-sm font-semibold num" style={{ color: scoreColor(d.smart_money.score) }}>{fmt(d.smart_money.score, 0)}</div>
          <div className="text-[11px] text-muted truncate" title={d.smart_money.state}>{d.smart_money.state}</div>
        </div>
        <div>
          <div className="text-[11px] text-muted">Ngành · Rủi ro</div>
          <div className="text-sm font-semibold num">{fmt(d.sector_score, 0)} <span className="text-xs text-muted font-normal">{d.sector_phase}</span></div>
          <Badge color={d.risk_level === "Cao" ? "var(--down)" : d.risk_level === "Thấp" ? "var(--up)" : "var(--ref)"}>Rủi ro {d.risk_level}</Badge>
        </div>
      </div>
    </>
  );
}
