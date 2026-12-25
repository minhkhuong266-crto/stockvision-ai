"use client";

import { useMemo } from "react";
import { EChart } from "@/components/charts/EChart";
import { useUI } from "@/store/ui";
import { fmt, fmtMoney, fmtPct } from "@/lib/format";
import { Empty } from "@/components/ui";
import type { CurvePoint, Position } from "./types";

const PALETTE = ["#00D4AA", "#388BFF", "#F5C542", "#FF8C42", "#D946EF", "#00C878", "#FF4560", "#7FDDB0", "#94A3B8", "#C026D3", "#0891B2"];

/** Biểu đồ tròn phân bổ theo ngành (gồm tiền mặt). */
export function AllocationPie({ positions, cash }: { positions: Position[]; cash: number }) {
  const data = useMemo(() => {
    const bySector = new Map<string, number>();
    for (const p of positions) bySector.set(p.sector || "Khác", (bySector.get(p.sector || "Khác") ?? 0) + p.market_value);
    const arr = [...bySector.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
    if (cash > 0) arr.push({ name: "Tiền mặt", value: cash });
    return arr;
  }, [positions, cash]);
  if (!data.length) return <Empty text="Chưa có vị thế" />;
  const total = data.reduce((s, d) => s + d.value, 0);
  return (
    <EChart
      height={260}
      option={{
        color: PALETTE,
        tooltip: { trigger: "item", formatter: (p) => { const q = Array.isArray(p) ? p[0] : p; const v = Number(q?.value ?? 0); return `${q?.name}: <b>${fmtMoney(v)}</b> (${fmt((v / total) * 100, 1)}%)`; } },
        legend: { orient: "vertical", right: 0, top: "middle", textStyle: { fontSize: 11 }, formatter: (name: string) => { const d = data.find((x) => x.name === name); return d ? `${name} ${fmt((d.value / total) * 100, 1)}%` : name; } },
        series: [{ type: "pie", radius: ["45%", "72%"], center: ["32%", "50%"], data, label: { show: false }, itemStyle: { borderColor: "transparent", borderWidth: 2 } }],
      }}
    />
  );
}

/** Đường tài sản (NAV) so với VN-Index, cả hai quy về 100 tại điểm đầu có tài sản > 0. */
export function EquityCurveChart({ curve }: { curve: CurvePoint[] }) {
  const theme = useUI((s) => s.theme);
  const pts = useMemo(() => {
    const first = curve.findIndex((c) => c.equity > 0);
    return first >= 0 ? curve.slice(first) : [];
  }, [curve]);
  if (pts.length < 2) return <Empty text="Chưa đủ dữ liệu đường tài sản (cần ít nhất 2 phiên có tài sản > 0)" />;
  const e0 = pts[0].equity, v0 = pts[0].vnindex;
  const grid = theme === "dark" ? "#16243A" : "#EEF2F8";
  return (
    <EChart
      height={260}
      option={{
        grid: { left: 44, right: 12, top: 30, bottom: 28 },
        legend: { top: 0, textStyle: { fontSize: 11 } },
        xAxis: { type: "category", data: pts.map((p) => p.date), axisLabel: { fontSize: 10, formatter: (v: string) => v.slice(5) } },
        yAxis: { type: "value", scale: true, axisLabel: { fontSize: 10, formatter: (v: number) => fmt(v, 0) }, splitLine: { lineStyle: { color: grid } } },
        tooltip: { trigger: "axis", formatter: (p) => { const arr = Array.isArray(p) ? p : [p]; const i = arr[0]?.dataIndex ?? 0; const r = pts[i]; if (!r) return ""; return `${r.date}<br/>Tài sản: <b>${fmtMoney(r.equity)}</b> (${fmtPct((r.equity / e0 - 1) * 100)})<br/>Tiền mặt: ${fmtMoney(r.cash)}<br/>VN-Index: ${fmt(r.vnindex, 2)} (${fmtPct((r.vnindex / v0 - 1) * 100)})`; } },
        series: [
          { name: "Danh mục (=100)", type: "line", showSymbol: false, smooth: true, data: pts.map((p) => +((p.equity / e0) * 100).toFixed(2)), lineStyle: { color: "#00D4AA", width: 2 }, areaStyle: { color: "rgba(0,212,170,0.10)" } },
          { name: "VN-Index (=100)", type: "line", showSymbol: false, smooth: true, data: pts.map((p) => +((p.vnindex / v0) * 100).toFixed(2)), lineStyle: { color: "#388BFF", width: 1.5, type: "dashed" } },
        ],
      }}
    />
  );
}
