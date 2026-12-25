"use client";

import { AlertTriangle } from "lucide-react";
import { Card, Explain, ScoreBar, ScorePill } from "@/components/ui";
import { fmt, scoreColor } from "@/lib/format";
import { Gauge } from "@/components/charts/Gauge";
import { HEALTH_EXPLAIN, HEALTH_MAX, type Health } from "./types";

/** Portfolio Health Score 0–100 với 7 thành phần + giải thích + danh sách rủi ro. */
export function HealthCard({ health }: { health: Health }) {
  return (
    <Card title="Sức khỏe danh mục (Portfolio Health Score)" subtitle="0–100 · tổng 7 thành phần, càng cao càng an toàn" right={<ScorePill score={health.score} digits={1} />}>
      {health.components.length === 0 ? (
        <div className="text-sm text-muted py-4 text-center">{health.risks[0] ?? "Danh mục trống"}</div>
      ) : (
        <>
          <Gauge value={health.score} size={180} />
          <div className="space-y-2 mt-2">
            {health.components.map((c) => {
              const max = HEALTH_MAX[c.key] ?? 20;
              const ratio = Math.min(100, (c.points / max) * 100);
              return (
                <div key={c.key} className="text-xs">
                  <div className="flex items-center gap-2">
                    <span className="w-40 text-muted truncate" title={HEALTH_EXPLAIN[c.key]}>{c.name}</span>
                    <ScoreBar value={ratio} color={scoreColor(ratio)} />
                    <span className="w-16 text-right num">{fmt(c.points, 1)}/{max}</span>
                  </div>
                  {HEALTH_EXPLAIN[c.key] && <div className="text-[11px] text-muted/80 pl-0.5 mt-0.5">{HEALTH_EXPLAIN[c.key]}</div>}
                </div>
              );
            })}
          </div>
          {typeof health.avg_correlation === "number" && (
            <div className="text-xs text-muted mt-3 num">
              Tiền mặt {fmt(health.cash_pct, 1)}% · Tương quan trung bình {fmt(health.avg_correlation, 2)}
              {health.sector_weights && <> · Ngành lớn nhất {fmt(Math.max(...Object.values(health.sector_weights)), 1)}%</>}
            </div>
          )}
          <div className="mt-3">
            <div className="text-xs font-semibold mb-1"><Explain term="Drawdown">Rủi ro cần lưu ý</Explain></div>
            {health.risks.length === 0 && <div className="text-xs text-muted">Không phát hiện rủi ro đáng kể.</div>}
            <ul className="space-y-1">
              {health.risks.map((r, i) => (
                <li key={i} className="flex gap-2 text-xs"><AlertTriangle size={14} className="t-ref shrink-0 mt-0.5" /><span>{r}</span></li>
              ))}
            </ul>
          </div>
        </>
      )}
    </Card>
  );
}
