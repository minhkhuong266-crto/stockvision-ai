"use client";

import { useMemo } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { AlertTriangle, ArrowRight } from "lucide-react";
import { apiGet, getData, type Envelope } from "@/lib/api";
import { changeClass, fmt, fmtDate, fmtPct, SIGNAL_COLORS, SIGNAL_LABELS, STATUS_LABELS } from "@/lib/format";
import { Badge, Card, DataTable, DemoBadge, Empty, ErrorBox, Loading, PageHeader, StatTile, TickerLink, type Column } from "@/components/ui";
import { EChart, axisStyle, type EChartsOption } from "@/components/charts/EChart";
import { useUI } from "@/store/ui";

/* ------------------------------------------------------------------ kiểu dữ liệu (backend/app/analysis/signals.py:performance_report) */
type Stats = { n: number; win_rate?: number; avg_return?: number; avg_win?: number; avg_loss?: number; profit_factor?: number | null; expectancy?: number; best?: number; worst?: number };
type MonthStats = Stats & { month: string };
type Horizon = { horizon: number; calibrated: boolean; oos?: { samples: number; accuracy: number; baseline_accuracy: number; gain: number }; reason: string | null };
type Performance = { overall: Stats; open: number; total: number; by_strategy: Record<string, Stats>; by_month: MonthStats[]; by_status: Record<string, number>; note: string; forecast: { available: boolean; model?: string; horizons?: Horizon[]; note?: string } };
type Signal = {
  id: string; ticker: string; signal_type: string; signal_name: string; strategy: string; strategy_name: string | null; bar_date: string; price: number; target1: number | null; target2: number | null; stop_loss: number | null; rr_ratio: number | null;
  status: string; closed_at: string | null; close_price: number | null; result_pct: number | null; outcome: string | null; name?: string; sector?: string;
};
type SignalList = { items: Signal[] };
type StrategyRow = Stats & { key: string; name: string };

/** Tên 14 chiến lược theo backend/app/analysis/strategies.py */
const STRATEGY_LABELS: Record<string, string> = {
  breakout: "Breakout – Vượt nền", pullback: "Pullback – Điều chỉnh trong xu hướng tăng", retest: "Retest – Kiểm định lại vùng phá vỡ", trend_following: "Trend Following – Theo xu hướng", momentum: "Momentum – Động lượng",
  mean_reversion: "Mean Reversion – Hồi quy về trung bình", canslim: "CANSLIM", sepa: "SEPA", vcp: "VCP", wyckoff: "Wyckoff", growth: "Đầu tư tăng trưởng", value: "Đầu tư giá trị", dividend: "Đầu tư cổ tức", sector_wave: "Giao dịch theo sóng ngành",
};
const STATUS_COLORS: Record<string, string> = { open: "#388BFF", target1: "#7FDDB0", target2: "#00C878", stopped: "#FF4560", expired: "#94A3B8" };
const OUTCOME: Record<string, { label: string; color: string }> = { correct: { label: "Đúng", color: "var(--up)" }, wrong: { label: "Sai", color: "var(--down)" }, neutral: { label: "Hòa", color: "var(--ref)" } };
const CLOSED = new Set(["target2", "stopped", "expired"]);

const pf = (v: number | null | undefined) => (v === null || v === undefined ? "–" : fmt(v, 2));

