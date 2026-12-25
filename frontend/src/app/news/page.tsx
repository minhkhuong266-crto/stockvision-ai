"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { AlertTriangle, Flame, Landmark, Newspaper } from "lucide-react";
import { apiGet, getData, type Envelope } from "@/lib/api";
import { fmtDateTime, SENTIMENT_LABELS, CATEGORY_LABELS } from "@/lib/format";
import { Card, Badge, DemoBadge, Loading, ErrorBox, PageHeader, Empty, TickerLink } from "@/components/ui";
import { EChart } from "@/components/charts/EChart";

type PolicyImpact = { chu_de: string; huong_loi: string[]; bat_loi: string[]; co_che: string; muc_chac_chan: string };
type NewsAnalysis = { sentiment: string; impact: number; sectors: string[]; tickers: string[]; policy_impact: PolicyImpact[]; short_term: string; long_term: string; loai: string; ghi_chu: string };
type NewsItem = { id: number; title: string; summary: string; source: string; url: string | null; published_at: string; tickers: string[] | null; sectors: string[] | null; sentiment: string; impact: number; category: string; analysis: NewsAnalysis | null; is_demo: boolean };
type NewsData = { items: NewsItem[]; policy: { title: string; published_at: string; impact: PolicyImpact[] }[]; policy_map: Record<string, { huong_loi: string[]; bat_loi: string[]; co_che: string }>; categories: string[] };
type SectorRow = { sector: string; score: number };

const SENTIMENT_COLORS: Record<string, string> = { positive: "var(--up)", negative: "var(--down)", neutral: "var(--ref)" };
const LOAI_LABELS: Record<string, string> = { du_kien: "Dự kiến (sinh tự động)", cong_bo: "Công bố" };

function impactColor(n: number) {
  return n >= 4 ? "var(--down)" : n >= 3 ? "#FF8C42" : n >= 2 ? "var(--ref)" : "var(--muted)";
}

function ImpactDots({ n }: { n: number }) {
  return (
    <span className="inline-flex items-center gap-0.5" title={`Mức ảnh hưởng ${n}/5`}>
      {Array.from({ length: 5 }).map((_, i) => (
        <span key={i} className="h-1.5 w-1.5 rounded-full" style={{ background: i < n ? impactColor(n) : "var(--border)" }} />
      ))}
      <span className="ml-1 text-[11px] text-muted num">{n}/5</span>
    </span>
  );
}

