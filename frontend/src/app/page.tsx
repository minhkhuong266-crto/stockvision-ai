"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { AlertTriangle, ArrowRight, Sparkles } from "lucide-react";
import { apiGet, getData, type Envelope } from "@/lib/api";
import { useAuth } from "@/store/auth";
import { changeClass, fmt, fmtMoney, fmtPct, scoreColor, SIGNAL_COLORS, SIGNAL_LABELS, GRADE_COLORS } from "@/lib/format";
import { Card, Badge, DemoBadge, Explain, Loading, ErrorBox, PageHeader, ScoreBar, TickerLink, Empty } from "@/components/ui";
import { Gauge, Sparkline } from "@/components/charts/Gauge";
import { Heatmap, type HeatSector } from "@/components/charts/Heatmap";
import { EChart } from "@/components/charts/EChart";
import { useUI } from "@/store/ui";

type Index = { code: string; name: string; value: number; change: number; change_pct: number; volume: number; turnover: number; liquidity_vs_avg20_pct: number; sparkline: number[]; intraday: { t: string; c: number }[] };
type Health = { current: { score: number; label: string; color: string; components: { key: string; name: string; score: number; weight: number }[]; breadth: { advancers: number; decliners: number; unchanged: number; pct_above_ma20: number; pct_above_ma50: number; pct_above_ma200: number; new_52w_high: number; new_52w_low: number }; liquidity_vs_avg20: number; overheated: boolean }; history: { date: string; score: number }[] };
type Briefing = { session_name: string; generated_at: string; paragraphs: string[]; facts: Record<string, unknown> };
type Cycle = { phase: number; name: string; phases: Record<string, string>; reasons: string[] };
type Reversal = { type: string; severity: string; title: string; detail: string };
type TopItem = { ticker: string; name: string; sector: string; close: number; change_pct: number; ai_score: number; grade: string; radar_score: number; smart_money_score: number; rs20: number; pe: number; signal_type: string | null };
type Today = { as_of: string; rows: { label: string; value: string; note: string }[]; top_lists: { key: string; title: string; items: TopItem[] }[] };

const PERIODS = [["intraday", "Trong phiên"], ["1d", "1 ngày"], ["1w", "1 tuần"], ["1m", "1 tháng"], ["3m", "3 tháng"], ["6m", "6 tháng"], ["1y", "1 năm"]] as const;

