"use client";

import { useState } from "react";
import clsx from "clsx";
import { EChart } from "@/components/charts/EChart";
import { useUI } from "@/store/ui";
import { changeClass, fmt, fmtMoney, fmtPct } from "@/lib/format";
import { Empty, TickerLink } from "@/components/ui";
import type { StressRow } from "./types";

/** Bảng + biểu đồ cột kịch bản sốc thị trường (kết quả RK.stress_test). Dùng chung cho trang Danh mục và Quản trị vốn. */
export function StressTable({ rows, showChart = true }: { rows: StressRow[]; showChart?: boolean }) {
  const theme = useUI((s) => s.theme);
  const [open, setOpen] = useState<number | null>(null);
  if (!rows.length) return <Empty text="Chưa có vị thế để chạy kịch bản" />;
  const grid = theme === "dark" ? "#16243A" : "#EEF2F8";
  return (
    <div className="space-y-3">
      {showChart && (
        <EChart
          height={200}
          option={{
            grid: { left: 70, right: 16, top: 16, bottom: 28 },
            xAxis: { type: "category", data: rows.map((r) => `VN-Index ${r.shock_pct}%`), axisLabel: { fontSize: 11 } },
            yAxis: { type: "value", axisLabel: { fontSize: 10, formatter: (v: number) => fmtMoney(v) }, splitLine: { lineStyle: { color: grid } } },
            tooltip: { trigger: "axis", formatter: (p) => { const arr = Array.isArray(p) ? p : [p]; const i = arr[0]?.dataIndex ?? 0; const r = rows[i]; return r ? `${arr[0]?.name}<br/>Lãi/lỗ: <b>${fmtMoney(r.portfolio_pnl)}</b> (${fmtPct(r.portfolio_pct)})<br/>Tài sản còn: ${fmtMoney(r.equity_after)}` : ""; } },
            series: [{ type: "bar", data: rows.map((r) => ({ value: r.portfolio_pnl, itemStyle: { color: r.portfolio_pnl < 0 ? "#FF4560" : "#00C878", borderRadius: [4, 4, 0, 0] } })), barMaxWidth: 48, label: { show: true, position: "bottom", fontSize: 10, formatter: (p) => fmtPct(rows[p.dataIndex]?.portfolio_pct) } }],
          }}
        />
      )}
      <div className="overflow-x-auto">
        <table className="table-base">
          <thead>
            <tr><th>Kịch bản</th><th className="text-right">Lãi/lỗ ước tính</th><th className="text-right">% tài sản</th><th className="text-right">Tài sản sau sốc</th><th>Chi tiết</th></tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.shock_pct} className="align-top">
                <td className="font-medium">VN-Index {fmtPct(r.shock_pct, 0)}</td>
                <td className={clsx("text-right num", changeClass(r.portfolio_pnl))}>{fmtMoney(r.portfolio_pnl)}</td>
                <td className={clsx("text-right num", changeClass(r.portfolio_pct))}>{fmtPct(r.portfolio_pct)}</td>
                <td className="text-right num">{fmtMoney(r.equity_after)}</td>
                <td>
                  <button className="btn-ghost !py-0.5 text-xs" onClick={() => setOpen(open === i ? null : i)}>{open === i ? "Ẩn" : `${r.detail.length} mã`}</button>
                  {open === i && (
                    <div className="mt-2 flex flex-wrap gap-1.5 max-w-md whitespace-normal">
                      {r.detail.map((d) => (
                        <span key={d.ticker} className="pill bg-card-2 num">
                          <TickerLink ticker={d.ticker} className="!font-semibold" /> β {fmt(d.beta, 2)} · <span className={changeClass(d.pnl)}>{fmtMoney(d.pnl)}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted">Lãi/lỗ mỗi mã = giá trị nắm giữ × mức sốc × beta (120 phiên so với VN-Index). Tiền mặt không đổi.</p>
    </div>
  );
}
