"use client";

import clsx from "clsx";
import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";
import { fmt, fmtMoney, fmtPct, fmtVol, GRADE_COLORS, scoreColor } from "@/lib/format";
import { Card, Empty, Explain, ScoreBar } from "@/components/ui";
import { EChart, axisStyle } from "@/components/charts/EChart";
import { useUI } from "@/store/ui";
import { SignalCard } from "./SignalCard";
import type { Overview } from "./types";

const TREND_CLS = (t: string) => (t === "Tăng" ? "t-up" : t === "Giảm" ? "t-down" : "t-ref");

/** Rút điểm mạnh / rủi ro từ các thành phần rating và đặc trưng – chỉ dựa trên số liệu API trả về. */
function strengthsRisks(d: Overview): { strengths: string[]; risks: string[] } {
  const strengths: string[] = [];
  const risks: string[] = [];
  for (const c of d.rating.components) {
    const ratio = c.points / c.max;
    if (ratio >= 0.7) strengths.push(`${c.name}: ${c.why}`);
    else if (ratio <= 0.35) risks.push(`${c.name}: ${c.why}`);
  }
  for (const t of d.traps) risks.push(`${t.title}: ${t.evidence}`);
  if (d.risk_level === "Cao") risks.push("Mức rủi ro giá được đánh giá Cao (biến động lớn hoặc có bẫy giá).");
  if (d.smart_money.score >= 65) strengths.push(`Smart Money ${fmt(d.smart_money.score, 0)} – ${d.smart_money.state}.`);
  if (d.smart_money.score <= 35) risks.push(`Smart Money ${fmt(d.smart_money.score, 0)} – ${d.smart_money.state}.`);
  return { strengths, risks };
}

