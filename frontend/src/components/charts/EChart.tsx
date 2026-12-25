"use client";

import { useEffect, useRef } from "react";
import * as echarts from "echarts";
import { useUI } from "@/store/ui";

export type EChartsOption = echarts.EChartsOption;

/** Wrapper ECharts: tự resize, tự đổi màu chữ theo theme, hỗ trợ sự kiện click. */
export function EChart({ option, height = 300, className, onClick, notMerge = true }: { option: EChartsOption; height?: number | string; className?: string; onClick?: (params: echarts.ECElementEvent) => void; notMerge?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const inst = useRef<echarts.ECharts | null>(null);
  const theme = useUI((s) => s.theme);

  useEffect(() => {
    if (!ref.current) return;
    inst.current = echarts.init(ref.current, undefined, { renderer: "canvas" });
    const ro = new ResizeObserver(() => inst.current?.resize());
    ro.observe(ref.current);
    return () => {
      ro.disconnect();
      inst.current?.dispose();
      inst.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = inst.current;
    if (!chart) return;
    const text = theme === "dark" ? "#94A3B8" : "#64748B";
    const base: EChartsOption = {
      backgroundColor: "transparent",
      textStyle: { color: text, fontFamily: "inherit" },
      animationDuration: 400,
      tooltip: { backgroundColor: theme === "dark" ? "#111C2E" : "#fff", borderColor: theme === "dark" ? "#1F2D44" : "#DDE3EE", textStyle: { color: theme === "dark" ? "#F1F5F9" : "#0F172A", fontSize: 12 } },
    };
    chart.setOption({ ...base, ...option }, notMerge);
    chart.off("click");
    if (onClick) chart.on("click", onClick);
  }, [option, theme, onClick, notMerge]);

  return <div ref={ref} className={className} style={{ height, width: "100%" }} />;
}

export const axisStyle = (theme: "dark" | "light") => ({
  axisLine: { lineStyle: { color: theme === "dark" ? "#1F2D44" : "#DDE3EE" } },
  splitLine: { lineStyle: { color: theme === "dark" ? "#16243A" : "#EEF2F8" } },
  axisLabel: { color: theme === "dark" ? "#94A3B8" : "#64748B", fontSize: 11 },
});
