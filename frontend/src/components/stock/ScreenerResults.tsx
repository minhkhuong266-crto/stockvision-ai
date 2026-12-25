"use client";

import clsx from "clsx";
import { Download } from "lucide-react";
import { changeClass, fmt, fmtMoney, fmtPct, GRADE_COLORS, scoreColor, SIGNAL_COLORS, SIGNAL_LABELS } from "@/lib/format";
import { Card, DataTable, Empty, Explain, TickerLink, type Column } from "@/components/ui";
import type { ScreenerRow } from "./types";

const CSV_COLS: { key: keyof ScreenerRow; label: string }[] = [
  { key: "ticker", label: "Mã" }, { key: "name", label: "Tên" }, { key: "sector", label: "Ngành" }, { key: "exchange", label: "Sàn" }, { key: "close", label: "Giá" }, { key: "change_pct", label: "% thay đổi" },
  { key: "volume", label: "Khối lượng" }, { key: "value", label: "GTGD" }, { key: "market_cap", label: "Vốn hóa" }, { key: "ai_score", label: "Điểm AI" }, { key: "grade", label: "Xếp hạng" }, { key: "radar_score", label: "Radar" },
  { key: "smart_money_score", label: "Smart Money" }, { key: "rs20", label: "RS20" }, { key: "pe", label: "P/E" }, { key: "pb", label: "P/B" }, { key: "roe", label: "ROE %" }, { key: "rsi", label: "RSI" }, { key: "vol_ratio", label: "KL/TB20" },
  { key: "signal_type", label: "Tín hiệu" }, { key: "signal_age", label: "Tuổi tín hiệu" }, { key: "foreign_net_5d", label: "Khối ngoại 5 phiên" }, { key: "sector_score", label: "Điểm ngành" },
];

export function exportCsv(rows: ScreenerRow[], filename: string) {
  const esc = (v: unknown) => { const s = v === null || v === undefined ? "" : String(v); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = [CSV_COLS.map((c) => esc(c.label)).join(","), ...rows.map((r) => CSV_COLS.map((c) => esc(c.key === "signal_type" && r.signal_type ? SIGNAL_LABELS[r.signal_type] ?? r.signal_type : r[c.key])).join(","))];
  const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const RESULT_COLUMNS: Column<ScreenerRow>[] = [
  { key: "ticker", label: "Mã", render: (r) => <span><TickerLink ticker={r.ticker} /><div className="text-[10px] text-muted truncate max-w-32">{r.sector}</div></span>, sortValue: (r) => r.ticker },
  { key: "close", label: "Giá", align: "right", render: (r) => fmt(r.close, 0) },
  { key: "change_pct", label: "%", align: "right", render: (r) => <span className={changeClass(r.change_pct)}>{fmtPct(r.change_pct)}</span> },
  { key: "value", label: "GTGD", align: "right", render: (r) => fmtMoney(r.value) },
  { key: "ai_score", label: <Explain term="Điểm AI">AI</Explain>, align: "right", render: (r) => <span className="pill num" style={{ background: `color-mix(in oklab, ${(r.grade && GRADE_COLORS[r.grade]) || scoreColor(r.ai_score)} 20%, transparent)`, color: (r.grade && GRADE_COLORS[r.grade]) || scoreColor(r.ai_score) }}>{r.grade} {fmt(r.ai_score, 0)}</span> },
  { key: "radar_score", label: <Explain term="Radar">Radar</Explain>, align: "right", render: (r) => <span style={{ color: scoreColor(r.radar_score) }}>{fmt(r.radar_score, 0)}</span> },
  { key: "smart_money_score", label: <Explain term="Smart Money">SM</Explain>, align: "right", render: (r) => <span style={{ color: scoreColor(r.smart_money_score) }}>{fmt(r.smart_money_score, 0)}</span> },
  { key: "rs20", label: "RS20", align: "right", render: (r) => <span className={changeClass(r.rs20)}>{fmtPct(r.rs20, 1)}</span> },
  { key: "pe", label: <Explain term="P/E">P/E</Explain>, align: "right", render: (r) => fmt(r.pe, 1) },
  { key: "pb", label: <Explain term="P/B">P/B</Explain>, align: "right", render: (r) => fmt(r.pb, 2) },
  { key: "roe", label: <Explain term="ROE">ROE</Explain>, align: "right", render: (r) => fmtPct(r.roe, 1, false) },
  { key: "rsi", label: <Explain term="RSI">RSI</Explain>, align: "right", render: (r) => fmt(r.rsi, 0) },
  { key: "vol_ratio", label: "KL/TB20", align: "right", render: (r) => (r.vol_ratio === null ? "–" : `${fmt(r.vol_ratio, 2)}x`) },
  { key: "signal_type", label: "Tín hiệu", render: (r) => (r.signal_type ? <span className="text-xs" style={{ color: SIGNAL_COLORS[r.signal_type] }}>{SIGNAL_LABELS[r.signal_type] ?? r.signal_type}{r.signal_age !== null && <span className="text-muted"> · {r.signal_age}p</span>}</span> : <span className="text-xs text-muted">–</span>), sortValue: (r) => r.signal_type ?? "" },
];

export function ScreenerResults({ rows, title, subtitle, filename, isLoading, error }: { rows: ScreenerRow[] | undefined; title: string; subtitle?: string; filename: string; isLoading?: boolean; error?: unknown }) {
  return (
    <Card
      title={title}
      subtitle={subtitle}
      right={rows && rows.length > 0 && <button className="btn-ghost !py-1 text-xs" onClick={() => exportCsv(rows, filename)}><Download size={12} /> Xuất CSV ({rows.length})</button>}
      padded={false}
    >
      {isLoading && <div className="p-4 space-y-2">{Array.from({ length: 6 }).map((_, i) => <div key={i} className={clsx("skeleton h-5", i % 2 ? "w-full" : "w-3/4")} />)}</div>}
      {!!error && <div className="p-4"><div className="rounded-lg border border-down/40 bg-down/10 text-down text-sm px-3 py-2">Lỗi: {error instanceof Error ? error.message : String(error)}</div></div>}
      {!isLoading && !error && rows && rows.length === 0 && <Empty text="Không có mã nào thỏa điều kiện" />}
      {!isLoading && !error && rows && rows.length > 0 && <DataTable rows={rows} columns={RESULT_COLUMNS} rowKey={(r) => r.ticker} defaultSort="ai_score" pageSize={50} compact />}
    </Card>
  );
}
