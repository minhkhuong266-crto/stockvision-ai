"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import type { ECElementEvent, SeriesOption } from "echarts";
import { ArrowRight, Check, Pause, Play, SkipBack, SkipForward, X } from "lucide-react";
import { apiGet, getData, type Envelope } from "@/lib/api";
import { changeClass, fmt, fmtDate, fmtMoney, fmtPct, QUADRANT_COLORS, QUADRANT_LABELS, scoreColor, SIGNAL_COLORS, SIGNAL_LABELS, GRADE_COLORS } from "@/lib/format";
import { Badge, Card, DataTable, DemoBadge, Empty, ErrorBox, Explain, Loading, PageHeader, ScoreBar, ScorePill, StatTile, TickerLink, type Column } from "@/components/ui";
import { EChart, axisStyle, type EChartsOption } from "@/components/charts/EChart";
import { useUI } from "@/store/ui";

/* ------------------------------------------------------------------ kiểu dữ liệu (backend/app/routers/sectors.py, analysis/sectors.py) */
type Sector = {
  sector: string; n: number; ret5: number; ret20: number; ret60: number; rs20: number; rs60: number; above_ma20: number; above_ma50: number;
  val_change: number; value_share: number; share_change: number; foreign_net_10d: number; trend_up: boolean; ma20_slope: number; breakout_count: number;
  consolidating: number; avg_rsi: number; score: number; flow: string; trend: string; phase: string; rank: number;
};
type TrailPoint = { date: string; x: number; y: number };
type RrgItem = { sector: string; x: number; y: number; quadrant: string; trail: TrailPoint[]; n: number };
type Rrg = { benchmark: string; items: RrgItem[]; quadrants: Record<string, string> };
type Wave = { sector: string; score: number; phase: string; criteria_met: number; criteria: Record<string, boolean>; watch: string[]; explanation: string };
type Member = {
  ticker: string; name: string; close: number; change_pct: number; volume: number; value: number; market_cap: number; ai_score: number; grade: string; rs20: number; rs60: number;
  vol_ratio: number; radar_score: number; smart_money_score: number; smart_money_state: string; signal_type: string | null; pe: number | null; roe: number | null; above_ma20: boolean; above_ma50: boolean; consolidation_days: number;
};
type SectorDetail = { sector: Sector; members: Member[]; history: { date: string; close: number; value: number }[] };

const CRITERIA_LABELS: Record<string, string> = {
  tich_luy_dai: "Tích lũy đủ dài", thanh_khoan_tang: "Thanh khoản tăng", suc_manh_tuong_doi_cai_thien: "Sức mạnh tương đối cải thiện", nhieu_ma_vuot_nen: "Nhiều mã vượt nền",
  co_phieu_dan_dat_tich_cuc: "Cổ phiếu dẫn dắt tích cực", ty_trong_gtgd_tang: "Tỷ trọng GTGD tăng", ho_tro_vi_mo: "Có tin tức/vĩ mô hỗ trợ",
};
const PHASE_COLORS: Record<string, string> = { "Tăng tốc": "#00835A", "Dẫn dắt": "var(--up)", "Vượt nền": "var(--brand)", "Khởi động": "var(--blue)", "Tích lũy": "var(--ref)", "Đi ngang": "var(--muted)", "Suy yếu": "var(--down)" };
const QUADRANT_HEX: Record<string, string> = { Leading: "#00C878", Weakening: "#F5C542", Lagging: "#FF4560", Improving: "#388BFF" };
const TRAIL_LEN = 6;

function quadrantOf(x: number, y: number): string {
  if (x >= 100 && y >= 100) return "Leading";
  if (x >= 100) return "Weakening";
  if (y < 100) return "Lagging";
  return "Improving";
}

export default function SectorsPage() {
  return (
    <Suspense fallback={<div className="space-y-4"><PageHeader title="Sóng ngành" /><Card><Loading rows={6} /></Card></div>}>
      <SectorsInner />
    </Suspense>
  );
}

