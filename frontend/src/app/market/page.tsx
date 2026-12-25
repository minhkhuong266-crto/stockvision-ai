"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { AlertTriangle, ArrowRight, Info, Sparkles } from "lucide-react";
import { apiGet, getData, type Envelope } from "@/lib/api";
import { changeClass, fmt, fmtMoney, fmtPct } from "@/lib/format";
import { Badge, Card, DemoBadge, Empty, ErrorBox, Explain, Loading, PageHeader, ScoreBar, StatTile, Tabs } from "@/components/ui";
import { EChart, axisStyle, type EChartsOption } from "@/components/charts/EChart";
import { Gauge } from "@/components/charts/Gauge";
import { useUI } from "@/store/ui";

/* ------------------------------------------------------------------ kiểu dữ liệu (theo backend/app/routers/market.py) */
type Index = { code: string; name: string; value: number; change: number; change_pct: number; volume: number; turnover: number; liquidity_vs_avg20_pct: number | null; sparkline: number[]; intraday: { t: string; c: number }[]; updated_at: string };
type CycleMetrics = { close: number; ma20: number; ma50: number; ma200: number | null; ret20: number; ret60: number; rsi: number; drawdown_from_52w_high: number; distribution_days_25: number; pct_above_ma20: number };
type Cycle = { phase: number; name: string; phases: Record<string, string>; reasons: string[]; metrics: CycleMetrics };
type Scenario = { name: string; prob: number | null; key: "up" | "flat" | "down"; condition: string; range: [number, number]; confirm: string; invalidate: string };
type Reliability = { conf_from: number; conf_to: number; n: number; accuracy: number };
type Horizon = { horizon: number; threshold_pct?: number; calibrated: boolean; scenarios?: Scenario[]; support?: number; resistance?: number; oos?: { samples: number; accuracy: number; baseline_accuracy: number; gain: number; reliability: Reliability[] }; reason: string | null };
type Forecast = { available: boolean; model?: string; horizons?: Horizon[]; note?: string; reason?: string };
type Reversal = { type: string; severity: "high" | "medium" | "info" | string; title: string; detail: string };
type Breadth = { advancers: number; decliners: number; unchanged: number; total: number; pct_above_ma20: number; pct_above_ma50: number; pct_above_ma200: number; new_52w_high: number; new_52w_low: number };
type Health = { current: { score: number; label: string; color: string; components: { key: string; name: string; score: number; weight: number }[]; breadth: Breadth; liquidity_vs_avg20: number; overheated: boolean; date: string }; history: { date: string; score: number }[] };
type Briefing = { session: string; session_name: string; generated_at: string; as_of: string; paragraphs: string[]; facts: Record<string, unknown> };

type TabKey = "trend" | "forecast" | "reversal" | "breadth";
const TABS: { key: TabKey; label: string }[] = [
  { key: "trend", label: "Xu hướng & chu kỳ" },
  { key: "forecast", label: "Dự báo" },
  { key: "reversal", label: "Cảnh báo đảo chiều" },
  { key: "breadth", label: "Độ rộng" },
];
const SESSIONS: [string, string][] = [
  ["", "Tự động theo giờ"], ["truoc_gio_giao_dich", "Trước giờ giao dịch"], ["giua_phien_sang", "Giữa phiên sáng"], ["nghi_trua", "Nghỉ trưa"],
  ["giua_phien_chieu", "Giữa phiên chiều"], ["sau_dong_cua", "Sau khi đóng cửa"], ["cuoi_tuan", "Cuối tuần"],
];
const SEVERITY: Record<string, { label: string; color: string }> = {
  high: { label: "Cao", color: "var(--down)" }, medium: { label: "Trung bình", color: "var(--ref)" }, info: { label: "Thông tin", color: "var(--blue)" }, low: { label: "Thấp", color: "var(--muted)" },
};
const SCENARIO_COLOR: Record<Scenario["key"], string> = { up: "var(--up)", flat: "var(--ref)", down: "var(--down)" };

