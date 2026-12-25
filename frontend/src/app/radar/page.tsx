"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { AlertTriangle, ArrowRight, Info, X } from "lucide-react";
import { apiGet, getData, type Envelope } from "@/lib/api";
import { changeClass, fmt, fmtMoney, fmtPct, scoreColor, SIGNAL_COLORS, SIGNAL_LABELS, GRADE_COLORS } from "@/lib/format";
import { Badge, Card, DataTable, DemoBadge, Empty, ErrorBox, Explain, Loading, PageHeader, ScoreBar, ScorePill, StatTile, TickerLink, type Column } from "@/components/ui";
import { EChart, axisStyle, type EChartsOption } from "@/components/charts/EChart";
import { useUI } from "@/store/ui";
import { stockHref } from "@/lib/routes";

/* ------------------------------------------------------------------ kiểu dữ liệu (backend/app/routers/signals.py:/radar, analysis/radar.py) */
type Component = { key: string; name: string; points: number };
type Trap = { ticker: string; type: string; severity: "high" | "medium" | "info" | string; title: string; evidence: string; note: string };
type RadarItem = {
  ticker: string; name: string; sector: string; exchange: string; close: number; ref: number; ceiling: number; floor: number; change: number; change_pct: number; volume: number; value: number; market_cap: number;
  ai_score: number; grade: string; radar_score: number; smart_money_score: number; smart_money_state: string; signal_type: string | null; signal_age: number | null; rs20: number; pe: number | null; pb: number | null; roe: number | null;
  vol_ratio: number; foreign_net_5d: number; sector_score: number; above_ma20: boolean; above_ma50: boolean; rsi: number; consolidation_days: number; range20: number; cmf: number; dist_to_resistance: number | null; bb_width_pct: number;
  radar_label: string; components: Component[]; traps: Omit<Trap, "ticker">[];
};
type Band = { range: string; label: string };
type Radar = { items: RadarItem[]; bands: Band[]; traps: Trap[]; distribution: Record<string, number> };
type Stock = { ticker: string; name: string; sector: string; close: number; change_pct: number; smart_money_score: number; smart_money_state: string; radar_score: number; signal_type: string | null; vol_ratio: number; foreign_net_5d: number };

/** Điểm tối đa từng thành phần theo analysis/radar.py (dùng để vẽ thanh tỷ lệ). */
const COMPONENT_MAX: Record<string, number> = {
  thoi_gian_tich_luy: 12, do_chat_nen: 12, co_hep_bien_dong: 10, cai_thien_dong_tien: 14, can_kiet_khi_dieu_chinh: 10, suc_manh_tuong_doi: 12, suc_manh_nganh: 10, khoang_cach_khang_cu: 8, chat_luong_doanh_nghiep: 10,
};
const COMPONENT_HINT: Record<string, string> = {
  thoi_gian_tich_luy: "Số phiên tích lũy (5→40 phiên)", do_chat_nen: "Biên độ 20 phiên càng hẹp càng cao", co_hep_bien_dong: "ATR hiện tại so với 20 phiên trước", cai_thien_dong_tien: "CMF và độ dốc OBV",
  can_kiet_khi_dieu_chinh: "KL phiên giảm thấp hơn KL phiên tăng", suc_manh_tuong_doi: "RS 20 và 60 phiên so VN-Index", suc_manh_nganh: "Điểm sức mạnh ngành", khoang_cach_khang_cu: "Giá càng gần kháng cự càng cao", chat_luong_doanh_nghiep: "Điểm chất lượng cơ bản",
};
const BAND_COLORS = ["#8B0000", "var(--ref)", "#7FDDB0", "var(--up)", "#00835A"];
const SEVERITY: Record<string, { label: string; color: string }> = { high: { label: "Cao", color: "var(--down)" }, medium: { label: "Trung bình", color: "var(--ref)" }, info: { label: "Thông tin", color: "var(--blue)" } };
const TRAP_TYPE_LABELS: Record<string, string> = {
  bull_trap: "Bẫy tăng giá", false_breakout_low_volume: "Phá vỡ giả", bear_trap: "Bẫy giảm giá", price_up_flow_down: "Giá tăng, tiền yếu", late_session_push: "Kéo giá cuối phiên", abnormal_move: "Biến động bất thường", overheated: "Tăng nóng",
};
const SMART_STATE_COLORS: Record<string, string> = {
  "Dòng tiền tăng tốc": "var(--up)", "Có dấu hiệu tích lũy": "var(--brand)", "Có dấu hiệu hấp thụ lực bán": "var(--blue)", "Trung tính": "var(--muted)", "Có dấu hiệu phân phối": "var(--ref)", "Dòng tiền suy yếu": "var(--down)",
};

