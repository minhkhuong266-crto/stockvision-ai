"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { getData } from "@/lib/api";
import { fmt, fmtDate, fmtPct, fmtVol } from "@/lib/format";
import { Card, Empty, ErrorBox, Explain, Loading } from "@/components/ui";
import { CandleChart, type Overlay, type PriceLine } from "@/components/charts/CandleChart";
import { EChart, axisStyle, type EChartsOption } from "@/components/charts/EChart";
import { useUI } from "@/store/ui";
import type { CandlesPayload, IndicatorKey, Indicators, Num, SignalOut } from "./types";

/* ------------------------------------------------------------------ cấu hình */
export const TIMEFRAMES = [
  ["1m", "1 phút"], ["5m", "5 phút"], ["15m", "15 phút"], ["30m", "30 phút"], ["1h", "1 giờ"], ["4h", "4 giờ"], ["1D", "Ngày"], ["1W", "Tuần"], ["1M", "Tháng"],
] as const;
export type Timeframe = (typeof TIMEFRAMES)[number][0];
const INTRADAY: Timeframe[] = ["1m", "5m", "15m", "30m", "1h", "4h"];

type OverlayKey = "ma10" | "ma20" | "ma50" | "ma200" | "ema20" | "ema50" | "bb" | "ichimoku" | "vwap" | "supertrend" | "sr" | "fib" | "signal";
const OVERLAY_LABELS: Record<OverlayKey, string> = {
  ma10: "MA10", ma20: "MA20", ma50: "MA50", ma200: "MA200", ema20: "EMA20", ema50: "EMA50", bb: "Bollinger", ichimoku: "Ichimoku", vwap: "VWAP20", supertrend: "Supertrend",
  sr: "Hỗ trợ/Kháng cự", fib: "Fibonacci", signal: "Vùng mua/Dừng lỗ/Mục tiêu",
};
type PaneKey = "rsi" | "macd" | "volume" | "mfi" | "adx" | "stoch" | "cmf" | "compare";
const PANE_LABELS: Record<PaneKey, string> = { rsi: "RSI", macd: "MACD", volume: "Khối lượng + OBV", mfi: "MFI", adx: "ADX / DI", stoch: "Stochastic", cmf: "CMF", compare: "So với VN-Index" };

const COLORS = {
  ma10: "#F5C542", ma20: "#388BFF", ma50: "#FF8C42", ma200: "#FF4560", ema20: "#00D4AA", ema50: "#D946EF", bb: "#94A3B8", ichi_conv: "#00C878", ichi_base: "#FF4560", ichi_a: "#7FDDB0", ichi_b: "#FF8C42",
  vwap: "#00D8FF", supertrend: "#F5C542", support: "#00C878", resistance: "#FF4560", fib: "#A78BFA", buy: "#388BFF", stop: "#FF4560", target: "#00C878",
};

function lastVal(arr: Num[] | undefined): Num {
  if (!arr) return null;
  for (let i = arr.length - 1; i >= 0; i--) {
    const v = arr[i];
    if (v !== null && v !== undefined && !Number.isNaN(v)) return v;
  }
  return null;
}

function timeLabel(t: string | number): string {
  if (typeof t === "number") {
    const d = new Date(t * 1000);
    return d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  }
  return t;
}

/* ------------------------------------------------------------------ hook dùng chung */
export function useCandles(ticker: string, tf: Timeframe, limit: number, enabled = true) {
  return useQuery({
    queryKey: ["candles", ticker, tf, limit],
    queryFn: () => getData<CandlesPayload>(`/api/stocks/${encodeURIComponent(ticker)}/candles?tf=${tf}&limit=${limit}`),
    enabled: !!ticker && enabled,
    refetchInterval: INTRADAY.includes(tf) ? 60_000 : false,
  });
}