export default function MarketPage() {
  const theme = useUI((s) => s.theme);
  const [tab, setTab] = useState<TabKey>("trend");
  const [indexCode, setIndexCode] = useState<string>("VNINDEX");
  const [session, setSession] = useState<string>("");
  const [horizon, setHorizon] = useState<number>(1);

  const indices = useQuery({ queryKey: ["indices"], queryFn: () => apiGet<Envelope<Index[]>>("/api/market/indices"), refetchInterval: 60_000 });
  const cycle = useQuery({ queryKey: ["cycle"], queryFn: () => apiGet<Envelope<Cycle>>("/api/market/cycle") });
  const health = useQuery({ queryKey: ["health"], queryFn: () => getData<Health>("/api/market/health") });
  const forecast = useQuery({ queryKey: ["forecast"], queryFn: () => getData<Forecast>("/api/market/forecast"), enabled: tab === "forecast" });
  const reversal = useQuery({ queryKey: ["reversal"], queryFn: () => getData<Reversal[]>("/api/market/reversal") });
  const breadth = useQuery({ queryKey: ["breadth"], queryFn: () => getData<Breadth>("/api/market/breadth"), enabled: tab === "breadth" });
  const briefing = useQuery({ queryKey: ["briefing", session], queryFn: () => getData<Briefing>(`/api/market/briefing${session ? `?session=${session}` : ""}`) });

  const meta = cycle.data?.meta ?? indices.data?.meta;
  const selected = indices.data?.data.find((i) => i.code === indexCode) ?? indices.data?.data[0];
  const axis = useMemo(() => axisStyle(theme), [theme]);

  const indexOption = useMemo<EChartsOption | null>(() => {
    if (!selected) return null;
    const useIntraday = selected.intraday.length > 5;
    const xs = useIntraday ? selected.intraday.map((p) => p.t) : selected.sparkline.map((_, i) => `${i + 1}`);
    const ys = useIntraday ? selected.intraday.map((p) => p.c) : selected.sparkline;
    const color = selected.change >= 0 ? "#00C878" : "#FF4560";
    return {
      grid: { left: 56, right: 12, top: 12, bottom: 24 },
      xAxis: { type: "category", data: xs, ...axis, axisLabel: { ...axis.axisLabel, fontSize: 10 } },
      yAxis: { type: "value", scale: true, ...axis },
      series: [{ type: "line", data: ys, smooth: true, showSymbol: false, lineStyle: { color, width: 2 }, areaStyle: { color: `${color}22` } }],
      tooltip: { trigger: "axis", valueFormatter: (v) => fmt(v as number, 2) },
    };
  }, [selected, axis]);

  return (
    <div className="space-y-4">
      <PageHeader title="Thị trường" desc="Xu hướng, chu kỳ 9 giai đoạn, dự báo kịch bản, cảnh báo đảo chiều và độ rộng thị trường." right={<DemoBadge isDemo={meta?.is_demo} asOf={meta?.as_of} />} />

      {/* Chọn chỉ số */}
      <Card title="Chỉ số" subtitle="Chọn chỉ số để xem diễn biến. Chu kỳ, dự báo và cảnh báo bên dưới được tính trên VN-Index (backend chưa hỗ trợ chỉ số khác).">
        {indices.isLoading && <Loading rows={2} />}
        {indices.error && <ErrorBox error={indices.error} />}
        {indices.data && (
          <>
            <div className="flex flex-wrap gap-1 mb-3">
              {indices.data.data.map((ix) => (
                <button key={ix.code} onClick={() => setIndexCode(ix.code)} className={clsx("px-2.5 py-1 rounded-md text-xs border", indexCode === ix.code ? "border-brand bg-brand/15 text-brand font-semibold" : "border-border text-muted hover:text-text")}>
                  {ix.name} <span className={clsx("num ml-1", changeClass(ix.change))}>{fmtPct(ix.change_pct)}</span>
                </button>
              ))}
            </div>
            {selected && (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                <div className="space-y-2">
                  <div className="flex items-end gap-2">
                    <div className={clsx("text-3xl font-bold num", changeClass(selected.change))}>{fmt(selected.value, 2)}</div>
                    <div className={clsx("text-sm num mb-1", changeClass(selected.change))}>{selected.change > 0 ? "+" : ""}{fmt(selected.change, 2)} ({fmtPct(selected.change_pct)})</div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-lg bg-card-2 px-3 py-2"><div className="text-muted">Giá trị giao dịch</div><div className="font-semibold num">{fmtMoney(selected.turnover)}</div></div>
                    <div className="rounded-lg bg-card-2 px-3 py-2"><div className="text-muted">Thanh khoản so TB20</div><div className={clsx("font-semibold num", changeClass(selected.liquidity_vs_avg20_pct))}>{fmtPct(selected.liquidity_vs_avg20_pct, 1)}</div></div>
                    <div className="rounded-lg bg-card-2 px-3 py-2"><div className="text-muted">Khối lượng</div><div className="font-semibold num">{fmt(selected.volume)}</div></div>
                    <div className="rounded-lg bg-card-2 px-3 py-2"><div className="text-muted">Phiên</div><div className="font-semibold num">{selected.updated_at}</div></div>
                  </div>
                  <Link href={`/chart?ticker=${selected.code}`} className="btn-ghost !py-1 text-xs">Mở biểu đồ kỹ thuật <ArrowRight size={12} /></Link>
                </div>
                <div className="lg:col-span-2">
                  <div className="text-xs text-muted mb-1">{selected.intraday.length > 5 ? "Diễn biến trong phiên gần nhất" : "30 phiên gần nhất"}</div>
                  {indexOption && <EChart option={indexOption} height={180} />}
                </div>
              </div>
            )}
          </>
        )}
      </Card>

      <Tabs tabs={TABS} value={tab} onChange={setTab} />

      {/* ------------------------------------------------------------ Xu hướng & chu kỳ */}
      {tab === "trend" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 space-y-4">
            <Card title="Chu kỳ thị trường – 9 giai đoạn" subtitle="Xác định từ vị trí giá so với MA20/MA50, độ dốc MA, RSI, phiên phân phối và độ rộng">
              {cycle.isLoading && <Loading />}
              {cycle.error && <ErrorBox error={cycle.error} />}
              {cycle.data && (
                <>
                  <div className="grid grid-cols-3 md:grid-cols-9 gap-1 mb-3">
                    {Object.entries(cycle.data.data.phases).map(([k, v]) => {
                      const n = Number(k), cur = cycle.data!.data.phase;
                      return (
                        <div key={k} className={clsx("rounded-md px-1.5 py-2 text-center border", n === cur ? "border-brand bg-brand/15" : n < cur ? "border-border bg-card-2" : "border-border")}>
                          <div className={clsx("text-xs font-bold num", n === cur ? "text-brand" : "text-muted")}>{k}</div>
                          <div className={clsx("text-[10px] leading-tight mt-0.5", n === cur ? "text-text font-medium" : "text-muted")}>{v}</div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="text-base font-semibold">Giai đoạn {cycle.data.data.phase}: <span className="text-brand">{cycle.data.data.name}</span></div>
                  <ul className="text-sm text-muted mt-1 list-disc pl-5 space-y-0.5">
                    {cycle.data.data.reasons.map((r, i) => <li key={i}>{r}</li>)}
                  </ul>
                  <div className="overflow-x-auto mt-3">
                    <table className="table-base [&_td]:py-1.5 [&_th]:py-1.5">
                      <thead><tr><th>Chỉ số VN-Index</th><th className="text-right">Giá trị</th><th>Chỉ số VN-Index</th><th className="text-right">Giá trị</th></tr></thead>
                      <tbody>
                        {(() => {
                          const m = cycle.data.data.metrics;
                          const rows: [string, string, string][] = [
                            ["Đóng cửa", fmt(m.close, 2), ""], ["RSI(14)", fmt(m.rsi, 1), m.rsi > 70 ? "t-ref" : m.rsi < 30 ? "t-down" : ""],
                            ["MA20", fmt(m.ma20, 2), changeClass(m.close - m.ma20)], ["Lợi suất 20 phiên", fmtPct(m.ret20), changeClass(m.ret20)],
                            ["MA50", fmt(m.ma50, 2), changeClass(m.close - m.ma50)], ["Lợi suất 60 phiên", fmtPct(m.ret60), changeClass(m.ret60)],
                            ["MA200", fmt(m.ma200, 2), m.ma200 ? changeClass(m.close - m.ma200) : ""], ["Cách đỉnh 52 tuần", fmtPct(m.drawdown_from_52w_high), changeClass(m.drawdown_from_52w_high)],
                            ["Phiên phân phối / 25 phiên", String(m.distribution_days_25), m.distribution_days_25 >= 4 ? "t-down" : ""], ["% cổ phiếu trên MA20", `${fmt(m.pct_above_ma20, 1)}%`, m.pct_above_ma20 < 40 ? "t-down" : ""],
                          ];
                          const out = [];
                          for (let i = 0; i < rows.length; i += 2) {
                            const a = rows[i], b = rows[i + 1];
                            out.push(
                              <tr key={i}>
                                <td className="text-muted">{a[0]}</td><td className={clsx("text-right num", a[2])}>{a[1]}</td>
                                <td className="text-muted">{b?.[0]}</td><td className={clsx("text-right num", b?.[2])}>{b?.[1]}</td>
                              </tr>,
                            );
                          }
                          return out;
                        })()}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </Card>

            <Card
              title={<span className="inline-flex items-center gap-1.5"><Sparkles size={14} className="text-brand" /> Bản tin AI – {briefing.data?.session_name ?? "..."}</span>}
              subtitle={briefing.data ? `Tạo lúc ${new Date(briefing.data.generated_at).toLocaleTimeString("vi-VN")} · dữ liệu phiên ${briefing.data.as_of}` : undefined}
              right={
                <select className="input !w-auto !py-1 text-xs" value={session} onChange={(e) => setSession(e.target.value)}>
                  {SESSIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              }
            >
              {briefing.isLoading && <Loading />}
              {briefing.error && <ErrorBox error={briefing.error} />}
              {briefing.data && (
                <div className="prose-sv text-sm leading-relaxed">
                  {briefing.data.paragraphs.map((p, i) => <p key={i}>{p}</p>)}
                </div>
              )}
            </Card>
          </div>

          <Card title={<Explain term="Market Health Score">Sức khỏe thị trường</Explain>} subtitle="0–100 và lịch sử 60 phiên" right={health.data && <Badge color={health.data.current.color}>{health.data.current.label}</Badge>}>
            {health.isLoading && <Loading />}
            {health.error && <ErrorBox error={health.error} />}
            {health.data && (
              <>
                <Gauge value={health.data.current.score} label={health.data.current.label} />
                {health.data.current.overheated && <div className="text-xs t-ref mt-1 text-center">Cảnh báo quá nhiệt: điểm cao và RSI trên 75</div>}
                <div className="space-y-1.5 mt-2">
                  {health.data.current.components.map((c) => (
                    <div key={c.key} className="flex items-center gap-2 text-xs">
                      <span className="w-36 text-muted truncate">{c.name} <span className="opacity-60">({c.weight}%)</span></span>
                      <ScoreBar value={c.score} />
                      <span className="w-8 text-right num">{fmt(c.score, 0)}</span>
                    </div>
                  ))}
                </div>
                <EChart
                  height={140}
                  option={{
                    grid: { left: 30, right: 8, top: 8, bottom: 20 },
                    xAxis: { type: "category", data: health.data.history.map((p) => p.date.slice(5)), axisLabel: { fontSize: 9, color: "#94A3B8" }, axisLine: { show: false }, axisTick: { show: false } },
                    yAxis: { type: "value", min: 0, max: 100, splitNumber: 2, axisLabel: { fontSize: 9, color: "#94A3B8" }, splitLine: axis.splitLine },
                    series: [{ type: "line", data: health.data.history.map((p) => p.score), smooth: true, showSymbol: false, lineStyle: { color: "#00D4AA", width: 2 }, areaStyle: { color: "rgba(0,212,170,0.12)" } }],
                    tooltip: { trigger: "axis", valueFormatter: (v) => `${fmt(v as number, 1)} điểm` },
                  }}
                />
              </>
            )}
          </Card>
        </div>
      )}

      {/* ------------------------------------------------------------ Dự báo */}
      {tab === "forecast" && (
        <div className="space-y-4">
          {forecast.isLoading && <Card><Loading rows={6} /></Card>}
          {forecast.error && <ErrorBox error={forecast.error} />}
          {forecast.data && !forecast.data.available && <Card><Empty text={`Dự báo chưa khả dụng: ${forecast.data.reason ?? "không rõ nguyên nhân"}`} /></Card>}
          {forecast.data?.available && forecast.data.horizons && (
            <>
              <div className="rounded-lg border border-border bg-card-2/50 text-sm px-3 py-2 flex gap-2 items-start">
                <Info size={16} className="text-blue mt-0.5 shrink-0" />
                <span><b>Mô hình:</b> {forecast.data.model}. {forecast.data.note}</span>
              </div>

              {/* Bảng tổng hợp kỳ hạn */}
              <Card title="Độ tin cậy theo kỳ hạn" subtitle="Kiểm định walk-forward ngoài mẫu: độ chính xác so với mức cơ sở (đoán lớp phổ biến nhất). Chỉ kỳ hạn vượt cơ sở ≥ 2 điểm mới hiển thị xác suất.">
                <div className="overflow-x-auto">
                  <table className="table-base [&_td]:py-1.5">
                    <thead><tr><th>Kỳ hạn</th><th className="text-right">Ngưỡng ±%</th><th className="text-right">Mẫu ngoài mẫu</th><th className="text-right">Độ chính xác</th><th className="text-right">Cơ sở</th><th className="text-right">Chênh</th><th>Xác suất</th></tr></thead>
                    <tbody>
                      {forecast.data.horizons.map((h) => (
                        <tr key={h.horizon} className={clsx("cursor-pointer", horizon === h.horizon && "bg-brand/10")} onClick={() => setHorizon(h.horizon)}>
                          <td className="font-semibold">{h.horizon} phiên</td>
                          <td className="text-right num">{h.threshold_pct !== undefined ? fmt(h.threshold_pct, 2) : "–"}</td>
                          <td className="text-right num">{h.oos ? fmt(h.oos.samples) : "–"}</td>
                          <td className="text-right num">{h.oos ? `${fmt(h.oos.accuracy * 100, 1)}%` : "–"}</td>
                          <td className="text-right num">{h.oos ? `${fmt(h.oos.baseline_accuracy * 100, 1)}%` : "–"}</td>
                          <td className={clsx("text-right num", h.oos && changeClass(h.oos.gain))}>{h.oos ? fmtPct(h.oos.gain * 100, 1) : "–"}</td>
                          <td>{h.calibrated ? <Badge color="var(--up)">Hiển thị</Badge> : <Badge color="var(--muted)">Ẩn – chưa đủ tin cậy</Badge>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>

              {/* Kịch bản theo kỳ hạn */}
              {(() => {
                const h = forecast.data!.horizons!.find((x) => x.horizon === horizon) ?? forecast.data!.horizons![0];
                if (!h) return null;
                return (
                  <Card
                    title={`Kịch bản ${h.horizon} phiên tới`}
                    subtitle={h.support !== undefined ? `Hỗ trợ ${fmt(h.support, 1)} · Kháng cự ${fmt(h.resistance, 1)} (đáy/đỉnh 20 phiên)` : undefined}
                    right={
                      <div className="flex gap-1">
                        {forecast.data!.horizons!.map((x) => (
                          <button key={x.horizon} onClick={() => setHorizon(x.horizon)} className={clsx("px-2 py-1 rounded-md text-xs", horizon === x.horizon ? "bg-brand/20 text-brand font-semibold" : "text-muted hover:bg-card-2")}>{x.horizon}</button>
                        ))}
                      </div>
                    }
                  >
                    {!h.scenarios && <Empty text={h.reason ?? "Không đủ dữ liệu cho kỳ hạn này"} />}
                    {h.scenarios && (
                      <>
                        {!h.calibrated && (
                          <div className="rounded-lg border border-ref/40 bg-ref/10 text-sm px-3 py-2 mb-3 flex gap-2 items-start">
                            <AlertTriangle size={16} className="text-ref mt-0.5 shrink-0" />
                            <span>
                              <b className="text-ref">Chưa đủ độ tin cậy để hiển thị xác suất</b>
                              {h.oos && <> (độ chính xác ngoài mẫu {fmt(h.oos.accuracy * 100, 1)}% so với cơ sở {fmt(h.oos.baseline_accuracy * 100, 1)}%)</>}. {h.reason}
                            </span>
                          </div>
                        )}
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                          {h.scenarios.map((s) => (
                            <div key={s.key} className="rounded-lg border border-border p-3" style={{ borderTopColor: SCENARIO_COLOR[s.key], borderTopWidth: 3 }}>
                              <div className="flex items-center justify-between">
                                <div className="font-semibold" style={{ color: SCENARIO_COLOR[s.key] }}>{s.name}</div>
                                {h.calibrated && s.prob !== null ? <span className="text-lg font-bold num" style={{ color: SCENARIO_COLOR[s.key] }}>{fmt(s.prob, 1)}%</span> : <span className="text-xs text-muted">Xác suất: ẩn</span>}
                              </div>
                              {h.calibrated && s.prob !== null && <ScoreBar value={s.prob} color={SCENARIO_COLOR[s.key]} height={4} />}
                              <div className="text-xs mt-2"><span className="text-muted">Vùng điểm:</span> <span className="num font-medium">{fmt(s.range[0], 1)} – {fmt(s.range[1], 1)}</span></div>
                              <div className="text-xs mt-1.5"><span className="text-muted">Điều kiện:</span> {s.condition}</div>
                              <div className="text-xs mt-1.5"><span className="t-up">Xác nhận:</span> {s.confirm}</div>
                              <div className="text-xs mt-1.5"><span className="t-down">Vô hiệu:</span> {s.invalidate}</div>
                            </div>
                          ))}
                        </div>
                        {h.oos && h.oos.reliability.length > 0 && (
                          <div className="mt-4">
                            <div className="text-xs text-muted mb-1">Bảng hiệu chỉnh (reliability): độ chính xác thực tế theo mức tự tin của mô hình trên {fmt(h.oos.samples)} mẫu ngoài mẫu</div>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                              <div className="overflow-x-auto">
                                <table className="table-base [&_td]:py-1 [&_th]:py-1">
                                  <thead><tr><th>Mức tự tin</th><th className="text-right">Số mẫu</th><th className="text-right">Độ chính xác</th></tr></thead>
                                  <tbody>
                                    {h.oos.reliability.map((r) => (
                                      <tr key={r.conf_from}><td className="num">{fmt(r.conf_from * 100, 0)}–{fmt(r.conf_to * 100, 0)}%</td><td className="text-right num">{r.n}</td><td className="text-right num">{fmt(r.accuracy * 100, 1)}%</td></tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                              <EChart
                                height={200}
                                option={{
                                  grid: { left: 44, right: 12, top: 12, bottom: 28 },
                                  xAxis: { type: "category", data: h.oos.reliability.map((r) => `${fmt(r.conf_from * 100, 0)}–${fmt(r.conf_to * 100, 0)}%`), ...axis, axisLabel: { ...axis.axisLabel, fontSize: 10 } },
                                  yAxis: { type: "value", min: 0, max: 100, ...axis, axisLabel: { ...axis.axisLabel, formatter: "{value}%" } },
                                  series: [
                                    { type: "bar", name: "Độ chính xác", data: h.oos.reliability.map((r) => Number((r.accuracy * 100).toFixed(1))), itemStyle: { color: "#388BFF", borderRadius: [3, 3, 0, 0] } },
                                    { type: "line", name: "Cơ sở", data: h.oos.reliability.map(() => Number((h.oos!.baseline_accuracy * 100).toFixed(1))), showSymbol: false, lineStyle: { color: "#F5C542", type: "dashed" } },
                                  ],
                                  tooltip: { trigger: "axis", valueFormatter: (v) => `${fmt(v as number, 1)}%` },
                                }}
                              />
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </Card>
                );
              })()}
            </>
          )}
        </div>
      )}

      {/* ------------------------------------------------------------ Cảnh báo đảo chiều */}
      {tab === "reversal" && (
        <Card title="Cảnh báo đảo chiều sớm" subtitle="Phân kỳ giá – khối lượng/RSI/MACD, thanh khoản tăng mà giá đứng, độ rộng xấu, nhóm dẫn dắt suy yếu, phiên phân phối, kéo trụ" right={
          <div className="flex gap-1">
            {Object.entries(SEVERITY).filter(([k]) => k !== "low").map(([k, v]) => <Badge key={k} color={v.color}>{v.label}</Badge>)}
          </div>
        }>
          {reversal.isLoading && <Loading />}
          {reversal.error && <ErrorBox error={reversal.error} />}
          {reversal.data?.length === 0 && <Empty text="Chưa có cảnh báo đáng kể ở phiên hiện tại" />}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {reversal.data?.map((w, i) => {
              const sv = SEVERITY[w.severity] ?? SEVERITY.low;
              return (
                <div key={i} className="rounded-lg border border-border p-3 flex gap-3" style={{ borderLeftColor: sv.color, borderLeftWidth: 3 }}>
                  <AlertTriangle size={18} className="shrink-0 mt-0.5" style={{ color: sv.color }} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap"><span className="font-medium">{w.title}</span><Badge color={sv.color}>{sv.label}</Badge></div>
                    <div className="text-sm text-muted mt-1">{w.detail}</div>
                    <div className="text-[10px] text-muted/70 mt-1 font-mono">{w.type}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* ------------------------------------------------------------ Độ rộng */}
      {tab === "breadth" && (
        <div className="space-y-4">
          {breadth.isLoading && <Card><Loading /></Card>}
          {breadth.error && <ErrorBox error={breadth.error} />}
          {breadth.data && (
            <>
              <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2">
                <StatTile label="Mã tăng" value={fmt(breadth.data.advancers)} valueClass="t-up" sub={`/${breadth.data.total} mã`} />
                <StatTile label="Mã giảm" value={fmt(breadth.data.decliners)} valueClass="t-down" sub={`/${breadth.data.total} mã`} />
                <StatTile label="Đứng giá" value={fmt(breadth.data.unchanged)} valueClass="t-ref" />
                <StatTile label="Đỉnh 52 tuần mới" value={fmt(breadth.data.new_52w_high)} valueClass="t-up" />
                <StatTile label="Đáy 52 tuần mới" value={fmt(breadth.data.new_52w_low)} valueClass="t-down" />
                <StatTile label="Tăng / Giảm" value={breadth.data.decliners ? fmt(breadth.data.advancers / breadth.data.decliners, 2) : "–"} sub="tỷ lệ A/D" />
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <Card title="Tăng – giảm phiên hiện tại" subtitle="Số mã theo chiều biến động (ngưỡng ±0,05%)">
                  <EChart
                    height={220}
                    option={{
                      grid: { left: 60, right: 20, top: 10, bottom: 24 },
                      xAxis: { type: "value", ...axis },
                      yAxis: { type: "category", data: ["Giảm", "Đứng giá", "Tăng"], ...axis },
                      series: [{ type: "bar", data: [
                        { value: breadth.data.decliners, itemStyle: { color: "#FF4560" } },
                        { value: breadth.data.unchanged, itemStyle: { color: "#F5C542" } },
                        { value: breadth.data.advancers, itemStyle: { color: "#00C878" } },
                      ], barWidth: 22, label: { show: true, position: "right", color: "#94A3B8" } }],
                      tooltip: { trigger: "axis", valueFormatter: (v) => `${fmt(v as number)} mã` },
                    }}
                  />
                </Card>
                <Card title="Tỷ lệ cổ phiếu trên đường trung bình" subtitle="MA20 (ngắn hạn), MA50 (trung hạn), MA200 (dài hạn)">
                  <EChart
                    height={220}
                    option={{
                      grid: { left: 40, right: 20, top: 10, bottom: 24 },
                      xAxis: { type: "category", data: ["Trên MA20", "Trên MA50", "Trên MA200"], ...axis },
                      yAxis: { type: "value", min: 0, max: 100, ...axis, axisLabel: { ...axis.axisLabel, formatter: "{value}%" } },
                      series: [{ type: "bar", data: [breadth.data.pct_above_ma20, breadth.data.pct_above_ma50, breadth.data.pct_above_ma200].map((v) => ({ value: Number(v.toFixed(1)), itemStyle: { color: v >= 60 ? "#00C878" : v >= 40 ? "#F5C542" : "#FF4560", borderRadius: [4, 4, 0, 0] } })), barWidth: 48, label: { show: true, position: "top", color: "#94A3B8", formatter: "{c}%" },
                        markLine: { silent: true, symbol: "none", data: [{ yAxis: 50 }], lineStyle: { color: "#94A3B8", type: "dashed" }, label: { show: false } } }],
                      tooltip: { trigger: "axis", valueFormatter: (v) => `${fmt(v as number, 1)}%` },
                    }}
                  />
                </Card>
              </div>
            </>
          )}
          <Card title="Lịch sử sức khỏe thị trường" subtitle="Điểm 0–100 theo phiên (độ rộng là thành phần 20%). Lịch sử tăng/giảm và % trên MA theo từng phiên chưa được backend cung cấp.">
            {health.isLoading && <Loading />}
            {health.data && (
              <EChart
                height={260}
                option={{
                  grid: { left: 40, right: 16, top: 16, bottom: 28 },
                  xAxis: { type: "category", data: health.data.history.map((p) => p.date), ...axis, axisLabel: { ...axis.axisLabel, fontSize: 10 } },
                  yAxis: { type: "value", min: 0, max: 100, ...axis },
                  visualMap: { show: false, pieces: [{ lte: 20, color: "#8B0000" }, { gt: 20, lte: 40, color: "#FF4560" }, { gt: 40, lte: 55, color: "#F5C542" }, { gt: 55, lte: 70, color: "#7FDDB0" }, { gt: 70, lte: 85, color: "#00C878" }, { gt: 85, color: "#00835A" }] },
                  series: [{ type: "line", data: health.data.history.map((p) => p.score), smooth: true, showSymbol: false, lineStyle: { width: 2 }, areaStyle: { opacity: 0.08 },
                    markLine: { silent: true, symbol: "none", data: [{ yAxis: 41, label: { formatter: "Trung tính", position: "insideEndTop", color: "#94A3B8" } }, { yAxis: 71, label: { formatter: "Tăng trưởng mạnh", position: "insideEndTop", color: "#94A3B8" } }], lineStyle: { color: "#94A3B8", type: "dashed", opacity: 0.6 } } }],
                  tooltip: { trigger: "axis", valueFormatter: (v) => `${fmt(v as number, 1)} điểm` },
                }}
              />
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