export default function Dashboard() {
  const token = useAuth((s) => s.token);
  const theme = useUI((s) => s.theme);
  const [period, setPeriod] = useState<string>("1d");
  const [sizeBy, setSizeBy] = useState<"market_cap" | "value">("market_cap");

  const indices = useQuery({ queryKey: ["indices"], queryFn: () => apiGet<Envelope<Index[]>>("/api/market/indices"), refetchInterval: 60_000 });
  const health = useQuery({ queryKey: ["health"], queryFn: () => getData<Health>("/api/market/health") });
  const briefing = useQuery({ queryKey: ["briefing"], queryFn: () => getData<Briefing>("/api/market/briefing") });
  const cycle = useQuery({ queryKey: ["cycle"], queryFn: () => getData<Cycle>("/api/market/cycle") });
  const reversal = useQuery({ queryKey: ["reversal"], queryFn: () => getData<Reversal[]>("/api/market/reversal") });
  const heat = useQuery({ queryKey: ["heatmap", period], queryFn: () => getData<{ sectors: HeatSector[] }>(`/api/market/heatmap?period=${period}`) });
  const today = useQuery({ queryKey: ["today", token], queryFn: () => getData<Today>("/api/market/today"), enabled: !!token });

  const meta = indices.data?.meta;
  const h = health.data?.current;

  return (
    <div className="space-y-4">
      <PageHeader title="Tổng quan thị trường" desc="Hôm nay nên làm gì? Sức khỏe thị trường, dòng tiền, cơ hội và rủi ro trong một màn hình." right={<DemoBadge isDemo={meta?.is_demo} asOf={meta?.as_of} />} />

      {meta?.is_demo && (
        <div className="rounded-lg border border-ref/40 bg-ref/10 text-sm px-3 py-2 flex gap-2 items-start">
          <AlertTriangle size={16} className="text-ref mt-0.5 shrink-0" />
          <span>
            <b className="text-ref">Chế độ DEMO.</b> {meta.description} Để kết nối dữ liệu thật, xem <code>docs/ket-noi-du-lieu-thuc.md</code>.
          </span>
        </div>
      )}
      {meta?.error && (
        <div className="rounded-lg border border-down/40 bg-down/10 text-sm px-3 py-2 flex gap-2 items-start">
          <AlertTriangle size={16} className="t-down mt-0.5 shrink-0" />
          <span>
            <b className="t-down">Nguồn dữ liệu thật đang lỗi.</b> {meta.error}
            {meta.empty ? " Chưa có phiên nào trong kho nên các bảng dưới trống." : " Đang hiển thị dữ liệu đã lưu trước đó."}{" "}
            Điền khóa nguồn vào <code>backend/.env</code> rồi khởi động lại backend (xem <code>docs/ket-noi-du-lieu-thuc.md</code>).
          </span>
        </div>
      )}

      {/* Chỉ số */}
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-2">
        {indices.isLoading && Array.from({ length: 8 }).map((_, i) => <div key={i} className="card h-20 skeleton" />)}
        {indices.data?.data.map((ix) => (
          <Link key={ix.code} href={`/chart?ticker=${ix.code}`} className="card px-3 py-2 hover:border-brand/50 transition-colors">
            <div className="flex items-center justify-between">
              <div className="text-xs text-muted truncate">{ix.name}</div>
              <Sparkline data={ix.sparkline} width={56} height={20} />
            </div>
            <div className={clsx("text-base font-semibold num", changeClass(ix.change))}>{fmt(ix.value, 2)}</div>
            <div className={clsx("text-xs num", changeClass(ix.change))}>
              {ix.change > 0 ? "+" : ""}{fmt(ix.change, 2)} ({fmtPct(ix.change_pct)})
            </div>
            <div className="text-[10px] text-muted num">GTGD {fmtMoney(ix.turnover)} · TK {fmtPct(ix.liquidity_vs_avg20_pct, 0)} vs TB20</div>
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Market Health */}
        <Card title={<Explain term="Market Health Score">Sức khỏe thị trường</Explain>} subtitle="0–100, cập nhật theo phiên" right={h && <Badge color={h.color}>{h.label}</Badge>}>
          {health.isLoading && <Loading />}
          {health.error && <ErrorBox error={health.error} />}
          {h && (
            <>
              <Gauge value={h.score} label={h.label} />
              <div className="space-y-1.5 mt-2">
                {h.components.map((c) => (
                  <div key={c.key} className="flex items-center gap-2 text-xs">
                    <span className="w-36 text-muted truncate">{c.name} <span className="opacity-60">({c.weight}%)</span></span>
                    <ScoreBar value={c.score} />
                    <span className="w-8 text-right num">{fmt(c.score, 0)}</span>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-3 gap-2 mt-3 text-center text-xs">
                <div className="rounded-lg bg-card-2 py-1.5"><div className="t-up font-semibold num">{h.breadth.advancers}</div><div className="text-muted">Tăng</div></div>
                <div className="rounded-lg bg-card-2 py-1.5"><div className="t-ref font-semibold num">{h.breadth.unchanged}</div><div className="text-muted">Đứng giá</div></div>
                <div className="rounded-lg bg-card-2 py-1.5"><div className="t-down font-semibold num">{h.breadth.decliners}</div><div className="text-muted">Giảm</div></div>
              </div>
              <div className="text-xs text-muted mt-2 num">Trên MA20: {fmt(h.breadth.pct_above_ma20, 0)}% · MA50: {fmt(h.breadth.pct_above_ma50, 0)}% · MA200: {fmt(h.breadth.pct_above_ma200, 0)}% · Đỉnh 52T mới: {h.breadth.new_52w_high} · Đáy 52T mới: {h.breadth.new_52w_low}</div>
              {health.data && (
                <EChart
                  height={110}
                  option={{
                    grid: { left: 30, right: 8, top: 8, bottom: 20 },
                    xAxis: { type: "category", data: health.data.history.map((p) => p.date.slice(5)), axisLabel: { fontSize: 9, color: "#94A3B8" }, axisLine: { show: false }, axisTick: { show: false } },
                    yAxis: { type: "value", min: 0, max: 100, splitNumber: 2, axisLabel: { fontSize: 9, color: "#94A3B8" }, splitLine: { lineStyle: { color: theme === "dark" ? "#16243A" : "#EEF2F8" } } },
                    series: [{ type: "line", data: health.data.history.map((p) => p.score), smooth: true, showSymbol: false, lineStyle: { color: "#00D4AA", width: 2 }, areaStyle: { color: "rgba(0,212,170,0.12)" } }],
                    tooltip: { trigger: "axis", valueFormatter: (v) => `${fmt(v as number, 1)} điểm` },
                  }}
                />
              )}
            </>
          )}
        </Card>

        {/* Briefing + Cycle + Warnings */}
        <div className="space-y-4 lg:col-span-2">
          <Card title={<span className="inline-flex items-center gap-1.5"><Sparkles size={14} className="text-brand" /> Bản tin AI – {briefing.data?.session_name ?? "..."}</span>} subtitle={briefing.data ? `Tạo lúc ${new Date(briefing.data.generated_at).toLocaleTimeString("vi-VN")} · dựa trên dữ liệu ${meta?.as_of ?? ""}` : undefined} right={<Link href="/market" className="btn-ghost !py-1 text-xs">Chi tiết <ArrowRight size={12} /></Link>}>
            {briefing.isLoading && <Loading />}
            {briefing.data && (
              <div className="prose-sv text-sm leading-relaxed">
                {briefing.data.paragraphs.map((p, i) => <p key={i}>{p}</p>)}
              </div>
            )}
          </Card>

          <div className="grid md:grid-cols-2 gap-4">
            <Card title="Chu kỳ thị trường" subtitle="9 giai đoạn">
              {cycle.data && (
                <>
                  <div className="flex gap-1 mb-2">
                    {Object.entries(cycle.data.phases).map(([k, v]) => (
                      <div key={k} title={`${k}. ${v}`} className={clsx("h-2 flex-1 rounded-full", Number(k) === cycle.data!.phase ? "bg-brand" : Number(k) < cycle.data!.phase ? "bg-brand/40" : "bg-card-2")} />
                    ))}
                  </div>
                  <div className="font-semibold">Giai đoạn {cycle.data.phase}: {cycle.data.name}</div>
                  <ul className="text-xs text-muted mt-1 list-disc pl-4">
                    {cycle.data.reasons.map((r, i) => <li key={i}>{r}</li>)}
                  </ul>
                </>
              )}
            </Card>
            <Card title="Cảnh báo đảo chiều sớm" subtitle="Dấu hiệu phân phối, suy yếu, rủi ro">
              {reversal.data?.length === 0 && <Empty text="Chưa có cảnh báo đáng kể" />}
              <div className="space-y-2">
                {reversal.data?.map((w, i) => (
                  <div key={i} className="flex gap-2 text-sm">
                    <AlertTriangle size={16} className={clsx("shrink-0 mt-0.5", w.severity === "high" ? "t-down" : w.severity === "medium" ? "t-ref" : "text-muted")} />
                    <div>
                      <div className="font-medium">{w.title}</div>
                      <div className="text-xs text-muted">{w.detail}</div>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </div>
      </div>

      {/* Heatmap */}
      <Card
        title="Bản đồ nhiệt thị trường"
        subtitle="Diện tích theo vốn hóa hoặc giá trị giao dịch · màu theo % thay đổi · bấm vào mã để xem chi tiết"
        right={
          <div className="flex flex-wrap gap-1 items-center">
            <select className="input !w-auto !py-1 text-xs" value={sizeBy} onChange={(e) => setSizeBy(e.target.value as "market_cap" | "value")}>
              <option value="market_cap">Theo vốn hóa</option>
              <option value="value">Theo GTGD</option>
            </select>
            {PERIODS.map(([k, l]) => (
              <button key={k} onClick={() => setPeriod(k)} className={clsx("px-2 py-1 rounded-md text-xs", period === k ? "bg-brand/20 text-brand font-semibold" : "text-muted hover:bg-card-2")}>{l}</button>
            ))}
          </div>
        }
      >
        {heat.isLoading && <div className="skeleton h-[480px]" />}
        {heat.data && <Heatmap sectors={heat.data.sectors} sizeBy={sizeBy} />}
      </Card>

      {/* Hôm nay nên làm gì */}
      <Card title="Hôm nay nên làm gì?" subtitle="Tóm tắt hành động theo trạng thái thị trường và các danh sách Top 10" right={<Link href="/signals" className="btn-ghost !py-1 text-xs">Xem tín hiệu <ArrowRight size={12} /></Link>}>
        {!token && (
          <div className="text-sm text-muted py-4 text-center">
            Đăng nhập để xem bảng tóm tắt cá nhân hóa. <Link href="/login" className="text-brand underline">Đăng nhập</Link> hoặc <Link href="/register" className="text-brand underline">tạo tài khoản</Link>.
          </div>
        )}
        {today.isLoading && <Loading rows={6} />}
        {today.data && (
          <>
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-2 mb-4">
              {today.data.rows.map((r) => (
                <div key={r.label} className="rounded-lg bg-card-2 px-3 py-2">
                  <div className="text-[11px] text-muted">{r.label}</div>
                  <div className="text-sm font-semibold">{r.value}</div>
                  {r.note && <div className="text-[11px] text-muted truncate" title={r.note}>{r.note}</div>}
                </div>
              ))}
            </div>
            <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3">
              {today.data.top_lists.map((tl) => (
                <div key={tl.key} className="rounded-lg border border-border overflow-hidden">
                  <div className="px-3 py-2 text-sm font-semibold bg-card-2">{tl.title}</div>
                  {tl.items.length === 0 && <Empty text="Không có mã phù hợp" />}
                  <table className="table-base [&_td]:py-1 [&_th]:py-1">
                    <thead><tr><th>Mã</th><th className="text-right">Giá</th><th className="text-right">%</th><th className="text-right">AI</th><th>Tín hiệu</th></tr></thead>
                    <tbody>
                      {tl.items.map((it) => (
                        <tr key={it.ticker}>
                          <td><TickerLink ticker={it.ticker} /><div className="text-[10px] text-muted truncate max-w-28">{it.sector}</div></td>
                          <td className="text-right num">{fmt(it.close)}</td>
                          <td className={clsx("text-right num", changeClass(it.change_pct))}>{fmtPct(it.change_pct)}</td>
                          <td className="text-right"><span className="pill num" style={{ background: `color-mix(in oklab, ${GRADE_COLORS[it.grade] ?? scoreColor(it.ai_score)} 20%, transparent)`, color: GRADE_COLORS[it.grade] ?? scoreColor(it.ai_score) }}>{it.grade} {fmt(it.ai_score, 0)}</span></td>
                          <td>{it.signal_type ? <span className="text-xs" style={{ color: SIGNAL_COLORS[it.signal_type] }}>{SIGNAL_LABELS[it.signal_type]}</span> : <span className="text-xs text-muted">–</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
