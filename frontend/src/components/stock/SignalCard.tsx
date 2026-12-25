"use client";

import clsx from "clsx";
import { fmt, fmtDate, fmtPct, SIGNAL_COLORS, SIGNAL_LABELS, STATUS_LABELS } from "@/lib/format";
import { Badge, Explain } from "@/components/ui";
import type { SignalOut } from "./types";

export function statusColor(status: string): string {
  if (status === "open") return "var(--blue)";
  if (status === "target1" || status === "target2") return "var(--up)";
  if (status === "stopped") return "var(--down)";
  return "var(--muted)";
}

/** Thẻ tín hiệu: loại, chiến lược, vùng mua, dừng lỗ, mục tiêu, R:R, lý do và cảnh báo. */
export function SignalCard({ s, compact }: { s: SignalOut; compact?: boolean }) {
  const color = SIGNAL_COLORS[s.signal_type] ?? "var(--muted)";
  const [lo, hi] = s.buy_zone;
  const hasPlan = !!(s.target1 || s.stop_loss || lo);
  return (
    <div className="rounded-xl border border-border p-3 space-y-2" style={{ borderLeft: `4px solid ${color}` }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-sm" style={{ color }}>{SIGNAL_LABELS[s.signal_type] ?? s.signal_name}</span>
          <Badge color={statusColor(s.status)}>{STATUS_LABELS[s.status] ?? s.status}</Badge>
          {s.horizon && <span className="text-xs text-muted">· {s.horizon}</span>}
        </div>
        <div className="text-xs text-muted num">Phiên {fmtDate(s.bar_date)} · giá {fmt(s.price, 0)}</div>
      </div>
      {s.strategy_name && <div className="text-xs text-muted">Chiến lược: <span className="text-text">{s.strategy_name}</span>{s.algo_version && <span> · {s.algo_version}</span>}</div>}
      {hasPlan && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-2 text-xs">
          <div className="rounded-lg bg-card-2 px-2 py-1.5"><div className="text-muted">Vùng mua</div><div className="num font-semibold text-blue">{lo && hi ? `${fmt(lo, 0)} – ${fmt(hi, 0)}` : "–"}</div></div>
          <div className="rounded-lg bg-card-2 px-2 py-1.5"><div className="text-muted">Dừng lỗ</div><div className="num font-semibold t-down">{fmt(s.stop_loss, 0)}{s.risk_pct !== null && <span className="font-normal text-muted"> (−{fmt(s.risk_pct, 1)}%)</span>}</div></div>
          <div className="rounded-lg bg-card-2 px-2 py-1.5"><div className="text-muted">Mục tiêu 1</div><div className="num font-semibold t-up">{fmt(s.target1, 0)}{s.expected_return_pct !== null && <span className="font-normal text-muted"> (+{fmt(s.expected_return_pct, 1)}%)</span>}</div></div>
          <div className="rounded-lg bg-card-2 px-2 py-1.5"><div className="text-muted">Mục tiêu 2</div><div className="num font-semibold t-up">{fmt(s.target2, 0)}</div></div>
          <div className="rounded-lg bg-card-2 px-2 py-1.5"><div className="text-muted"><Explain term="Tỷ lệ lợi nhuận/rủi ro">R:R</Explain></div><div className={clsx("num font-semibold", s.rr_ratio !== null && s.rr_ratio >= 2 ? "t-up" : s.rr_ratio !== null && s.rr_ratio < 1 ? "t-down" : "")}>{s.rr_ratio !== null ? `${fmt(s.rr_ratio, 2)} : 1` : "–"}</div></div>
        </div>
      )}
      {!compact && s.explanation && (
        <div className="text-xs space-y-1">
          {s.explanation.reasons && s.explanation.reasons.length > 0 && (
            <div><span className="text-muted">Vì sao: </span>{s.explanation.reasons.join("; ")}</div>
          )}
          {s.explanation.warnings && s.explanation.warnings.length > 0 && (
            <div className="t-ref"><span className="text-muted">Lưu ý: </span>{s.explanation.warnings.join("; ")}</div>
          )}
          {s.explanation.invalidate && <div className="text-muted italic">{s.explanation.invalidate}</div>}
          {s.explanation.other_strategies && s.explanation.other_strategies.length > 0 && <div className="text-muted">Chiến lược khác đồng thuận: {s.explanation.other_strategies.join(", ")}</div>}
        </div>
      )}
      {(s.status !== "open" || s.result_pct !== null) && (
        <div className="text-xs flex flex-wrap gap-3 pt-1 border-t border-border">
          {s.closed_at && <span className="text-muted">Đóng {fmtDate(s.closed_at)}</span>}
          {s.close_price !== null && <span className="num">Giá đóng {fmt(s.close_price, 0)}</span>}
          {s.result_pct !== null && <span className={clsx("num font-semibold", s.result_pct >= 0 ? "t-up" : "t-down")}>Kết quả {fmtPct(s.result_pct, 2)}</span>}
          {s.outcome && <span className="text-muted">{s.outcome}</span>}
        </div>
      )}
    </div>
  );
}