export function OverviewTab({ d }: { d: Overview }) {
  const theme = useUI((s) => s.theme);
  const ax = axisStyle(theme);
  const f = d.features;
  const { strengths, risks } = strengthsRisks(d);
  const gradeColor = GRADE_COLORS[d.rating.grade] ?? scoreColor(d.rating.score);
  const num = (k: string): number | null => (typeof f[k] === "number" ? (f[k] as number) : null);
  const bool = (k: string): boolean | null => (typeof f[k] === "boolean" ? (f[k] as boolean) : null);

  const stats: { label: string; value: string; cls?: string; term?: string }[] = [
    { label: "Vốn hóa", value: fmtMoney(d.quote.market_cap) },
    { label: "GTGD phiên", value: fmtMoney(d.quote.value) },
    { label: "GTGD TB 20 phiên", value: fmtMoney(d.quote.val_ma20) },
    { label: "KL / TB20", value: num("vol_ratio") !== null ? `${fmt(num("vol_ratio"), 2)}x` : "–" },
    { label: "P/E", value: fmt(num("pe"), 1), term: "P/E" },
    { label: "P/B", value: fmt(num("pb"), 2), term: "P/B" },
    { label: "EPS (TTM)", value: `${fmt(num("eps"), 0)} đ` },
    { label: "ROE", value: fmtPct(num("roe"), 1, false), term: "ROE" },
    { label: "Tăng trưởng LN", value: fmtPct(num("profit_growth"), 1), cls: (num("profit_growth") ?? 0) < 0 ? "t-down" : "t-up" },
    { label: "Tỷ suất cổ tức", value: fmtPct(num("dividend_yield"), 2, false) },
    { label: "RSI", value: fmt(num("rsi"), 1), term: "RSI" },
    { label: "ATR % / phiên", value: fmtPct(num("atr_pct"), 2, false), term: "ATR" },
    { label: "RS 20 / 60 phiên", value: `${fmtPct(num("rs20"), 1)} / ${fmtPct(num("rs60"), 1)}`, cls: (num("rs20") ?? 0) >= 0 ? "t-up" : "t-down" },
    { label: "Cách đỉnh 52T", value: fmtPct(num("dd_from_high"), 1), cls: "t-down" },
    { label: "Khối ngoại ròng 5 phiên", value: fmtMoney(num("foreign_net_5d")), cls: (num("foreign_net_5d") ?? 0) >= 0 ? "t-up" : "t-down" },
    { label: "Khối lượng", value: fmtVol(d.quote.volume) },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Rating */}
        <Card title={<Explain term="Điểm AI">StockVision Rating</Explain>} subtitle="8 tiêu chí, tổng 100 điểm – bấm vào từng dòng để xem lý do" right={<span className="pill num font-bold text-sm" style={{ background: `color-mix(in oklab, ${gradeColor} 20%, transparent)`, color: gradeColor }}>{d.rating.grade} · {fmt(d.rating.score, 0)}</span>} className="lg:col-span-2">
          <div className="text-xs text-muted mb-2">{d.rating.label}{d.rating.delta !== null && <span className={clsx("ml-2 num", d.rating.delta >= 0 ? "t-up" : "t-down")}>({d.rating.delta >= 0 ? "+" : ""}{fmt(d.rating.delta, 1)} so với lần trước)</span>}</div>
          <div className="space-y-2">
            {d.rating.components.map((c) => (
              <details key={c.key} className="group">
                <summary className="flex items-center gap-2 text-xs cursor-pointer list-none">
                  <span className="w-44 truncate">{c.name}</span>
                  <ScoreBar value={c.points} max={c.max} color={scoreColor((c.points / c.max) * 100)} />
                  <span className="w-14 text-right num">{fmt(c.points, 1)}/{c.max}</span>
                </summary>
                <div className="ml-46 pl-2 mt-1 text-[11px] text-muted border-l border-border">{c.why}</div>
              </details>
            ))}
          </div>
          {d.rating_history.length > 1 && (
            <EChart
              height={100}
              option={{
                grid: { left: 30, right: 8, top: 8, bottom: 20 },
                xAxis: { type: "category", data: d.rating_history.map((h) => h.date.slice(5)), ...ax, axisLabel: { ...ax.axisLabel, fontSize: 9 } },
                yAxis: { type: "value", min: 0, max: 100, splitNumber: 2, ...ax, axisLabel: { ...ax.axisLabel, fontSize: 9 } },
                series: [{ type: "line", data: d.rating_history.map((h) => h.score), smooth: true, showSymbol: false, lineStyle: { color: "#00D4AA", width: 2 }, areaStyle: { color: "rgba(0,212,170,0.12)" } }],
                tooltip: { trigger: "axis", valueFormatter: (v) => `${fmt(v as number, 1)} điểm` },
              }}
            />
          )}
        </Card>

        {/* Xu hướng + trạng thái */}
        <div className="space-y-4">
          <Card title="Xu hướng & trạng thái" subtitle="Theo vị trí giá so với MA20/50/200">
            <div className="grid grid-cols-3 gap-2 text-center text-xs">
              {([["Ngắn hạn", d.trend.short], ["Trung hạn", d.trend.mid], ["Dài hạn", d.trend.long]] as const).map(([l, v]) => (
                <div key={l} className="rounded-lg bg-card-2 py-2"><div className="text-muted">{l}</div><div className={clsx("font-semibold", TREND_CLS(v))}>{v}</div></div>
              ))}
            </div>
            <div className="mt-3 space-y-1.5 text-xs">
              <div className="flex justify-between"><span className="text-muted">Ngành {d.instrument.sector}</span><span className="num">{fmt(d.sector_score, 0)}/100 · {d.sector_phase ?? "–"}</span></div>
              <div className="flex justify-between"><span className="text-muted"><Explain term="Smart Money">Smart Money</Explain></span><span className="num" style={{ color: scoreColor(d.smart_money.score) }}>{fmt(d.smart_money.score, 0)} · {d.smart_money.state}</span></div>
              <div className="flex justify-between"><span className="text-muted"><Explain term="Radar">Radar bùng nổ</Explain></span><span className="num" style={{ color: scoreColor(d.radar.score) }}>{fmt(d.radar.score, 0)} · {d.radar.label}</span></div>
              {d.radar.resistance !== null && <div className="flex justify-between"><span className="text-muted">Kháng cự gần nhất</span><span className="num">{fmt(d.radar.resistance, 0)} ({fmtPct(d.radar.dist_to_resistance_pct, 1)})</span></div>}
              <div className="flex justify-between"><span className="text-muted">Mức rủi ro giá</span><span className={clsx("font-semibold", d.risk_level === "Cao" ? "t-down" : d.risk_level === "Thấp" ? "t-up" : "t-ref")}>{d.risk_level}</span></div>
              <div className="flex justify-between"><span className="text-muted">Trên MA20 / MA50 / MA200</span><span>{[bool("above_ma20"), bool("above_ma50"), bool("above_ma200")].map((b, i) => <span key={i} className={clsx("inline-block w-5 text-center", b ? "t-up" : "t-down")}>{b === null ? "–" : b ? "✓" : "✗"}</span>)}</span></div>
            </div>
          </Card>
          <Card title="Thành phần Radar & Smart Money" subtitle="Điểm từng yếu tố">
            <div className="space-y-1">
              {d.radar.components.map((c) => (
                <div key={c.key} className="flex items-center gap-2 text-[11px]"><span className="w-40 truncate text-muted">{c.name}</span><ScoreBar value={c.points} max={Math.max(15, ...d.radar.components.map((x) => x.points))} color="var(--blue)" height={4} /><span className="w-8 text-right num">{fmt(c.points, 1)}</span></div>
              ))}
              <div className="border-t border-border my-1" />
              {d.smart_money.components.map((c) => (
                <div key={c.key} className="flex items-center gap-2 text-[11px]"><span className="w-40 truncate text-muted">{c.name}</span><ScoreBar value={c.points} max={Math.max(15, ...d.smart_money.components.map((x) => x.points))} color="var(--brand)" height={4} /><span className="w-8 text-right num">{fmt(c.points, 1)}</span></div>
              ))}
            </div>
            <p className="text-[10px] text-muted mt-2">{d.smart_money.note}</p>
          </Card>
        </div>
      </div>

      {/* Chỉ số chính */}
      <Card title="Chỉ số chính" subtitle="Số liệu từ bảng đặc trưng mới nhất">
        <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-2">
          {stats.map((s) => (
            <div key={s.label} className="rounded-lg bg-card-2 px-3 py-2">
              <div className="text-[11px] text-muted truncate">{s.term ? <Explain term={s.term}>{s.label}</Explain> : s.label}</div>
              <div className={clsx("text-sm font-semibold num", s.cls)}>{s.value}</div>
            </div>
          ))}
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card title="Tín hiệu mới nhất" subtitle="Kế hoạch giao dịch do hệ thống luật sinh ra – không phải khuyến nghị">
          {d.signal ? <SignalCard s={d.signal} /> : <Empty text="Chưa có tín hiệu cho mã này" />}
        </Card>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card title="Điểm mạnh" subtitle="Tiêu chí đạt ≥ 70% điểm tối đa">
            {strengths.length === 0 && <Empty text="Không có tiêu chí nổi bật" />}
            <ul className="space-y-1.5 text-xs">
              {strengths.map((s, i) => <li key={i} className="flex gap-1.5"><CheckCircle2 size={14} className="t-up shrink-0 mt-0.5" /><span>{s}</span></li>)}
            </ul>
          </Card>
          <Card title="Rủi ro cần lưu ý" subtitle="Tiêu chí ≤ 35% điểm tối đa và bẫy giá">
            {risks.length === 0 && <Empty text="Không phát hiện rủi ro nổi bật" />}
            <ul className="space-y-1.5 text-xs">
              {risks.map((r, i) => <li key={i} className="flex gap-1.5">{i < d.traps.length + (d.risk_level === "Cao" ? 1 : 0) && r.includes("Bẫy") ? <AlertTriangle size={14} className="t-ref shrink-0 mt-0.5" /> : <XCircle size={14} className="t-down shrink-0 mt-0.5" />}<span>{r}</span></li>)}
            </ul>
          </Card>
        </div>
      </div>

      {d.traps.length > 0 && (
        <Card title="Dấu hiệu bất thường (bẫy giá)" subtitle="Chỉ dựa trên bằng chứng giá/khối lượng quan sát được">
          <div className="space-y-2">
            {d.traps.map((t, i) => (
              <div key={i} className="flex gap-2 text-sm">
                <AlertTriangle size={16} className={clsx("shrink-0 mt-0.5", t.severity === "high" ? "t-down" : t.severity === "medium" ? "t-ref" : "text-muted")} />
                <div><div className="font-medium">{t.title}</div><div className="text-xs text-muted">{t.evidence}</div><div className="text-[10px] text-muted italic">{t.note}</div></div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