/* ------------------------------------------------------------------ panel */
export function TechnicalPanel({ ticker, signal, height = 460, markers = [], defaultTf = "1D", showCompare = false }: {
  ticker: string;
  signal?: SignalOut | null;
  height?: number;
  markers?: { time: string | number; text: string; color: string; position: "aboveBar" | "belowBar" }[];
  defaultTf?: Timeframe;
  showCompare?: boolean;
}) {
  const theme = useUI((s) => s.theme);
  const [tf, setTf] = useState<Timeframe>(defaultTf);
  const [limit, setLimit] = useState(250);
  const [overlays, setOverlays] = useState<Set<OverlayKey>>(() => new Set<OverlayKey>(["ma20", "ma50", "sr", "signal"]));
  const [panes, setPanes] = useState<Set<PaneKey>>(() => new Set<PaneKey>(["rsi", "macd"]));

  const q = useCandles(ticker, tf, limit);
  const intraday = INTRADAY.includes(tf);
  const compareOn = showCompare && panes.has("compare") && !intraday && ticker !== "VNINDEX";
  const cmp = useCandles("VNINDEX", tf, limit, compareOn);

  const toggle = <K extends string>(set: Set<K>, k: K, setter: (s: Set<K>) => void) => {
    const n = new Set(set);
    if (n.has(k)) n.delete(k); else n.add(k);
    setter(n);
  };

  const data = q.data;
  const ind = useMemo<Indicators>(() => data?.indicators ?? {}, [data]);
  const hasInd = !!data && Object.keys(ind).length > 0;

  const candles = useMemo(() => data?.candles ?? [], [data]);

  const chartOverlays = useMemo<Overlay[]>(() => {
    if (!data || !hasInd) return [];
    const out: Overlay[] = [];
    const add = (key: IndicatorKey, name: string, color: string, extra?: Partial<Overlay>) => {
      const v = ind[key];
      if (v) out.push({ name, color, values: v, ...extra });
    };
    if (overlays.has("ma10")) add("ma10", "MA10", COLORS.ma10);
    if (overlays.has("ma20")) add("ma20", "MA20", COLORS.ma20);
    if (overlays.has("ma50")) add("ma50", "MA50", COLORS.ma50);
    if (overlays.has("ma200")) add("ma200", "MA200", COLORS.ma200, { lineWidth: 2 });
    if (overlays.has("ema20")) add("ema20", "EMA20", COLORS.ema20, { dashed: true });
    if (overlays.has("ema50")) add("ema50", "EMA50", COLORS.ema50, { dashed: true });
    if (overlays.has("bb")) { add("bb_up", "BB trên", COLORS.bb, { dashed: true }); add("bb_lo", "BB dưới", COLORS.bb, { dashed: true }); }
    if (overlays.has("ichimoku")) { add("ichi_conv", "Tenkan", COLORS.ichi_conv); add("ichi_base", "Kijun", COLORS.ichi_base); add("ichi_a", "Span A", COLORS.ichi_a, { dashed: true }); add("ichi_b", "Span B", COLORS.ichi_b, { dashed: true }); }
    if (overlays.has("vwap")) add("vwap20", "VWAP20", COLORS.vwap);
    if (overlays.has("supertrend")) add("supertrend", "Supertrend", COLORS.supertrend, { lineWidth: 2 });
    return out;
  }, [data, hasInd, ind, overlays]);

  const priceLines = useMemo<PriceLine[]>(() => {
    const out: PriceLine[] = [];
    const ov = data?.overlays;
    if (ov && overlays.has("sr")) {
      ov.support_resistance.support.forEach((s, i) => out.push({ price: s.price, color: COLORS.support, title: `HT${i + 1} (${s.touches})`, dashed: true }));
      ov.support_resistance.resistance.forEach((r, i) => out.push({ price: r.price, color: COLORS.resistance, title: `KC${i + 1} (${r.touches})`, dashed: true }));
    }
    if (ov && overlays.has("fib")) {
      Object.entries(ov.fibonacci).forEach(([k, v]) => { if (k !== "high" && k !== "low") out.push({ price: v, color: COLORS.fib, title: `Fib ${k}`, dashed: true }); });
    }
    if (signal && overlays.has("signal")) {
      const [lo, hi] = signal.buy_zone;
      if (lo) out.push({ price: lo, color: COLORS.buy, title: "Vùng mua dưới" });
      if (hi) out.push({ price: hi, color: COLORS.buy, title: "Vùng mua trên" });
      if (signal.stop_loss) out.push({ price: signal.stop_loss, color: COLORS.stop, title: "Dừng lỗ" });
      if (signal.target1) out.push({ price: signal.target1, color: COLORS.target, title: "Mục tiêu 1" });
      if (signal.target2) out.push({ price: signal.target2, color: COLORS.target, title: "Mục tiêu 2", dashed: true });
    }
    return out;
  }, [data, overlays, signal]);

  const xLabels = useMemo(() => candles.map((c) => timeLabel(c.time)), [candles]);
  const ax = axisStyle(theme);
  const base = (extra: Partial<EChartsOption>): EChartsOption => ({
    grid: { left: 52, right: 56, top: 24, bottom: 22 },
    tooltip: { trigger: "axis" },
    legend: { top: 0, textStyle: { fontSize: 10, color: theme === "dark" ? "#94A3B8" : "#64748B" }, icon: "roundRect", itemWidth: 10, itemHeight: 6 },
    xAxis: { type: "category", data: xLabels, ...ax, axisLabel: { ...ax.axisLabel, fontSize: 10, formatter: (v: string) => (v.length >= 10 ? v.slice(5) : v) } },
    dataZoom: [{ type: "inside" }],
    ...extra,
  });
  const line = (name: string, key: IndicatorKey, color: string, w = 1.5, dashed = false) => ({ name, type: "line" as const, data: ind[key] ?? [], showSymbol: false, lineStyle: { color, width: w, type: dashed ? ("dashed" as const) : ("solid" as const) }, itemStyle: { color } });
  const mark = (levels: number[]) => ({ silent: true, symbol: "none", lineStyle: { color: theme === "dark" ? "#334155" : "#CBD5E1", type: "dashed" as const }, data: levels.map((y) => ({ yAxis: y })) });

  const paneOptions: Partial<Record<PaneKey, EChartsOption>> = {};
  if (hasInd) {
    paneOptions.rsi = base({ yAxis: { type: "value", min: 0, max: 100, ...ax }, series: [{ ...line("RSI 14", "rsi", "#A78BFA"), markLine: mark([30, 70]) }] });
    paneOptions.macd = base({
      yAxis: { type: "value", ...ax, axisLabel: { ...ax.axisLabel, formatter: (v: number) => fmt(v, 0) } },
      series: [
        { name: "Histogram", type: "bar", data: (ind.macd_hist ?? []).map((v) => ({ value: v, itemStyle: { color: (v ?? 0) >= 0 ? "rgba(0,200,120,0.7)" : "rgba(255,69,96,0.7)" } })) },
        line("MACD", "macd", "#388BFF"), line("Signal", "macd_signal", "#F5C542"),
      ],
    });
    paneOptions.volume = base({
      yAxis: [{ type: "value", ...ax, axisLabel: { ...ax.axisLabel, formatter: (v: number) => fmtVol(v) } }, { type: "value", ...ax, splitLine: { show: false }, axisLabel: { ...ax.axisLabel, formatter: (v: number) => fmtVol(v) } }],
      series: [
        { name: "Khối lượng", type: "bar", data: candles.map((c) => ({ value: c.volume, itemStyle: { color: c.close >= c.open ? "rgba(0,200,120,0.5)" : "rgba(255,69,96,0.5)" } })) },
        { ...line("OBV", "obv", "#00D4AA"), yAxisIndex: 1 },
      ],
    });
    paneOptions.mfi = base({ yAxis: { type: "value", min: 0, max: 100, ...ax }, series: [{ ...line("MFI 14", "mfi", "#00D8FF"), markLine: mark([20, 80]) }] });
    paneOptions.adx = base({ yAxis: { type: "value", min: 0, ...ax }, series: [{ ...line("ADX", "adx", "#F5C542", 2), markLine: mark([25]) }, line("+DI", "plus_di", "#00C878"), line("-DI", "minus_di", "#FF4560")] });
    paneOptions.stoch = base({ yAxis: { type: "value", min: 0, max: 100, ...ax }, series: [{ ...line("%K", "stoch_k", "#388BFF"), markLine: mark([20, 80]) }, line("%D", "stoch_d", "#FF8C42")] });
    paneOptions.cmf = base({ yAxis: { type: "value", ...ax }, series: [{ name: "CMF 20", type: "line", data: ind.cmf ?? [], showSymbol: false, lineStyle: { color: "#7FDDB0" }, areaStyle: { color: "rgba(127,221,176,0.15)" }, markLine: mark([0]) }] });
  }
  if (compareOn && cmp.data) {
    const byDate = new Map<string, number>();
    cmp.data.candles.forEach((c) => byDate.set(String(c.time), c.close));
    const firstStock = candles.find((c) => byDate.has(String(c.time)));
    const firstIdx = firstStock ? byDate.get(String(firstStock.time)) : undefined;
    if (firstStock && firstIdx) {
      const stockSeries = candles.map((c) => +((c.close / firstStock.close - 1) * 100).toFixed(2));
      const idxSeries = candles.map((c) => { const v = byDate.get(String(c.time)); return v ? +((v / firstIdx - 1) * 100).toFixed(2) : null; });
      const rs = candles.map((_, i) => (idxSeries[i] === null ? null : +(stockSeries[i] - (idxSeries[i] as number)).toFixed(2)));
      paneOptions.compare = base({
        tooltip: { trigger: "axis", valueFormatter: (v) => fmtPct(v as number) },
        yAxis: { type: "value", ...ax, axisLabel: { ...ax.axisLabel, formatter: (v: number) => `${v}%` } },
        series: [
          { name: `${ticker} (% từ đầu kỳ)`, type: "line", data: stockSeries, showSymbol: false, lineStyle: { color: "#00D4AA", width: 2 } },
          { name: "VN-Index (% từ đầu kỳ)", type: "line", data: idxSeries, showSymbol: false, lineStyle: { color: "#94A3B8", width: 1.5 } },
          { name: "Chênh lệch (RS)", type: "line", data: rs, showSymbol: false, lineStyle: { color: "#F5C542", width: 1, type: "dashed" }, markLine: mark([0]) },
        ],
      });
    }
  }

  // ---- bảng tóm tắt chỉ báo
  const lastClose = candles.length ? candles[candles.length - 1].close : null;
  const rsi = lastVal(ind.rsi), macdH = lastVal(ind.macd_hist), adx = lastVal(ind.adx), pdi = lastVal(ind.plus_di), mdi = lastVal(ind.minus_di), atr = lastVal(ind.atr);
  const stK = lastVal(ind.stoch_k), stD = lastVal(ind.stoch_d), cmf = lastVal(ind.cmf), mfi = lastVal(ind.mfi), stDir = lastVal(ind.st_dir), st = lastVal(ind.supertrend), vwap = lastVal(ind.vwap20);
  const bbUp = lastVal(ind.bb_up), bbLo = lastVal(ind.bb_lo);
  const rows: { name: string; value: string; state: string; cls: string }[] = hasInd ? [
    { name: "RSI (14)", value: fmt(rsi, 1), state: rsi === null ? "–" : rsi >= 70 ? "Quá mua" : rsi <= 30 ? "Quá bán" : rsi >= 50 ? "Trung tính – nghiêng tăng" : "Trung tính – nghiêng giảm", cls: rsi === null ? "" : rsi >= 70 ? "t-ref" : rsi <= 30 ? "t-down" : "" },
    { name: "MACD histogram", value: fmt(macdH, 2), state: macdH === null ? "–" : macdH > 0 ? "Động lượng dương" : "Động lượng âm", cls: macdH === null ? "" : macdH > 0 ? "t-up" : "t-down" },
    { name: "ADX / +DI / -DI", value: `${fmt(adx, 1)} / ${fmt(pdi, 1)} / ${fmt(mdi, 1)}`, state: adx === null ? "–" : `${adx >= 25 ? "Xu hướng mạnh" : "Xu hướng yếu"}${pdi !== null && mdi !== null ? (pdi > mdi ? ", phe mua chiếm ưu thế" : ", phe bán chiếm ưu thế") : ""}`, cls: pdi !== null && mdi !== null ? (pdi > mdi ? "t-up" : "t-down") : "" },
    { name: "ATR (14)", value: `${fmt(atr, 0)}${atr !== null && lastClose ? ` (${fmt((atr / lastClose) * 100, 2)}%)` : ""}`, state: atr !== null && lastClose ? ((atr / lastClose) * 100 > 3.5 ? "Biến động cao" : (atr / lastClose) * 100 > 2 ? "Biến động trung bình" : "Biến động thấp") : "–", cls: "" },
    { name: "Stochastic %K / %D", value: `${fmt(stK, 1)} / ${fmt(stD, 1)}`, state: stK === null ? "–" : stK >= 80 ? "Quá mua" : stK <= 20 ? "Quá bán" : "Trung tính", cls: stK === null ? "" : stK >= 80 ? "t-ref" : stK <= 20 ? "t-down" : "" },
    { name: "CMF (20)", value: fmt(cmf, 3), state: cmf === null ? "–" : cmf > 0.05 ? "Tiền vào" : cmf < -0.05 ? "Tiền ra" : "Cân bằng", cls: cmf === null ? "" : cmf > 0.05 ? "t-up" : cmf < -0.05 ? "t-down" : "" },
    { name: "MFI (14)", value: fmt(mfi, 1), state: mfi === null ? "–" : mfi >= 80 ? "Quá mua" : mfi <= 20 ? "Quá bán" : "Trung tính", cls: mfi === null ? "" : mfi >= 80 ? "t-ref" : mfi <= 20 ? "t-down" : "" },
    { name: "Supertrend (10, 3)", value: fmt(st, 0), state: st === null || stDir === null ? "Chưa tính được" : stDir > 0 ? "Xu hướng tăng" : "Xu hướng giảm", cls: st === null || stDir === null ? "text-muted" : stDir > 0 ? "t-up" : "t-down" },
    { name: "VWAP20", value: fmt(vwap, 0), state: vwap !== null && lastClose ? (lastClose > vwap ? "Giá trên VWAP" : "Giá dưới VWAP") : "–", cls: vwap !== null && lastClose ? (lastClose > vwap ? "t-up" : "t-down") : "" },
    { name: "Bollinger (20, 2)", value: `${fmt(bbLo, 0)} – ${fmt(bbUp, 0)}`, state: bbUp !== null && bbLo !== null && lastClose ? (lastClose > bbUp ? "Vượt dải trên" : lastClose < bbLo ? "Thủng dải dưới" : `Vị trí ${fmt(((lastClose - bbLo) / (bbUp - bbLo)) * 100, 0)}% trong dải`) : "–", cls: "" },
  ] : [];

  const ov = data?.overlays;
  const limitOpts = intraday ? [100, 250, 500] : [120, 250, 500];

  return (
    <div className="space-y-3">
      {/* Thanh điều khiển */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-0.5 rounded-lg bg-card-2 p-0.5">
          {TIMEFRAMES.map(([k, l]) => (
            <button key={k} onClick={() => setTf(k)} title={l} className={clsx("px-2 py-1 rounded-md text-xs", tf === k ? "bg-brand/20 text-brand font-semibold" : "text-muted hover:text-text")}>{k}</button>
          ))}
        </div>
        <select className="input !w-auto !py-1 text-xs" value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
          {limitOpts.map((n) => <option key={n} value={n}>{n} nến</option>)}
        </select>
        {data?.note && <span className="text-[11px] text-muted">{data.note}</span>}
      </div>
      <div className="flex flex-wrap gap-1">
        {(Object.keys(OVERLAY_LABELS) as OverlayKey[]).map((k) => {
          const disabled = intraday && k !== "signal";
          return (
            <button key={k} disabled={disabled} onClick={() => toggle(overlays, k, setOverlays)} title={disabled ? "Chỉ báo chưa tính cho khung trong phiên" : undefined} className={clsx("pill border text-[11px]", overlays.has(k) && !disabled ? "border-brand/60 bg-brand/15 text-brand" : "border-border text-muted", disabled && "opacity-40 cursor-not-allowed")}>
              {OVERLAY_LABELS[k]}
            </button>
          );
        })}
      </div>

      {q.isLoading && <div className="skeleton" style={{ height }} />}
      {q.error && <ErrorBox error={q.error} />}
      {data && candles.length === 0 && <Empty text="Không có dữ liệu nến cho khung thời gian này" />}
      {data && candles.length > 0 && <CandleChart candles={candles} overlays={chartOverlays} priceLines={priceLines} height={height} intraday={intraday} markers={markers} />}

      {/* Các khung chỉ báo phụ */}
      {data && (
        <>
          <div className="flex flex-wrap gap-1 items-center">
            <span className="text-xs text-muted mr-1">Khung phụ:</span>
            {(Object.keys(PANE_LABELS) as PaneKey[]).filter((k) => k !== "compare" || showCompare).map((k) => (
              <button key={k} disabled={!hasInd} onClick={() => toggle(panes, k, setPanes)} className={clsx("pill border text-[11px]", panes.has(k) && hasInd ? "border-blue/60 bg-blue/15 text-blue" : "border-border text-muted", !hasInd && "opacity-40 cursor-not-allowed")}>
                {PANE_LABELS[k]}
              </button>
            ))}
          </div>
          {!hasInd && <p className="text-xs text-muted">Khung trong phiên chỉ có nến và khối lượng; chỉ báo kỹ thuật được tính trên khung Ngày/Tuần/Tháng.</p>}
          {hasInd && (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
              {(Object.keys(PANE_LABELS) as PaneKey[]).filter((k) => panes.has(k) && paneOptions[k]).map((k) => (
                <Card key={k} title={k === "compare" ? <span>So sánh với VN-Index <span className="text-muted font-normal">(tính từ hai chuỗi giá đóng cửa, chuẩn hóa về đầu kỳ)</span></span> : <Explain term={k === "rsi" ? "RSI" : k === "macd" ? "MACD" : k === "cmf" ? "CMF" : PANE_LABELS[k]}>{PANE_LABELS[k]}</Explain>} padded={false}>
                  <EChart option={paneOptions[k]!} height={170} />
                </Card>
              ))}
              {panes.has("compare") && compareOn && cmp.isLoading && <Card title="So sánh với VN-Index"><Loading rows={3} /></Card>}
            </div>
          )}
        </>
      )}

      {/* Bảng tóm tắt + vùng giá */}
      {hasInd && data && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-3">
          <Card title="Tóm tắt chỉ báo" subtitle={`Giá trị tại nến cuối (${xLabels[xLabels.length - 1] ?? ""})`} className="xl:col-span-2" padded={false}>
            <div className="overflow-x-auto">
              <table className="table-base [&_td]:py-1.5">
                <thead><tr><th>Chỉ báo</th><th className="text-right">Giá trị</th><th>Trạng thái</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.name}><td className="font-medium">{r.name}</td><td className="text-right num">{r.value}</td><td className={clsx("text-xs", r.cls)}>{r.state}</td></tr>
                  ))}
                  <tr>
                    <td className="font-medium">Mẫu hình nến (3 phiên cuối)</td>
                    <td className="text-right num">{ov?.patterns.length ?? 0}</td>
                    <td className="text-xs">{ov && ov.patterns.length > 0 ? ov.patterns.map((p) => `${p.pattern} (${p.bias}, ${fmtDate(p.date)})`).join("; ") : "Không nhận diện mẫu hình đảo chiều"}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Card>
          <div className="space-y-3">
            {ov && (
              <Card title="Hỗ trợ / Kháng cự" subtitle="Gom cụm đỉnh/đáy 120 phiên; số trong ngoặc là số lần chạm">
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <div className="text-muted mb-1">Kháng cự</div>
                    {ov.support_resistance.resistance.length === 0 && <div className="text-muted">–</div>}
                    {ov.support_resistance.resistance.map((r, i) => <div key={i} className="num t-down">{fmt(r.price, 0)} <span className="text-muted">({r.touches})</span></div>)}
                  </div>
                  <div>
                    <div className="text-muted mb-1">Hỗ trợ</div>
                    {ov.support_resistance.support.length === 0 && <div className="text-muted">–</div>}
                    {ov.support_resistance.support.map((s, i) => <div key={i} className="num t-up">{fmt(s.price, 0)} <span className="text-muted">({s.touches})</span></div>)}
                  </div>
                </div>
                <div className="mt-2 text-xs text-muted">Fibonacci (đỉnh {fmt(ov.fibonacci.high, 0)} – đáy {fmt(ov.fibonacci.low, 0)}): {Object.entries(ov.fibonacci).filter(([k]) => k.endsWith("%")).map(([k, v]) => `${k} = ${fmt(v, 0)}`).join(" · ")}</div>
              </Card>
            )}
            {ov && (
              <Card title="Vùng giá & sự kiện" subtitle="Tích lũy/phân phối, phá vỡ, khoảng trống giá, đường xu hướng (120 phiên)">
                <div className="space-y-1.5 text-xs">
                  {ov.zones.zones.length === 0 && ov.zones.breakouts.length === 0 && ov.zones.gaps.length === 0 && <div className="text-muted">Không phát hiện vùng đáng chú ý</div>}
                  {ov.zones.zones.map((z, i) => (
                    <div key={`z${i}`} className="flex justify-between gap-2"><span className={z.kind.startsWith("tích") ? "t-up" : "t-ref"}>Vùng {z.kind}</span><span className="num text-muted">{fmtDate(z.from)} → {fmtDate(z.to)} · {fmt(z.low, 0)}–{fmt(z.high, 0)}</span></div>
                  ))}
                  {ov.zones.breakouts.map((b, i) => (
                    <div key={`b${i}`} className="flex justify-between gap-2"><span className={b.type.includes("xuống") ? "t-down" : "t-up"}>{b.type}</span><span className="num text-muted">{fmtDate(b.date)} · {fmt(b.price, 0)}</span></div>
                  ))}
                  {ov.zones.gaps.map((g, i) => (
                    <div key={`g${i}`} className="flex justify-between gap-2"><span className={g.type.includes("giảm") ? "t-down" : "t-up"}>{g.type}</span><span className="num text-muted">{fmtDate(g.date)} · {fmt(g.from, 0)}–{fmt(g.to, 0)}</span></div>
                  ))}
                  <div className="flex justify-between gap-2 pt-1 border-t border-border"><span>Đường xu hướng đáy 60 phiên</span><span className={clsx("num", ov.zones.trendline.direction === "tăng" ? "t-up" : "t-down")}>{ov.zones.trendline.direction} · {fmt(ov.zones.trendline.from_price, 0)} → {fmt(ov.zones.trendline.to_price, 0)}</span></div>
                </div>
              </Card>
            )}
          </div>
          {ov && ov.volume_profile.length > 0 && (
            <Card title="Hồ sơ khối lượng (120 phiên)" subtitle="Khối lượng giao dịch theo vùng giá; vùng đậm là POC (giá tập trung nhiều nhất)" className="xl:col-span-3" padded={false}>
              <EChart
                height={220}
                option={{
                  grid: { left: 70, right: 20, top: 10, bottom: 24 },
                  tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, valueFormatter: (v) => fmtVol(v as number) },
                  xAxis: { type: "value", ...ax, axisLabel: { ...ax.axisLabel, formatter: (v: number) => fmtVol(v) } },
                  yAxis: { type: "category", data: ov.volume_profile.map((b) => fmt(b.price_from, 0)), ...ax, axisLabel: { ...ax.axisLabel, fontSize: 9 } },
                  series: [{ type: "bar", name: "Khối lượng", data: ov.volume_profile.map((b) => ({ value: b.volume, itemStyle: { color: b.is_poc ? "#F5C542" : "rgba(56,139,255,0.55)" } })), barCategoryGap: "15%" }],
                }}
              />
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