export default function AiPerformancePage() {
  const theme = useUI((s) => s.theme);
  const axis = useMemo(() => axisStyle(theme), [theme]);
  const perf = useQuery({ queryKey: ["performance"], queryFn: () => apiGet<Envelope<Performance>>("/api/performance") });
  const recent = useQuery({ queryKey: ["signals", "closed-recent"], queryFn: () => getData<SignalList>("/api/signals?days=120&limit=500") });
  const meta = perf.data?.meta;
  const p = perf.data?.data;

  const strategyRows = useMemo<StrategyRow[]>(() => Object.entries(p?.by_strategy ?? {}).map(([key, s]) => ({ key, name: STRATEGY_LABELS[key] ?? key, ...s })), [p]);
  const closedRecent = useMemo(() => (recent.data?.items ?? []).filter((s) => CLOSED.has(s.status) && s.result_pct !== null).sort((a, b) => (b.closed_at ?? "").localeCompare(a.closed_at ?? "")).slice(0, 40), [recent.data]);

  const statusOption = useMemo<EChartsOption | null>(() => {
    if (!p) return null;
    const keys = Object.keys(p.by_status);
    return {
      grid: { left: 8, right: 8, top: 8, bottom: 8, containLabel: true },
      xAxis: { type: "category", data: keys.map((k) => STATUS_LABELS[k] ?? k), ...axis, axisLabel: { ...axis.axisLabel, interval: 0, fontSize: 10 } },
      yAxis: { type: "value", ...axis, minInterval: 1 },
      series: [{ type: "bar", data: keys.map((k) => ({ value: p.by_status[k], itemStyle: { color: STATUS_COLORS[k] ?? "#94A3B8", borderRadius: [4, 4, 0, 0] } })), barWidth: 40, label: { show: true, position: "top", color: "#94A3B8" } }],
      tooltip: { trigger: "axis", valueFormatter: (v) => `${fmt(v as number)} tín hiệu` },
    };
  }, [p, axis]);

  const monthOption = useMemo<EChartsOption | null>(() => {
    if (!p) return null;
    const m = p.by_month;
    return {
      grid: { left: 44, right: 44, top: 28, bottom: 28 },
      legend: { top: 0, textStyle: { color: "#94A3B8", fontSize: 11 } },
      xAxis: { type: "category", data: m.map((x) => x.month), ...axis, axisLabel: { ...axis.axisLabel, fontSize: 10 } },
      yAxis: [
        { type: "value", name: "% TB", nameTextStyle: { color: "#94A3B8", fontSize: 10 }, ...axis, axisLabel: { ...axis.axisLabel, formatter: "{value}%" } },
        { type: "value", name: "Tỷ lệ thắng", nameTextStyle: { color: "#94A3B8", fontSize: 10 }, min: 0, max: 100, ...axis, splitLine: { show: false }, axisLabel: { ...axis.axisLabel, formatter: "{value}%" } },
      ],
      series: [
        { type: "bar", name: "Lợi nhuận TB mỗi tín hiệu", data: m.map((x) => ({ value: x.avg_return ?? 0, itemStyle: { color: (x.avg_return ?? 0) >= 0 ? "#00C878" : "#FF4560", borderRadius: 3 } })), barWidth: 18 },
        { type: "line", name: "Tỷ lệ thắng", yAxisIndex: 1, data: m.map((x) => x.win_rate ?? 0), symbolSize: 6, lineStyle: { color: "#F5C542" }, itemStyle: { color: "#F5C542" } },
      ],
      tooltip: { trigger: "axis", formatter: (prm) => {
        const arr = Array.isArray(prm) ? prm : [prm];
        const first = arr[0] as { axisValue?: string; dataIndex?: number };
        const row = m[first.dataIndex ?? 0];
        return `<b>${first.axisValue}</b> · ${row?.n ?? 0} tín hiệu đóng<br/>Lợi nhuận TB: ${fmtPct(row?.avg_return)}<br/>Tỷ lệ thắng: ${fmt(row?.win_rate, 1)}%<br/>Hệ số lợi nhuận: ${pf(row?.profit_factor)}`;
      } },
    };
  }, [p, axis]);

  const strategyCols: Column<StrategyRow>[] = [
    { key: "name", label: "Chiến lược", render: (r) => <span className="font-medium">{r.name}</span> },
    { key: "n", label: "Số tín hiệu đóng", align: "right" },
    { key: "win_rate", label: "Tỷ lệ thắng", align: "right", render: (r) => <span className={r.win_rate !== undefined ? (r.win_rate >= 50 ? "t-up" : r.win_rate < 35 ? "t-down" : "") : ""}>{r.win_rate !== undefined ? `${fmt(r.win_rate, 1)}%` : "–"}</span> },
    { key: "avg_return", label: "LN trung bình", align: "right", render: (r) => <span className={changeClass(r.avg_return)}>{fmtPct(r.avg_return)}</span> },
    { key: "avg_win", label: "Lãi TB khi đúng", align: "right", render: (r) => <span className="t-up">{fmtPct(r.avg_win)}</span> },
    { key: "avg_loss", label: "Lỗ TB khi sai", align: "right", render: (r) => <span className="t-down">{fmtPct(r.avg_loss)}</span> },
    { key: "profit_factor", label: "Hệ số LN", align: "right", render: (r) => <span className={clsx(r.profit_factor && r.profit_factor >= 1.5 ? "t-up font-semibold" : r.profit_factor !== null && r.profit_factor !== undefined && r.profit_factor < 1 ? "t-down" : "")}>{pf(r.profit_factor)}</span> },
    { key: "best", label: "Tốt nhất", align: "right", render: (r) => <span className="t-up">{fmtPct(r.best)}</span> },
    { key: "worst", label: "Xấu nhất", align: "right", render: (r) => <span className="t-down">{fmtPct(r.worst)}</span> },
  ];

  const monthCols: Column<MonthStats>[] = [
    { key: "month", label: "Tháng" },
    { key: "n", label: "Đóng", align: "right" },
    { key: "win_rate", label: "Thắng", align: "right", render: (r) => `${fmt(r.win_rate, 1)}%` },
    { key: "avg_return", label: "LN TB", align: "right", render: (r) => <span className={changeClass(r.avg_return)}>{fmtPct(r.avg_return)}</span> },
    { key: "profit_factor", label: "Hệ số LN", align: "right", render: (r) => pf(r.profit_factor) },
    { key: "best", label: "Tốt nhất", align: "right", render: (r) => <span className="t-up">{fmtPct(r.best)}</span> },
    { key: "worst", label: "Xấu nhất", align: "right", render: (r) => <span className="t-down">{fmtPct(r.worst)}</span> },
  ];

  const recentCols: Column<Signal>[] = [
    { key: "closed_at", label: "Ngày đóng", render: (s) => <span className="num text-xs">{fmtDate(s.closed_at)}</span> },
    { key: "bar_date", label: "Ngày phát", render: (s) => <span className="num text-xs text-muted">{fmtDate(s.bar_date)}</span> },
    { key: "ticker", label: "Mã", render: (s) => <div><TickerLink ticker={s.ticker} /><div className="text-[10px] text-muted truncate max-w-32">{s.name ?? ""}</div></div> },
    { key: "signal_type", label: "Loại", render: (s) => <span className="text-xs" style={{ color: SIGNAL_COLORS[s.signal_type] }}>{SIGNAL_LABELS[s.signal_type] ?? s.signal_name}</span> },
    { key: "strategy", label: "Chiến lược", render: (s) => <span className="text-xs">{s.strategy_name ?? STRATEGY_LABELS[s.strategy] ?? s.strategy}</span> },
    { key: "price", label: "Giá vào", align: "right", render: (s) => fmt(s.price) },
    { key: "close_price", label: "Giá đóng", align: "right", render: (s) => fmt(s.close_price) },
    { key: "result_pct", label: "Kết quả", align: "right", render: (s) => <span className={clsx("font-semibold", changeClass(s.result_pct))}>{fmtPct(s.result_pct)}</span> },
    { key: "status", label: "Trạng thái", render: (s) => <Badge color={STATUS_COLORS[s.status] ?? "var(--muted)"}>{STATUS_LABELS[s.status] ?? s.status}</Badge> },
    { key: "outcome", label: "Đánh giá", render: (s) => s.outcome && OUTCOME[s.outcome] ? <Badge color={OUTCOME[s.outcome].color}>{OUTCOME[s.outcome].label}</Badge> : <span className="text-muted">–</span> },
  ];

  return (
    <div className="space-y-4">
      <PageHeader title="Hiệu suất AI" desc="Kiểm chứng công khai: tín hiệu mua (thăm dò/xác nhận) đã đóng được thống kê theo chiến lược, theo tháng và theo trạng thái." right={<DemoBadge isDemo={meta?.is_demo} asOf={meta?.as_of} />} />

      <div className="rounded-lg border border-ref/40 bg-ref/10 text-sm px-3 py-2 flex gap-2 items-start">
        <AlertTriangle size={16} className="text-ref mt-0.5 shrink-0" />
        <span>
          <b className="text-ref">Lưu ý trung thực.</b> {p?.note ?? "Kết quả tính theo giá mục tiêu/dừng lỗ lý thuyết, chưa gồm phí, thuế, trượt giá."}
          {meta?.is_demo && <> Ở chế độ <b>DEMO</b>, toàn bộ giá và tín hiệu là dữ liệu mô phỏng sinh theo seed – con số dưới đây chỉ minh họa cách hệ thống kiểm chứng, <b>không phản ánh hiệu quả thật</b>.</>}
          {" "}Hiệu suất quá khứ không bảo đảm kết quả tương lai.
        </span>
      </div>

      {perf.isLoading && <Card><Loading rows={6} /></Card>}
      {perf.error && <ErrorBox error={perf.error} />}

      {p && (
        <>
          {p.overall.n === 0 && <Card><Empty text="Chưa có tín hiệu nào đóng để thống kê" /></Card>}
          <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-2">
            <StatTile label="Tín hiệu đã đóng" value={fmt(p.overall.n)} sub={`${fmt(p.open)} đang mở · ${fmt(p.total)} tổng`} />
            <StatTile label="Tỷ lệ thắng" value={p.overall.win_rate !== undefined ? `${fmt(p.overall.win_rate, 1)}%` : "–"} valueClass={p.overall.win_rate !== undefined && p.overall.win_rate >= 50 ? "t-up" : "t-ref"} sub="tín hiệu có kết quả > 0" />
            <StatTile label="LN trung bình / tín hiệu" value={fmtPct(p.overall.avg_return)} valueClass={changeClass(p.overall.avg_return)} sub="kỳ vọng (expectancy)" />
            <StatTile label="Lãi TB khi đúng" value={fmtPct(p.overall.avg_win)} valueClass="t-up" />
            <StatTile label="Lỗ TB khi sai" value={fmtPct(p.overall.avg_loss)} valueClass="t-down" />
            <StatTile label="Hệ số lợi nhuận" value={pf(p.overall.profit_factor)} valueClass={p.overall.profit_factor && p.overall.profit_factor >= 1 ? "t-up" : "t-down"} sub="tổng lãi / tổng lỗ" />
            <StatTile label="Tốt nhất" value={fmtPct(p.overall.best)} valueClass="t-up" />
            <StatTile label="Xấu nhất" value={fmtPct(p.overall.worst)} valueClass="t-down" />
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
            <Card title="Phân bố trạng thái tín hiệu" subtitle="Đang mở, đạt mục tiêu 1, đạt mục tiêu 2, cắt lỗ, hết hiệu lực">
              {statusOption && <EChart option={statusOption} height={240} />}
            </Card>
            <Card className="xl:col-span-2" title="Hiệu suất theo tháng phát tín hiệu" subtitle="Lợi nhuận trung bình mỗi tín hiệu đã đóng (cột) và tỷ lệ thắng (đường). Backend chưa cung cấp chuỗi lợi nhuận tích lũy theo phiên.">
              {p.by_month.length === 0 ? <Empty /> : monthOption && <EChart option={monthOption} height={240} />}
            </Card>
          </div>

          <Card title="Hiệu suất theo chiến lược" subtitle="Chỉ tính tín hiệu mua đã đóng (đạt mục tiêu 2, cắt lỗ hoặc hết hiệu lực). Chiến lược có ít mẫu (n nhỏ) chưa đủ ý nghĩa thống kê." right={<Link href="/signals" className="btn-ghost !py-1 text-xs">Xem tín hiệu <ArrowRight size={12} /></Link>}>
            {strategyRows.length === 0 ? <Empty /> : <DataTable rows={strategyRows} columns={strategyCols} rowKey={(r) => r.key} defaultSort="n" compact />}
            <div className="text-xs text-muted mt-2">Thống kê theo <b>loại tín hiệu</b> (11 loại) chưa được backend cung cấp trong <code>/api/performance</code>; hiện chỉ có theo chiến lược, theo tháng và theo trạng thái.</div>
          </Card>

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
            <Card title="Theo tháng" subtitle="Nhóm theo tháng phát tín hiệu">
              {p.by_month.length === 0 ? <Empty /> : <DataTable rows={p.by_month} columns={monthCols} rowKey={(r) => r.month} defaultSort="month" compact pageSize={24} />}
            </Card>
            <Card className="xl:col-span-2" title="Độ tin cậy dự báo chỉ số" subtitle="Kiểm định ngoài mẫu của mô hình dự báo VN-Index theo kỳ hạn – xác suất chỉ hiển thị khi vượt mức cơ sở" right={<Link href="/market" className="btn-ghost !py-1 text-xs">Dự báo <ArrowRight size={12} /></Link>}>
              {!p.forecast.available && <Empty text="Mô hình dự báo chưa khả dụng" />}
              {p.forecast.available && p.forecast.horizons && (
                <div className="overflow-x-auto">
                  <table className="table-base [&_td]:py-1.5">
                    <thead><tr><th>Kỳ hạn</th><th className="text-right">Mẫu</th><th className="text-right">Độ chính xác</th><th className="text-right">Cơ sở</th><th className="text-right">Chênh</th><th>Trạng thái</th></tr></thead>
                    <tbody>
                      {p.forecast.horizons.map((h) => (
                        <tr key={h.horizon}>
                          <td className="font-medium">{h.horizon} phiên</td>
                          <td className="text-right num">{h.oos ? fmt(h.oos.samples) : "–"}</td>
                          <td className="text-right num">{h.oos ? `${fmt(h.oos.accuracy * 100, 1)}%` : "–"}</td>
                          <td className="text-right num">{h.oos ? `${fmt(h.oos.baseline_accuracy * 100, 1)}%` : "–"}</td>
                          <td className={clsx("text-right num", h.oos && changeClass(h.oos.gain))}>{h.oos ? fmtPct(h.oos.gain * 100, 1) : "–"}</td>
                          <td>{h.calibrated ? <Badge color="var(--up)">Đủ tin cậy – hiển thị xác suất</Badge> : <Badge color="var(--muted)">Chưa đủ tin cậy</Badge>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="text-xs text-muted mt-2">{p.forecast.model} · {p.forecast.note}</div>
                </div>
              )}
            </Card>
          </div>

          <Card title="Tín hiệu đóng gần đây" subtitle="40 tín hiệu mua đóng gần nhất trong 120 ngày (đạt mục tiêu 2, cắt lỗ, hết hiệu lực) – mỗi tín hiệu có mã định danh, kiểm tra lại được">
            {recent.isLoading && <Loading rows={6} />}
            {recent.error && <ErrorBox error={recent.error} />}
            {recent.data && closedRecent.length === 0 && <Empty text="Chưa có tín hiệu nào đóng trong 120 ngày" />}
            {closedRecent.length > 0 && <DataTable rows={closedRecent} columns={recentCols} rowKey={(s) => s.id} defaultSort="closed_at" compact pageSize={20} />}
          </Card>
        </>
      )}
    </div>
  );
}