function NewsRow({ n, loadedAt, compact }: { n: NewsItem; loadedAt: string | null; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const a = n.analysis;
  return (
    <article className={clsx("rounded-lg border border-border p-3 hover:border-brand/40 transition-colors", compact && "p-2.5")}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h4 className="font-medium text-sm leading-snug flex-1 min-w-0">
          {n.url ? <a href={n.url} target="_blank" rel="noreferrer" className="hover:underline">{n.title}</a> : n.title}
        </h4>
        <div className="flex items-center gap-1.5 shrink-0">
          <Badge color={SENTIMENT_COLORS[n.sentiment] ?? "var(--muted)"}>{SENTIMENT_LABELS[n.sentiment] ?? n.sentiment}</Badge>
          <ImpactDots n={n.impact} />
        </div>
      </div>
      <div className="mt-1 text-[11px] text-muted flex flex-wrap gap-x-2 gap-y-0.5">
        <span>Nguồn: <b className="text-text font-medium">{n.source}</b></span>
        <span>· Phát hành {fmtDateTime(n.published_at)}</span>
        {loadedAt && <span>· Nạp vào hệ thống {fmtDateTime(loadedAt)}</span>}
        <span>· {CATEGORY_LABELS[n.category] ?? n.category}</span>
        {n.is_demo && <span className="text-ref">· DEMO</span>}
      </div>
      {!compact && <p className="text-sm text-muted mt-1.5 leading-relaxed">{n.summary}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {(n.tickers ?? []).map((t) => <TickerLink key={t} ticker={t} className="text-xs" />)}
        {(n.sectors ?? []).map((s) => <span key={s} className="pill bg-card-2 text-muted">{s}</span>)}
        {a && a.policy_impact.length > 0 && a.policy_impact.map((p) => (
          <span key={p.chu_de} className="pill" style={{ background: "color-mix(in oklab, var(--blue) 18%, transparent)", color: "var(--blue)" }} title={p.co_che}>
            <Landmark size={11} /> {p.chu_de}
          </span>
        ))}
      </div>
      {a && (
        <div className="mt-2">
          <button className="text-xs text-brand hover:underline" onClick={() => setOpen((o) => !o)}>{open ? "Ẩn phân tích" : "Xem phân tích AI"}</button>
          {open && (
            <div className="mt-2 rounded-lg bg-card-2 p-3 text-xs space-y-1.5">
              <div><span className="text-muted">Ngắn hạn:</span> {a.short_term}</div>
              <div><span className="text-muted">Dài hạn:</span> {a.long_term}</div>
              <div><span className="text-muted">Loại:</span> {LOAI_LABELS[a.loai] ?? a.loai}</div>
              {a.policy_impact.length > 0 && (
                <div className="space-y-1 pt-1">
                  <div className="text-muted font-medium">Tác động chính sách theo ngành</div>
                  {a.policy_impact.map((p) => (
                    <div key={p.chu_de} className="rounded-md border border-border p-2">
                      <div className="font-medium">{p.chu_de} <span className="text-muted font-normal">· độ chắc chắn: {p.muc_chac_chan}</span></div>
                      <div className="text-muted">{p.co_che}</div>
                      {p.huong_loi.length > 0 && <div><span className="t-up">Hưởng lợi:</span> {p.huong_loi.join(", ")}</div>}
                      {p.bat_loi.length > 0 && <div><span className="t-down">Bất lợi:</span> {p.bat_loi.join(", ")}</div>}
                    </div>
                  ))}
                </div>
              )}
              <div className="text-muted italic pt-1">{a.ghi_chu}</div>
            </div>
          )}
        </div>
      )}
    </article>
  );
}

export default function NewsPage() {
  const [ticker, setTicker] = useState("");
  const [sector, setSector] = useState("");
  const [category, setCategory] = useState("");
  const [sentiment, setSentiment] = useState("");
  const [minImpact, setMinImpact] = useState(1);

  const qs = new URLSearchParams({ limit: "200" });
  if (sector) qs.set("sector", sector);
  if (category) qs.set("category", category);
  if (sentiment) qs.set("sentiment", sentiment);

  const news = useQuery({ queryKey: ["news", sector, category, sentiment], queryFn: () => apiGet<Envelope<NewsData>>(`/api/news?${qs.toString()}`) });
  const sectors = useQuery({ queryKey: ["sectors"], queryFn: () => getData<SectorRow[]>("/api/sectors"), staleTime: 300_000 });

  const meta = news.data?.meta;
  const data = news.data?.data;

  const items = useMemo(() => {
    const all = data?.items ?? [];
    const t = ticker.trim().toUpperCase();
    return all.filter((n) => (!t || (n.tickers ?? []).some((x) => x.toUpperCase().includes(t)) || n.title.toUpperCase().includes(t)) && n.impact >= minImpact);
  }, [data, ticker, minImpact]);

  const dist = useMemo(() => {
    const c: Record<string, number> = { positive: 0, neutral: 0, negative: 0 };
    for (const n of items) c[n.sentiment] = (c[n.sentiment] ?? 0) + 1;
    return c;
  }, [items]);

  const strong = useMemo(() => [...items].filter((n) => n.impact >= 3).sort((a, b) => b.impact - a.impact || b.published_at.localeCompare(a.published_at)).slice(0, 8), [items]);

  const impactDist = useMemo(() => {
    const c = [0, 0, 0, 0, 0];
    for (const n of items) if (n.impact >= 1 && n.impact <= 5) c[n.impact - 1] += 1;
    return c;
  }, [items]);

  return (
    <div className="space-y-4">
      <PageHeader title="Tin tức" desc="Tổng hợp tin tức, sắc thái và mức ảnh hưởng do AI quy tắc phân loại; tác động chính sách theo ngành." right={<DemoBadge isDemo={meta?.is_demo} asOf={meta?.as_of} />} />

      {meta?.is_demo && (
        <div className="rounded-lg border border-ref/40 bg-ref/10 text-sm px-3 py-2 flex gap-2 items-start">
          <AlertTriangle size={16} className="text-ref mt-0.5 shrink-0" />
          <span><b className="text-ref">Tin DEMO.</b> Các bản tin dưới đây là mẫu sinh tự động từ dữ liệu mô phỏng (nguồn &quot;DEMO Newsroom&quot;), không phải tin tức thật. Khi kết nối nguồn tin thật, nguồn và thời điểm thu thập sẽ hiển thị tại từng tin.</span>
        </div>
      )}

      {/* Bộ lọc */}
      <Card title="Bộ lọc" subtitle="Lọc theo mã, ngành, chuyên mục, sắc thái và mức ảnh hưởng">
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2">
          <input className="input" placeholder="Mã cổ phiếu (VD: FPT)" value={ticker} onChange={(e) => setTicker(e.target.value.toUpperCase())} />
          <select className="input" value={sector} onChange={(e) => setSector(e.target.value)}>
            <option value="">Tất cả ngành</option>
            {sectors.data?.map((s) => <option key={s.sector} value={s.sector}>{s.sector}</option>)}
          </select>
          <select className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">Tất cả chuyên mục</option>
            {(data?.categories ?? Object.keys(CATEGORY_LABELS)).map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c] ?? c}</option>)}
          </select>
          <select className="input" value={sentiment} onChange={(e) => setSentiment(e.target.value)}>
            <option value="">Mọi sắc thái</option>
            {Object.entries(SENTIMENT_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select className="input" value={minImpact} onChange={(e) => setMinImpact(Number(e.target.value))}>
            {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>Ảnh hưởng ≥ {n}/5</option>)}
          </select>
          <button className="btn-ghost" onClick={() => { setTicker(""); setSector(""); setCategory(""); setSentiment(""); setMinImpact(1); }}>Xóa bộ lọc</button>
        </div>
      </Card>

      {news.isLoading && <Card><Loading rows={6} /></Card>}
      {news.error && <ErrorBox error={news.error} />}

      {data && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Danh sách tin */}
          <div className="lg:col-span-2 space-y-4">
            <Card title={<span className="inline-flex items-center gap-1.5"><Newspaper size={14} className="text-brand" /> Dòng tin ({items.length})</span>} subtitle="Sắp xếp theo thời gian phát hành mới nhất · bấm &quot;Xem phân tích AI&quot; để xem nhận định ngắn/dài hạn">
              {items.length === 0 && <Empty text="Không có tin phù hợp bộ lọc" />}
              <div className="space-y-2">
                {items.map((n) => <NewsRow key={n.id} n={n} loadedAt={meta?.loaded_at ?? null} />)}
              </div>
            </Card>
          </div>

          {/* Cột phải */}
          <div className="space-y-4">
            <Card title="Phân bố sắc thái" subtitle={`${items.length} tin trong bộ lọc hiện tại`}>
              {items.length === 0 ? <Empty /> : (
                <EChart
                  height={200}
                  option={{
                    tooltip: { trigger: "item", formatter: (p) => { const q = p as { name: string; value: number; percent: number }; return `${q.name}: ${q.value} tin (${q.percent}%)`; } },
                    legend: { bottom: 0, textStyle: { fontSize: 11 } },
                    series: [{
                      type: "pie", radius: ["45%", "70%"], center: ["50%", "42%"], avoidLabelOverlap: true, label: { show: false },
                      data: [
                        { name: SENTIMENT_LABELS.positive, value: dist.positive, itemStyle: { color: "#00C878" } },
                        { name: SENTIMENT_LABELS.neutral, value: dist.neutral, itemStyle: { color: "#F5C542" } },
                        { name: SENTIMENT_LABELS.negative, value: dist.negative, itemStyle: { color: "#FF4560" } },
                      ],
                    }],
                  }}
                />
              )}
              <div className="grid grid-cols-3 gap-2 text-center text-xs mt-1">
                <div className="rounded-lg bg-card-2 py-1.5"><div className="t-up font-semibold num">{dist.positive}</div><div className="text-muted">Tích cực</div></div>
                <div className="rounded-lg bg-card-2 py-1.5"><div className="t-ref font-semibold num">{dist.neutral}</div><div className="text-muted">Trung tính</div></div>
                <div className="rounded-lg bg-card-2 py-1.5"><div className="t-down font-semibold num">{dist.negative}</div><div className="text-muted">Tiêu cực</div></div>
              </div>
            </Card>

            <Card title="Phân bố mức ảnh hưởng" subtitle="Thang 1–5 do bộ phân loại quy tắc chấm">
              {items.length === 0 ? <Empty /> : (
                <EChart
                  height={150}
                  option={{
                    grid: { left: 28, right: 8, top: 10, bottom: 24 },
                    xAxis: { type: "category", data: ["1", "2", "3", "4", "5"], axisLabel: { fontSize: 10 } },
                    yAxis: { type: "value", minInterval: 1, axisLabel: { fontSize: 10 } },
                    tooltip: { trigger: "axis", valueFormatter: (v) => `${v} tin` },
                    series: [{ type: "bar", data: impactDist.map((v, i) => ({ value: v, itemStyle: { color: impactColor(i + 1) } })), barWidth: "55%" }],
                  }}
                />
              )}
            </Card>

            <Card title={<span className="inline-flex items-center gap-1.5"><Flame size={14} className="text-down" /> Tin ảnh hưởng mạnh</span>} subtitle="Mức ảnh hưởng ≥ 3/5, ưu tiên mức cao và mới nhất">
              {strong.length === 0 && <Empty text="Không có tin ảnh hưởng mạnh trong bộ lọc" />}
              <div className="space-y-2">
                {strong.map((n) => <NewsRow key={n.id} n={n} loadedAt={meta?.loaded_at ?? null} compact />)}
              </div>
            </Card>

            <Card title={<span className="inline-flex items-center gap-1.5"><Landmark size={14} className="text-blue" /> Tin chính sách & tác động ngành</span>} subtitle="Tự động suy luận ngành hưởng lợi / bất lợi theo bản đồ chính sách">
              {data.policy.length === 0 && <Empty text="Chưa có tin chính sách" />}
              <div className="space-y-2">
                {data.policy.map((p, i) => (
                  <div key={`${p.title}-${i}`} className="rounded-lg border border-border p-2.5 text-xs">
                    <div className="font-medium text-sm leading-snug">{p.title}</div>
                    <div className="text-muted mt-0.5">{fmtDateTime(p.published_at)}</div>
                    <div className="mt-1.5 space-y-1">
                      {p.impact.map((im) => (
                        <div key={im.chu_de} className="rounded-md bg-card-2 p-2">
                          <div className="font-medium">{im.chu_de} <span className="text-muted font-normal">· {im.muc_chac_chan}</span></div>
                          {im.huong_loi.length > 0 && <div><span className="t-up">Hưởng lợi:</span> {im.huong_loi.join(", ")}</div>}
                          {im.bat_loi.length > 0 && <div><span className="t-down">Bất lợi:</span> {im.bat_loi.join(", ")}</div>}
                          <div className="text-muted mt-0.5">{im.co_che}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </div>
      )}

      <p className="text-xs text-muted">Sắc thái và mức ảnh hưởng được phân loại bằng từ điển quy tắc tiếng Việt; đây là nhận định tự động, không phải khuyến nghị đầu tư. Mỗi tin ghi rõ nguồn và thời điểm phát hành; thời điểm nạp vào hệ thống lấy theo lần đồng bộ dữ liệu gần nhất.</p>
    </div>
  );
}
