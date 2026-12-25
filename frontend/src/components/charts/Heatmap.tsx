"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { EChart, type EChartsOption } from "./EChart";
import { fmt, fmtMoney } from "@/lib/format";
import { stockHref } from "@/lib/routes";

export type HeatSector = { sector: string; market_cap: number; change_pct: number; value: number; children: HeatStock[] };
export type HeatStock = { ticker: string; name: string; market_cap: number; value: number; change_pct: number; foreign_net: number; ai_score: number; close: number; index_contribution: number };

function colorFor(pct: number): string {
  const c = Math.max(-7, Math.min(7, pct));
  if (Math.abs(c) < 0.05) return "#B89A1F";
  if (c > 0) {
    const t = Math.min(1, c / 7);
    return `rgb(${Math.round(20 + (0 - 20) * t)}, ${Math.round(90 + (200 - 90) * t)}, ${Math.round(70 + (120 - 70) * t)})`;
  }
  const t = Math.min(1, -c / 7);
  return `rgb(${Math.round(110 + (255 - 110) * t)}, ${Math.round(40 + (69 - 40) * t)}, ${Math.round(50 + (96 - 50) * t)})`;
}

function labelFmt(p: unknown): string {
  const d = p as { name: string; data?: { change?: number } };
  const ch = d.data?.change ?? 0;
  return `${d.name}  ${ch > 0 ? "+" : ""}${fmt(ch, 2)}%`;
}

/** Bản đồ nhiệt treemap: diện tích theo vốn hóa (hoặc GTGD), màu theo % thay đổi. Bấm vào mã để mở trang cổ phiếu. */
export function Heatmap({ sectors, sizeBy = "market_cap", height = 480 }: { sectors: HeatSector[]; sizeBy?: "market_cap" | "value"; height?: number }) {
  const router = useRouter();
  const option = useMemo<EChartsOption>(() => {
    const data = sectors.map((s) => ({
      name: s.sector,
      value: s.children.reduce((a, c) => a + (c[sizeBy] || 0), 0),
      change: s.change_pct,
      itemStyle: { borderColor: "transparent", gapWidth: 2, borderWidth: 0 },
      upperLabel: { show: true, height: 20, color: "#F1F5F9", fontSize: 11, formatter: labelFmt, backgroundColor: "rgba(0,0,0,0.35)" },
      children: s.children.map((c) => ({
        name: c.ticker,
        value: c[sizeBy] || 1,
        change: c.change_pct,
        extra: c,
        itemStyle: { color: colorFor(c.change_pct), borderColor: "rgba(8,15,28,0.8)", borderWidth: 1 },
      })),
    }));
    return {
      tooltip: {
        formatter: (p: unknown) => {
          const d = (p as { data: { name: string; change: number; extra?: HeatStock } }).data;
          if (!d.extra) return `<b>${d.name}</b> ${d.change > 0 ? "+" : ""}${fmt(d.change, 2)}%`;
          const e = d.extra;
          return `<b>${e.ticker}</b> – ${e.name}<br/>Giá: ${fmt(e.close)} (${e.change_pct > 0 ? "+" : ""}${fmt(e.change_pct, 2)}%)<br/>GTGD: ${fmtMoney(e.value)}<br/>Vốn hóa: ${fmtMoney(e.market_cap)}<br/>Khối ngoại ròng: ${fmtMoney(e.foreign_net)}<br/>Điểm AI: ${fmt(e.ai_score, 1)}<br/>Đóng góp chỉ số: ${e.index_contribution > 0 ? "+" : ""}${fmt(e.index_contribution, 3)} điểm`;
        },
      },
      series: [
        {
          type: "treemap",
          roam: false,
          nodeClick: false,
          breadcrumb: { show: false },
          width: "100%",
          height: "100%",
          top: 0, left: 0, right: 0, bottom: 0,
          label: { show: true, formatter: (p: unknown) => labelFmt(p).replace("  ", "\n"), color: "#fff", fontSize: 12, fontWeight: 600 },
          upperLabel: { show: true, height: 20 },
          levels: [{ itemStyle: { gapWidth: 3, borderColor: "transparent" } }, { itemStyle: { gapWidth: 1 } }],
          data,
        },
      ],
    };
  }, [sectors, sizeBy]);
  return (
    <EChart
      option={option}
      height={height}
      onClick={(p) => {
        const e = (p.data as { extra?: HeatStock })?.extra;
        if (e) router.push(stockHref(e.ticker));
      }}
    />
  );
}