function SectorsInner() {
  const theme = useUI((s) => s.theme);
  const router = useRouter();
  const params = useSearchParams();
  const selectedSector = params.get("sector");
  const axis = useMemo(() => axisStyle(theme), [theme]);

  const sectors = useQuery({ queryKey: ["sectors"], queryFn: () => apiGet<Envelope<Sector[]>>("/api/sectors") });
  const rrg = useQuery({ queryKey: ["rrg"], queryFn: () => getData<Rrg>("/api/sectors/rrg") });
  const waves = useQuery({ queryKey: ["waves"], queryFn: () => getData<Wave[]>("/api/sectors/waves") });
  const detail = useQuery({ queryKey: ["sector", selectedSector], queryFn: () => getData<SectorDetail>(`/api/sectors/${encodeURIComponent(selectedSector!)}`), enabled: !!selectedSector });
  const meta = sectors.data?.meta;

  const openSector = useCallback((name: string | null) => router.push(name ? `/sectors?sector=${encodeURIComponent(name)}` : "/sectors", { scroll: false }), [router]);

  /* ---------------------------------------------------------------- RRG: lịch sử + hoạt hình */
  const dates = useMemo(() => {
    const set = new Set<string>();
    rrg.data?.items.forEach((it) => it.trail.forEach((p) => set.add(p.date)));
    return [...set].sort();
  }, [rrg.data]);
  const [step, setStep] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const curStep = step ?? Math.max(0, dates.length - 1);
  useEffect(() => {
    if (!playing || dates.length === 0) return;
    const id = setInterval(() => setStep((s) => {
      const cur = s ?? dates.length - 1;
      if (cur >= dates.length - 1) { setPlaying(false); return dates.length - 1; }
      return cur + 1;
    }), 700);
    return () => clearInterval(id);
  }, [playing, dates.length]);

  const bounds = useMemo(() => {
    let xmin = 90, xmax = 110, ymin = 90, ymax = 110;
    rrg.data?.items.forEach((it) => it.trail.forEach((p) => { xmin = Math.min(xmin, p.x); xmax = Math.max(xmax, p.x); ymin = Math.min(ymin, p.y); ymax = Math.max(ymax, p.y); }));
    const px = (xmax - xmin) * 0.08, py = (ymax - ymin) * 0.08;
    return { xmin: Math.floor(xmin - px), xmax: Math.ceil(xmax + px), ymin: Math.floor(ymin - py), ymax: Math.ceil(ymax + py) };
  }, [rrg.data]);

  const rrgOption = useMemo<EChartsOption | null>(() => {
    if (!rrg.data || dates.length === 0) return null;
    const curDate = dates[curStep];
    const points: { name: string; value: [number, number]; itemStyle: { color: string }; quadrant: string; n: number }[] = [];
    // Luôn giữ đủ số series (một đường vệt cho mỗi ngành) để chế độ merge của ECharts hoạt hình mượt khi đổi mốc thời gian.
    const series: SeriesOption[] = [];
    rrg.data.items.forEach((it) => {
      const upto = it.trail.filter((p) => p.date <= curDate);
      const cur = upto[upto.length - 1];
      const q = cur ? quadrantOf(cur.x, cur.y) : it.quadrant;
      if (cur) points.push({ name: it.sector, value: [cur.x, cur.y], itemStyle: { color: QUADRANT_HEX[q] }, quadrant: q, n: it.n });
      const seg = upto.slice(-TRAIL_LEN);
      series.push({ type: "line", id: `trail-${it.sector}`, name: it.sector, data: seg.map((p) => [p.x, p.y]), showSymbol: true, symbolSize: 3, lineStyle: { color: QUADRANT_HEX[q], width: 1, opacity: 0.45 }, itemStyle: { color: QUADRANT_HEX[q], opacity: 0.6 }, silent: true, z: 1, tooltip: { show: false } });
    });
    series.push({
      type: "scatter", id: "points", name: "Ngành", data: points, symbolSize: 14, z: 3,
      label: { show: true, position: "right", formatter: "{b}", fontSize: 10, color: theme === "dark" ? "#E2E8F0" : "#0F172A" },
      emphasis: { focus: "self", scale: 1.4 },
      markLine: { silent: true, symbol: "none", lineStyle: { color: "#94A3B8", type: "dashed" }, label: { show: false }, data: [{ xAxis: 100 }, { yAxis: 100 }] },
      markArea: {
        silent: true, label: { show: true, position: "inside", color: "#94A3B8", fontSize: 12, fontWeight: "bold", opacity: 0.6 },
        data: [
          [{ name: "Dẫn dắt", xAxis: 100, yAxis: 100, itemStyle: { color: "rgba(0,200,120,0.07)" } }, { xAxis: bounds.xmax, yAxis: bounds.ymax }],
          [{ name: "Suy yếu", xAxis: 100, yAxis: bounds.ymin, itemStyle: { color: "rgba(245,197,66,0.07)" } }, { xAxis: bounds.xmax, yAxis: 100 }],
          [{ name: "Tụt hậu", xAxis: bounds.xmin, yAxis: bounds.ymin, itemStyle: { color: "rgba(255,69,96,0.07)" } }, { xAxis: 100, yAxis: 100 }],
          [{ name: "Cải thiện", xAxis: bounds.xmin, yAxis: 100, itemStyle: { color: "rgba(56,139,255,0.07)" } }, { xAxis: 100, yAxis: bounds.ymax }],
        ],
      },
    });
    return {
      grid: { left: 48, right: 24, top: 16, bottom: 40 },
      xAxis: { type: "value", name: "RS-Ratio (sức mạnh tương đối)", nameLocation: "middle", nameGap: 26, min: bounds.xmin, max: bounds.xmax, ...axis, nameTextStyle: { color: "#94A3B8", fontSize: 11 } },
      yAxis: { type: "value", name: "RS-Momentum (động lượng)", nameLocation: "middle", nameGap: 34, min: bounds.ymin, max: bounds.ymax, ...axis, nameTextStyle: { color: "#94A3B8", fontSize: 11 } },
      series,
      tooltip: {
        trigger: "item",
        formatter: (p) => {
          const d = (Array.isArray(p) ? p[0] : p) as unknown as { name: string; value: [number, number]; data?: { quadrant: string; n: number } };
          const q = d.data?.quadrant ?? quadrantOf(d.value[0], d.value[1]);
          return `<b>${d.name}</b> (${d.data?.n ?? "–"} mã)<br/>Vùng: <span style="color:${QUADRANT_HEX[q]}">${QUADRANT_LABELS[q]}</span><br/>RS-Ratio: ${fmt(d.value[0], 2)}<br/>RS-Momentum: ${fmt(d.value[1], 2)}<br/><span style="opacity:.7">Bấm để xem chi tiết ngành</span>`;
        },
      },
      animationDurationUpdate: 500,
      animationEasingUpdate: "cubicOut",
    };
  }, [rrg.data, dates, curStep, bounds, axis, theme]);

  const onRrgClick = useCallback((e: ECElementEvent) => {
    if (e.seriesType === "scatter" && typeof e.name === "string" && e.name) openSector(e.name);
  }, [openSector]);

  const quadrantCounts = useMemo(() => {
    const c: Record<string, string[]> = { Leading: [], Weakening: [], Lagging: [], Improving: [] };
    rrg.data?.items.forEach((it) => c[it.quadrant]?.push(it.sector));
    return c;
  }, [rrg.data]);

  /* ---------------------------------------------------------------- bảng xếp hạng */
  const rankCols: Column<Sector>[] = [
    { key: "rank", label: "#", align: "right", render: (r) => <span className="text-muted num">{r.rank}</span> },
    { key: "sector", label: "Ngành", render: (r) => <span className={clsx("font-semibold", r.sector === selectedSector ? "text-brand" : "")}>{r.sector}<span className="text-muted font-normal text-xs ml-1">({r.n})</span></span> },
    { key: "score", label: "Điểm", align: "right", render: (r) => <div className="flex items-center gap-2 justify-end"><div className="w-16"><ScoreBar value={r.score} /></div><span className="num font-semibold w-6" style={{ color: scoreColor(r.score) }}>{fmt(r.score, 0)}</span></div> },
    { key: "phase", label: "Giai đoạn", render: (r) => <Badge color={PHASE_COLORS[r.phase] ?? "var(--muted)"}>{r.phase}</Badge> },
    { key: "rs20", label: "RS 20p", align: "right", render: (r) => <span className={changeClass(r.rs20)}>{fmtPct(r.rs20)}</span> },
    { key: "rs60", label: "RS 60p", align: "right", render: (r) => <span className={changeClass(r.rs60)}>{fmtPct(r.rs60)}</span> },
    { key: "ret20", label: "1 tháng", align: "right", render: (r) => <span className={changeClass(r.ret20)}>{fmtPct(r.ret20)}</span> },
    { key: "above_ma20", label: "% trên MA20", align: "right", render: (r) => `${fmt(r.above_ma20, 0)}%` },
    { key: "breakout_count", label: "Mã vượt nền", align: "right" },
    { key: "consolidating", label: "Mã tích lũy", align: "right" },
    { key: "avg_rsi", label: "RSI TB", align: "right", render: (r) => <span className={r.avg_rsi > 70 ? "t-ref" : r.avg_rsi < 30 ? "t-down" : ""}>{fmt(r.avg_rsi, 0)}</span> },
  ];

  const memberCols: Column<Member>[] = [
    { key: "ticker", label: "Mã", render: (r) => <div><TickerLink ticker={r.ticker} /><div className="text-[10px] text-muted truncate max-w-36">{r.name}</div></div> },
    { key: "close", label: "Giá", align: "right", render: (r) => <span className={changeClass(r.change_pct)}>{fmt(r.close)}</span> },
    { key: "change_pct", label: "%", align: "right", render: (r) => <span className={changeClass(r.change_pct)}>{fmtPct(r.change_pct)}</span> },
    { key: "ai_score", label: <Explain term="Điểm AI">Điểm AI</Explain>, align: "right", render: (r) => <span className="pill num" style={{ background: `color-mix(in oklab, ${GRADE_COLORS[r.grade] ?? scoreColor(r.ai_score)} 20%, transparent)`, color: GRADE_COLORS[r.grade] ?? scoreColor(r.ai_score) }}>{r.grade} {fmt(r.ai_score, 0)}</span> },
    { key: "signal_type", label: "Tín hiệu", render: (r) => r.signal_type ? <span className="text-xs" style={{ color: SIGNAL_COLORS[r.signal_type] }}>{SIGNAL_LABELS[r.signal_type] ?? r.signal_type}</span> : <span className="text-xs text-muted">–</span> },
    { key: "rs20", label: "RS 20p", align: "right", render: (r) => <span className={changeClass(r.rs20)}>{fmtPct(r.rs20)}</span> },
    { key: "rs60", label: "RS 60p", align: "right", render: (r) => <span className={changeClass(r.rs60)}>{fmtPct(r.rs60)}</span> },
    { key: "radar_score", label: <Explain term="Radar">Radar</Explain>, align: "right", render: (r) => <ScorePill score={r.radar_score} /> },
    { key: "smart_money_score", label: "Smart Money", align: "right", render: (r) => <span><span className="num font-semibold" style={{ color: scoreColor(r.smart_money_score) }}>{fmt(r.smart_money_score, 0)}</span><span className="text-[10px] text-muted ml-1">{r.smart_money_state}</span></span> },
    { key: "vol_ratio", label: "KL/TB20", align: "right", render: (r) => `${fmt(r.vol_ratio, 2)}x` },
    { key: "pe", label: "P/E", align: "right", render: (r) => fmt(r.pe, 1) },
    { key: "roe", label: "ROE", align: "right", render: (r) => r.roe === null ? "–" : `${fmt(r.roe, 1)}%` },
    { key: "market_cap", label: "Vốn hóa", align: "right", render: (r) => fmtMoney(r.market_cap) },
    { key: "consolidation_days", label: "Phiên tích lũy", align: "right" },
  ];

  const historyOption = useMemo<EChartsOption | null>(() => {
    if (!detail.data) return null;
    const h = detail.data.history;
    return {
      grid: { left: 48, right: 56, top: 16, bottom: 28 },
      xAxis: { type: "category", data: h.map((p) => p.date), ...axis, axisLabel: { ...axis.axisLabel, fontSize: 10 } },
      yAxis: [{ type: "value", scale: true, name: "Chỉ số ngành", nameTextStyle: { color: "#94A3B8", fontSize: 10 }, ...axis }, { type: "value", name: "GTGD", nameTextStyle: { color: "#94A3B8", fontSize: 10 }, ...axis, splitLine: { show: false }, axisLabel: { ...axis.axisLabel, formatter: (v: number) => fmtMoney(v) } }],
      series: [
        { type: "bar", name: "Giá trị giao dịch", yAxisIndex: 1, data: h.map((p) => p.value), itemStyle: { color: "rgba(56,139,255,0.35)" } },
        { type: "line", name: "Chỉ số ngành (gốc = 100)", data: h.map((p) => p.close), showSymbol: false, smooth: true, lineStyle: { color: "#00D4AA", width: 2 } },
      ],
      tooltip: { trigger: "axis", formatter: (p) => {
        const arr = Array.isArray(p) ? p : [p];
        const d = arr[0] as { axisValue?: string };
        return `<b>${fmtDate(d.axisValue)}</b><br/>` + arr.map((x) => { const it = x as { seriesName?: string; value?: number; seriesType?: string }; return `${it.seriesName}: ${it.seriesType === "bar" ? fmtMoney(it.value) : fmt(it.value, 2)}`; }).join("<br/>");
      } },
      dataZoom: [{ type: "inside" }],
    };
  }, [detail.data, axis]);

  return (
    <div className="space-y-4">
      <PageHeader title="Sóng ngành" desc="Luân chuyển dòng tiền giữa các ngành (RRG), ngành chuẩn bị nổi sóng theo 7 tiêu chí và xếp hạng sức mạnh ngành." right={<DemoBadge isDemo={meta?.is_demo} asOf={meta?.as_of} />} />

      {/* ------------------------------------------------------------ chi tiết ngành */}
      {selectedSector && (
        <Card
          title={<span>Ngành: <span className="text-brand">{selectedSector}</span></span>}
          subtitle={detail.data ? `${detail.data.sector.n} cổ phiếu · hạng ${detail.data.sector.rank} · giai đoạn ${detail.data.sector.phase}` : undefined}
          right={<button className="btn-ghost !py-1 text-xs" onClick={() => openSector(null)}><X size={12} /> Đóng</button>}
        >
          {detail.isLoading && <Loading rows={6} />}
          {detail.error && <ErrorBox error={detail.error} />}
          {detail.data && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-2">
                <StatTile label="Điểm sức mạnh" value={fmt(detail.data.sector.score, 0)} color={scoreColor(detail.data.sector.score)} />
                <StatTile label="Dòng tiền" value={detail.data.sector.flow} sub={`Xu hướng: ${detail.data.sector.trend}`} />
                <StatTile label="1 tuần" value={fmtPct(detail.data.sector.ret5)} valueClass={changeClass(detail.data.sector.ret5)} />
                <StatTile label="1 tháng" value={fmtPct(detail.data.sector.ret20)} valueClass={changeClass(detail.data.sector.ret20)} sub={`RS20 ${fmtPct(detail.data.sector.rs20)}`} />
                <StatTile label="3 tháng" value={fmtPct(detail.data.sector.ret60)} valueClass={changeClass(detail.data.sector.ret60)} sub={`RS60 ${fmtPct(detail.data.sector.rs60)}`} />
                <StatTile label="Khối ngoại 10p" value={fmtMoney(detail.data.sector.foreign_net_10d)} valueClass={changeClass(detail.data.sector.foreign_net_10d)} />
                <StatTile label="GTGD vs 20p trước" value={fmtPct(detail.data.sector.val_change, 1)} valueClass={changeClass(detail.data.sector.val_change)} sub={`Tỷ trọng ${fmt(detail.data.sector.value_share, 1)}%`} />
                <StatTile label="Trên MA20 / MA50" value={`${fmt(detail.data.sector.above_ma20, 0)}% / ${fmt(detail.data.sector.above_ma50, 0)}%`} sub={`RSI TB ${fmt(detail.data.sector.avg_rsi, 0)}`} />
              </div>
              {historyOption && <EChart option={historyOption} height={220} />}
              <DataTable rows={detail.data.members} columns={memberCols} rowKey={(r) => r.ticker} defaultSort="ai_score" compact pageSize={30} />
            </div>
          )}
        </Card>
      )}

      {/* ------------------------------------------------------------ RRG */}
      <Card
        title={<Explain term="RRG">Bản đồ luân chuyển ngành (RRG)</Explain>}
        subtitle={rrg.data ? `So với ${rrg.data.benchmark} · trục ngang: sức mạnh tương đối, trục dọc: động lượng · vệt = ${TRAIL_LEN} tuần gần nhất · bấm vào điểm để xem chi tiết ngành` : undefined}
        right={
          <div className="flex gap-1 flex-wrap">
            {Object.entries(QUADRANT_LABELS).map(([k, v]) => <Badge key={k} color={QUADRANT_COLORS[k]}>{v} ({quadrantCounts[k]?.length ?? 0})</Badge>)}
          </div>
        }
      >
        {rrg.isLoading && <div className="skeleton h-[520px]" />}
        {rrg.error && <ErrorBox error={rrg.error} />}
        {rrgOption && (
          <>
            <EChart option={rrgOption} height={520} onClick={onRrgClick} notMerge={false} />
            <div className="flex flex-wrap items-center gap-2 mt-2">
              <button className="btn-ghost !px-2 !py-1" onClick={() => { setPlaying(false); setStep(0); }} aria-label="Về đầu"><SkipBack size={14} /></button>
              <button className="btn-primary !px-2 !py-1" onClick={() => { if (curStep >= dates.length - 1 && !playing) setStep(0); setPlaying((p) => !p); }} aria-label={playing ? "Tạm dừng" : "Phát"}>{playing ? <Pause size={14} /> : <Play size={14} />}</button>
              <button className="btn-ghost !px-2 !py-1" onClick={() => { setPlaying(false); setStep(dates.length - 1); }} aria-label="Về cuối"><SkipForward size={14} /></button>
              <input type="range" min={0} max={Math.max(0, dates.length - 1)} value={curStep} onChange={(e) => { setPlaying(false); setStep(Number(e.target.value)); }} className="flex-1 min-w-40 accent-[var(--brand)]" aria-label="Mốc thời gian" />
              <span className="text-xs num text-muted w-28 text-right">{fmtDate(dates[curStep])} ({curStep + 1}/{dates.length})</span>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mt-3 text-xs">
              {(["Leading", "Weakening", "Lagging", "Improving"] as const).map((q) => (
                <div key={q} className="rounded-lg bg-card-2 p-2">
                  <div className="font-semibold mb-1" style={{ color: QUADRANT_COLORS[q] }}>{QUADRANT_LABELS[q]}</div>
                  <div className="text-muted leading-relaxed">{quadrantCounts[q].length ? quadrantCounts[q].map((s) => <button key={s} className="hover:text-brand hover:underline mr-1" onClick={() => openSector(s)}>{s}</button>) : "–"}</div>
                </div>
              ))}
            </div>
          </>
        )}
      </Card>

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-4">
        {/* ------------------------------------------------------------ Ngành chuẩn bị nổi sóng */}
        <Card className="xl:col-span-2" title="Ngành chuẩn bị nổi sóng" subtitle="Đạt ≥ 4/7 tiêu chí và chưa ở giai đoạn Tăng tốc/Dẫn dắt">
          {waves.isLoading && <Loading rows={6} />}
          {waves.error && <ErrorBox error={waves.error} />}
          {waves.data?.length === 0 && <Empty text="Chưa có ngành nào đạt đủ tiêu chí" />}
          <div className="space-y-3">
            {waves.data?.map((w) => (
              <div key={w.sector} className="rounded-lg border border-border p-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <button className="font-semibold text-brand hover:underline" onClick={() => openSector(w.sector)}>{w.sector}</button>
                  <div className="flex items-center gap-2"><Badge color={PHASE_COLORS[w.phase] ?? "var(--muted)"}>{w.phase}</Badge><ScorePill score={w.score} /><span className="text-xs num font-semibold">{w.criteria_met}/7</span></div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1 mt-2">
                  {Object.entries(w.criteria).map(([k, v]) => (
                    <div key={k} className={clsx("flex items-center gap-1.5 text-xs", v ? "text-text" : "text-muted line-through opacity-60")}>
                      <span className={clsx("inline-flex items-center justify-center w-4 h-4 rounded-full shrink-0", v ? "bg-up/20 text-up" : "bg-card-2")}>{v ? <Check size={11} /> : <X size={11} />}</span>
                      {CRITERIA_LABELS[k] ?? k}
                    </div>
                  ))}
                </div>
                {w.watch.length > 0 && <div className="text-xs text-muted mt-2">Theo dõi: {w.watch.map((t) => <TickerLink key={t} ticker={t} className="mr-1.5" />)}</div>}
              </div>
            ))}
          </div>
        </Card>

        {/* ------------------------------------------------------------ Xếp hạng */}
        <Card className="xl:col-span-3" title="Xếp hạng sức mạnh ngành" subtitle="Điểm 0–100 theo thứ hạng phần trăm của RS20, RS60, % mã trên MA, thay đổi GTGD, tỷ trọng, độ dốc MA20, khối ngoại · bấm dòng để xem chi tiết" right={<Link href="/flow" className="btn-ghost !py-1 text-xs">Dòng tiền <ArrowRight size={12} /></Link>}>
          {sectors.isLoading && <Loading rows={8} />}
          {sectors.error && <ErrorBox error={sectors.error} />}
          {sectors.data && <DataTable rows={sectors.data.data} columns={rankCols} rowKey={(r) => r.sector} defaultSort="score" compact pageSize={30} onRowClick={(r) => openSector(r.sector)} />}
        </Card>
      </div>
    </div>
  );
}