function bandIndex(bands: Band[], label: string) {
  return bands.findIndex((b) => b.label === label);
}
function bandColor(bands: Band[], label: string) {
  const i = bandIndex(bands, label);
  return BAND_COLORS[i] ?? "var(--muted)";
}

export default function RadarPage() {
  const theme = useUI((s) => s.theme);
  const axis = useMemo(() => axisStyle(theme), [theme]);
  const [band, setBand] = useState<string>("");
  const [sector, setSector] = useState<string>("");
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<string | null>(null);

  const radar = useQuery({ queryKey: ["radar", "all"], queryFn: () => apiGet<Envelope<Radar>>("/api/radar?min_score=0&limit=500") });
  const smart = useQuery({ queryKey: ["stocks", "smart_money", 15], queryFn: () => getData<Stock[]>("/api/stocks?sort=smart_money_score&desc=true&limit=15") });
  const meta = radar.data?.meta;
  const data = radar.data?.data;

  const sectors = useMemo(() => [...new Set((data?.items ?? []).map((i) => i.sector))].sort(), [data]);
  const filtered = useMemo(() => {
    let rows = data?.items ?? [];
    if (band) rows = rows.filter((r) => r.radar_label === band);
    if (sector) rows = rows.filter((r) => r.sector === sector);
    if (q.trim()) { const qq = q.trim().toUpperCase(); rows = rows.filter((r) => r.ticker.includes(qq) || r.name.toUpperCase().includes(qq)); }
    return rows;
  }, [data, band, sector, q]);
  const detail = useMemo(() => data?.items.find((i) => i.ticker === selected) ?? null, [data, selected]);

  const distOption = useMemo<EChartsOption | null>(() => {
    if (!data) return null;
    const labels = data.bands.map((b) => b.label);
    return {
      grid: { left: 8, right: 8, top: 8, bottom: 40, containLabel: true },
      xAxis: { type: "category", data: data.bands.map((b) => `${b.range}\n${b.label}`), ...axis, axisLabel: { ...axis.axisLabel, fontSize: 10, interval: 0 } },
      yAxis: { type: "value", ...axis, minInterval: 1 },
      series: [{ type: "bar", data: labels.map((l, i) => ({ value: data.distribution[l] ?? 0, itemStyle: { color: BAND_COLORS[i].startsWith("var") ? ({ "var(--ref)": "#F5C542", "var(--up)": "#00C878" }[BAND_COLORS[i]] ?? "#94A3B8") : BAND_COLORS[i], borderRadius: [4, 4, 0, 0] } })), barWidth: 36, label: { show: true, position: "top", color: "#94A3B8" } }],
      tooltip: { trigger: "axis", valueFormatter: (v) => `${fmt(v as number)} mã` },
    };
  }, [data, axis]);

  const cols: Column<RadarItem>[] = [
    { key: "ticker", label: "Mã", render: (r) => <div><TickerLink ticker={r.ticker} /><div className="text-[10px] text-muted truncate max-w-32">{r.name}</div></div> },
    { key: "sector", label: "Ngành", render: (r) => <span className="text-xs">{r.sector}</span> },
    { key: "close", label: "Giá", align: "right", render: (r) => <span className={changeClass(r.change_pct, { close: r.close, ceiling: r.ceiling, floor: r.floor })}>{fmt(r.close)}</span> },
    { key: "change_pct", label: "%", align: "right", render: (r) => <span className={changeClass(r.change_pct)}>{fmtPct(r.change_pct)}</span> },
    { key: "radar_score", label: <Explain term="Radar">Sẵn sàng</Explain>, align: "right", render: (r) => <div className="flex items-center gap-2 justify-end"><div className="w-20"><ScoreBar value={r.radar_score} color={data ? bandColor(data.bands, r.radar_label) : undefined} /></div><span className="num font-bold w-8" style={{ color: data ? bandColor(data.bands, r.radar_label) : undefined }}>{fmt(r.radar_score, 0)}</span></div> },
    { key: "radar_label", label: "Mức độ", render: (r) => <Badge color={data ? bandColor(data.bands, r.radar_label) : undefined}>{r.radar_label}</Badge> },
    { key: "smart_money_score", label: <Explain term="Smart Money">Smart Money</Explain>, align: "right", render: (r) => <span><span className="num font-semibold" style={{ color: scoreColor(r.smart_money_score) }}>{fmt(r.smart_money_score, 0)}</span><div className="text-[10px]" style={{ color: SMART_STATE_COLORS[r.smart_money_state] ?? "var(--muted)" }}>{r.smart_money_state}</div></span> },
    { key: "ai_score", label: "Điểm AI", align: "right", render: (r) => <span className="pill num" style={{ background: `color-mix(in oklab, ${GRADE_COLORS[r.grade] ?? scoreColor(r.ai_score)} 20%, transparent)`, color: GRADE_COLORS[r.grade] ?? scoreColor(r.ai_score) }}>{r.grade} {fmt(r.ai_score, 0)}</span> },
    { key: "consolidation_days", label: "Phiên tích lũy", align: "right" },
    { key: "range20", label: "Biên độ 20p", align: "right", render: (r) => `${fmt(r.range20, 1)}%` },
    { key: "bb_width_pct", label: "Độ rộng BB", align: "right", render: (r) => fmt(r.bb_width_pct, 2) },
    { key: "cmf", label: <Explain term="CMF">CMF</Explain>, align: "right", render: (r) => <span className={changeClass(r.cmf)}>{fmt(r.cmf, 2)}</span> },
    { key: "dist_to_resistance", label: "Cách kháng cự", align: "right", render: (r) => r.dist_to_resistance === null ? <span className="text-muted">–</span> : `${fmt(r.dist_to_resistance, 1)}%` },
    { key: "signal_type", label: "Tín hiệu", render: (r) => r.signal_type ? <span className="text-xs" style={{ color: SIGNAL_COLORS[r.signal_type] }}>{SIGNAL_LABELS[r.signal_type] ?? r.signal_type}{r.signal_age !== null && <span className="text-muted"> · {r.signal_age}p</span>}</span> : <span className="text-xs text-muted">–</span> },
    { key: "traps", label: "Bẫy", render: (r) => r.traps.length ? <span className="inline-flex items-center gap-1 text-xs t-ref"><AlertTriangle size={12} /> {r.traps.length}</span> : <span className="text-xs text-muted">–</span>, sortValue: (r) => r.traps.length },
  ];

  const smartCols: Column<Stock>[] = [
    { key: "ticker", label: "Mã", render: (r) => <div><TickerLink ticker={r.ticker} /><div className="text-[10px] text-muted truncate max-w-28">{r.sector}</div></div> },
    { key: "close", label: "Giá", align: "right", render: (r) => <span className={changeClass(r.change_pct)}>{fmt(r.close)}</span> },
    { key: "smart_money_score", label: "Smart Money", align: "right", render: (r) => <ScorePill score={r.smart_money_score} /> },
    { key: "smart_money_state", label: "Trạng thái", render: (r) => <span className="text-xs" style={{ color: SMART_STATE_COLORS[r.smart_money_state] ?? "var(--muted)" }}>{r.smart_money_state}</span> },
    { key: "radar_score", label: "Radar", align: "right", render: (r) => <span className="num">{fmt(r.radar_score, 0)}</span> },
    { key: "foreign_net_5d", label: "Khối ngoại 5p", align: "right", render: (r) => <span className={changeClass(r.foreign_net_5d)}>{fmtMoney(r.foreign_net_5d)}</span> },
  ];

  return (
    <div className="space-y-4">
      <PageHeader title="Radar AI" desc="Phát hiện sớm cổ phiếu sắp bùng nổ: điểm sẵn sàng 0–100 từ 9 thành phần, bẫy giá và dòng tiền lớn." right={<DemoBadge isDemo={meta?.is_demo} asOf={meta?.as_of} />} />

      {radar.isLoading && <Card><Loading rows={8} /></Card>}
      {radar.error && <ErrorBox error={radar.error} />}

      {data && (
        <>
          {/* Phân bố theo mức */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 grid grid-cols-2 md:grid-cols-5 gap-2">
              {data.bands.map((b, i) => (
                <button key={b.label} onClick={() => setBand(band === b.label ? "" : b.label)} className={clsx("card px-3 py-3 text-left transition-colors hover:border-brand/50", band === b.label && "border-brand")}>
                  <div className="text-xs text-muted num">{b.range}</div>
                  <div className="text-2xl font-bold num" style={{ color: BAND_COLORS[i] }}>{fmt(data.distribution[b.label] ?? 0)}</div>
                  <div className="text-xs font-medium">{b.label}</div>
                </button>
              ))}
            </div>
            <Card title="Phân bố điểm sẵn sàng" subtitle="Số mã theo từng dải điểm (toàn thị trường)">
              {distOption && <EChart option={distOption} height={160} />}
            </Card>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
            {/* Bảng radar */}
            <Card
              className={clsx(detail ? "xl:col-span-2" : "xl:col-span-3")}
              title="Danh sách Radar"
              subtitle={`${filtered.length}/${data.items.length} mã · bấm dòng để xem phân tích thành phần "vì sao"`}
              right={
                <div className="flex flex-wrap gap-1 items-center">
                  <input className="input !w-36 !py-1 text-xs" placeholder="Tìm mã..." value={q} onChange={(e) => setQ(e.target.value)} />
                  <select className="input !w-auto !py-1 text-xs" value={band} onChange={(e) => setBand(e.target.value)}>
                    <option value="">Mọi mức độ</option>
                    {data.bands.map((b) => <option key={b.label} value={b.label}>{b.range} · {b.label}</option>)}
                  </select>
                  <select className="input !w-auto !py-1 text-xs" value={sector} onChange={(e) => setSector(e.target.value)}>
                    <option value="">Mọi ngành</option>
                    {sectors.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                  {(band || sector || q) && <button className="btn-ghost !py-1 text-xs" onClick={() => { setBand(""); setSector(""); setQ(""); }}><X size={12} /> Xóa lọc</button>}
                </div>
              }
            >
              {filtered.length === 0 && <Empty text="Không có mã phù hợp bộ lọc" />}
              {filtered.length > 0 && <DataTable rows={filtered} columns={cols} rowKey={(r) => r.ticker} defaultSort="radar_score" compact pageSize={25} onRowClick={(r) => setSelected(r.ticker === selected ? null : r.ticker)} />}
            </Card>

            {/* Chi tiết thành phần */}
            {detail && (
              <Card
                title={<span><TickerLink ticker={detail.ticker} /> <span className="text-muted font-normal text-xs">{detail.name}</span></span>}
                subtitle={`${detail.sector} · ${detail.exchange}`}
                right={<button className="btn-ghost !py-1 text-xs" onClick={() => setSelected(null)}><X size={12} /></button>}
              >
                <div className="flex items-end gap-3 mb-3">
                  <div className="text-4xl font-bold num" style={{ color: bandColor(data.bands, detail.radar_label) }}>{fmt(detail.radar_score, 0)}</div>
                  <div className="pb-1"><Badge color={bandColor(data.bands, detail.radar_label)}>{detail.radar_label}</Badge><div className="text-xs text-muted mt-1">Tổng 9 thành phần / 100 điểm</div></div>
                </div>
                <div className="space-y-2">
                  {detail.components.map((c) => {
                    const max = COMPONENT_MAX[c.key] ?? 12;
                    const ratio = c.points / max;
                    const color = ratio >= 0.7 ? "var(--up)" : ratio >= 0.4 ? "var(--ref)" : "var(--down)";
                    return (
                      <div key={c.key}>
                        <div className="flex items-center justify-between text-xs"><span>{c.name}</span><span className="num text-muted">{fmt(c.points, 1)}/{max}</span></div>
                        <ScoreBar value={c.points} max={max} color={color} height={5} />
                        {COMPONENT_HINT[c.key] && <div className="text-[10px] text-muted mt-0.5">{COMPONENT_HINT[c.key]}</div>}
                      </div>
                    );
                  })}
                </div>
                <div className="grid grid-cols-2 gap-2 mt-3 text-xs">
                  <div className="rounded-lg bg-card-2 px-2 py-1.5"><div className="text-muted">Phiên tích lũy</div><div className="font-semibold num">{detail.consolidation_days}</div></div>
                  <div className="rounded-lg bg-card-2 px-2 py-1.5"><div className="text-muted">Biên độ 20 phiên</div><div className="font-semibold num">{fmt(detail.range20, 1)}%</div></div>
                  <div className="rounded-lg bg-card-2 px-2 py-1.5"><div className="text-muted">RSI</div><div className="font-semibold num">{fmt(detail.rsi, 1)}</div></div>
                  <div className="rounded-lg bg-card-2 px-2 py-1.5"><div className="text-muted">KL / TB20</div><div className="font-semibold num">{fmt(detail.vol_ratio, 2)}x</div></div>
                  <div className="rounded-lg bg-card-2 px-2 py-1.5"><div className="text-muted">RS 20 phiên</div><div className={clsx("font-semibold num", changeClass(detail.rs20))}>{fmtPct(detail.rs20)}</div></div>
                  <div className="rounded-lg bg-card-2 px-2 py-1.5"><div className="text-muted">Điểm ngành</div><div className="font-semibold num" style={{ color: scoreColor(detail.sector_score) }}>{fmt(detail.sector_score, 0)}</div></div>
                </div>
                {detail.traps.length > 0 && (
                  <div className="mt-3 space-y-1.5">
                    <div className="text-xs font-semibold t-ref inline-flex items-center gap-1"><AlertTriangle size={12} /> Cảnh báo bẫy giá</div>
                    {detail.traps.map((t, i) => (
                      <div key={i} className="rounded-lg border border-border p-2 text-xs" style={{ borderLeftColor: SEVERITY[t.severity]?.color ?? "var(--muted)", borderLeftWidth: 3 }}>
                        <div className="font-medium">{t.title}</div><div className="text-muted">{t.evidence}</div>
                      </div>
                    ))}
                  </div>
                )}
                <Link href={stockHref(detail.ticker)} className="btn-primary w-full mt-3 text-xs">Xem phân tích đầy đủ <ArrowRight size={12} /></Link>
              </Card>
            )}
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {/* Bẫy giá */}
            <Card title="AI phát hiện bẫy giá" subtitle={`${data.traps.length} cảnh báo: bull/bear trap, phá vỡ giả, giá tăng dòng tiền yếu, kéo giá cuối phiên, biến động bất thường, tăng nóng`} right={<div className="flex gap-1">{Object.entries(SEVERITY).map(([k, v]) => <Badge key={k} color={v.color}>{v.label}</Badge>)}</div>}>
              {data.traps.length === 0 && <Empty text="Không phát hiện bẫy giá ở phiên hiện tại" />}
              <div className="space-y-2 max-h-[520px] overflow-auto pr-1">
                {[...data.traps].sort((a, b) => ({ high: 0, medium: 1, info: 2 }[a.severity] ?? 3) - ({ high: 0, medium: 1, info: 2 }[b.severity] ?? 3)).map((t, i) => {
                  const sv = SEVERITY[t.severity] ?? { label: t.severity, color: "var(--muted)" };
                  return (
                    <div key={`${t.ticker}-${t.type}-${i}`} className="rounded-lg border border-border p-2.5 flex gap-2" style={{ borderLeftColor: sv.color, borderLeftWidth: 3 }}>
                      <AlertTriangle size={16} className="shrink-0 mt-0.5" style={{ color: sv.color }} />
                      <div className="min-w-0 text-sm">
                        <div className="flex items-center gap-2 flex-wrap"><TickerLink ticker={t.ticker} /><span className="font-medium">{t.title}</span><Badge color={sv.color}>{TRAP_TYPE_LABELS[t.type] ?? t.type}</Badge></div>
                        <div className="text-xs text-muted mt-0.5">{t.evidence}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
              {data.traps[0]?.note && <div className="text-[11px] text-muted mt-2 inline-flex gap-1 items-start"><Info size={12} className="mt-0.5 shrink-0" />{data.traps[0].note}</div>}
            </Card>

            {/* Smart money */}
            <Card title={<Explain term="Smart Money">Dòng tiền lớn đang chú ý</Explain>} subtitle="Top 15 Smart Money Score toàn thị trường" right={<Link href="/flow" className="btn-ghost !py-1 text-xs">Dòng tiền <ArrowRight size={12} /></Link>}>
              {smart.isLoading && <Loading rows={6} />}
              {smart.error && <ErrorBox error={smart.error} />}
              {smart.data && smart.data.length === 0 && <Empty />}
              {smart.data && smart.data.length > 0 && <DataTable rows={smart.data} columns={smartCols} rowKey={(r) => r.ticker} defaultSort="smart_money_score" compact pageSize={15} />}
            </Card>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            <StatTile label="Mã trong Radar" value={fmt(data.items.length)} sub="toàn bộ cổ phiếu được chấm điểm" />
            <StatTile label="Đang hình thành trở lên" value={fmt(data.items.filter((i) => i.radar_score >= 60).length)} valueClass="t-up" sub="điểm ≥ 60" />
            <StatTile label="Có cảnh báo bẫy" value={fmt(new Set(data.traps.map((t) => t.ticker)).size)} valueClass="t-ref" sub="mã" />
            <StatTile label="Tín hiệu mua đang có" value={fmt(data.items.filter((i) => i.signal_type === "mua_tham_do" || i.signal_type === "mua_xac_nhan").length)} sub="mua thăm dò / xác nhận" />
          </div>
        </>
      )}
    </div>
  );
}
