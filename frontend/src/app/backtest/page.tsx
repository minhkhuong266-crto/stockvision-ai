"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { AlertTriangle, CheckCircle2, FlaskConical, History, Play, RotateCcw } from "lucide-react";
import { apiGet, apiPost, getData, type Envelope } from "@/lib/api";
import { useAuth } from "@/store/auth";
import { useUI } from "@/store/ui";
import { changeClass, changeColor, fmt, fmtDate, fmtDateTime, fmtMoney, fmtPct } from "@/lib/format";
import { Card, Badge, DemoBadge, Loading, ErrorBox, PageHeader, Empty, StatTile, Explain, DataTable, TickerLink, type Column } from "@/components/ui";
import { EChart, axisStyle } from "@/components/charts/EChart";
import { LoginPrompt } from "@/components/misc/LoginPrompt";

type Strategy = { key: string; name: string; doc: string };
type StrategiesData = { strategies: Strategy[]; data_from: string; data_to: string };
type SectorRow = { sector: string };
type StockRow = { ticker: string; name: string; sector: string };

type Params = {
  tickers: string[] | null; strategies: string[]; initial_capital: number; start: string | null; end: string | null; fee_rate: number; sell_tax_rate: number; slippage_pct: number;
  position_pct: number; max_positions: number; stop_atr_mult: number | null; trailing_atr_mult: number | null; max_hold_days: number; max_volume_share: number; require_market_ok: boolean; settlement_days: number;
};
type Summary = {
  total_return_pct: number; cagr_pct: number; vnindex_return_pct: number; max_drawdown_pct: number; sharpe: number | null; trades: number; wins: number; losses: number; win_rate_pct: number;
  profit_factor: number | null; expectancy: number; avg_win: number; avg_loss: number; max_losing_streak: number; final_equity: number; total_pnl: number; sortino?: number | null;
};
type CurvePoint = { date: string; equity: number; cash: number; vnindex: number; positions: number };
type Trade = { ticker: string; strategy: string; entry_date: string; exit_date: string; entry: number; exit: number; qty: number; pnl: number; pnl_pct: number; days: number; reason: string; [k: string]: unknown };
type Fold = { fold: number; start: string; end: string } & Partial<Summary> & Record<string, unknown>;
type Result = { params: Params; equity_curve: CurvePoint[]; trades: Trade[]; summary: Summary; bias_controls: string[]; walk_forward?: { folds: Fold[] }; run_id: number; monthly_returns?: unknown };
type Run = { id: number; created_at: string; params: Params; summary: Summary; [k: string]: unknown };

const REASON_LABELS: Record<string, string> = { stop: "Dừng lỗ", target: "Chạm mục tiêu", time: "Hết thời gian nắm giữ", market: "Thị trường xấu", open_at_end: "Còn mở cuối kỳ" };

type Form = {
  strategies: string[]; universe: "all" | "sector" | "tickers"; sector: string; tickers: string; start: string; end: string; initial_capital: number; fee_pct: number; tax_pct: number; slip_pct: number;
  liq_pct: number; pos_pct: number; max_positions: number; max_hold_days: number; stop_atr: string; trail_atr: string; require_market_ok: boolean; walk_forward: boolean;
};

const DEFAULT_FORM: Form = {
  strategies: ["breakout", "pullback", "trend_following"], universe: "all", sector: "", tickers: "", start: "", end: "", initial_capital: 500_000_000, fee_pct: 0.15, tax_pct: 0.1, slip_pct: 0.3,
  liq_pct: 5, pos_pct: 15, max_positions: 6, max_hold_days: 30, stop_atr: "", trail_atr: "", require_market_ok: true, walk_forward: false,
};

function formFromParams(p: Params, wf = false): Form {
  return {
    strategies: p.strategies, universe: p.tickers && p.tickers.length ? "tickers" : "all", sector: "", tickers: (p.tickers ?? []).join(", "), start: p.start ?? "", end: p.end ?? "", initial_capital: p.initial_capital,
    fee_pct: p.fee_rate * 100, tax_pct: p.sell_tax_rate * 100, slip_pct: p.slippage_pct * 100, liq_pct: p.max_volume_share * 100, pos_pct: p.position_pct * 100, max_positions: p.max_positions, max_hold_days: p.max_hold_days,
    stop_atr: p.stop_atr_mult === null ? "" : String(p.stop_atr_mult), trail_atr: p.trailing_atr_mult === null ? "" : String(p.trailing_atr_mult), require_market_ok: p.require_market_ok, walk_forward: wf,
  };
}

/** Lợi nhuận theo tháng tính từ đường vốn (equity cuối tháng / equity cuối tháng trước − 1). */
function monthlyFromCurve(curve: CurvePoint[]): { year: number; months: (number | null)[] }[] {
  if (!curve.length) return [];
  const lastOfMonth = new Map<string, number>();
  for (const p of curve) lastOfMonth.set(p.date.slice(0, 7), p.equity);
  const keys = Array.from(lastOfMonth.keys()).sort();
  const out = new Map<number, (number | null)[]>();
  let prev = curve[0].equity;
  for (const k of keys) {
    const [y, m] = k.split("-").map(Number);
    const eq = lastOfMonth.get(k)!;
    const r = prev > 0 ? (eq / prev - 1) * 100 : null;
    if (!out.has(y)) out.set(y, Array.from({ length: 12 }, () => null));
    out.get(y)![m - 1] = r;
    prev = eq;
  }
  return Array.from(out.entries()).sort((a, b) => a[0] - b[0]).map(([year, months]) => ({ year, months }));
}

function ResultView({ res, isDemo }: { res: Result; isDemo?: boolean }) {
  const theme = useUI((s) => s.theme);
  const s = res.summary;
  const curve = res.equity_curve;
  const eq0 = curve[0]?.equity ?? res.params.initial_capital;
  const vn0 = curve[0]?.vnindex ?? 1;
  const dd = useMemo(() => {
    const out: number[] = [];
    curve.reduce((peak, p) => {
      const np = Math.max(peak, p.equity);
      out.push(np > 0 ? (p.equity / np - 1) * 100 : 0);
      return np;
    }, -Infinity);
    return out;
  }, [curve]);
  const monthly = useMemo(() => monthlyFromCurve(curve), [curve]);
  const ax = axisStyle(theme);

  const tradeCols: Column<Trade>[] = [
    { key: "ticker", label: "Mã", render: (r) => <TickerLink ticker={r.ticker} /> },
    { key: "strategy", label: "Chiến lược" },
    { key: "entry_date", label: "Vào", render: (r) => fmtDate(r.entry_date) },
    { key: "exit_date", label: "Ra", render: (r) => fmtDate(r.exit_date) },
    { key: "entry", label: "Giá vào", align: "right", render: (r) => fmt(r.entry) },
    { key: "exit", label: "Giá ra", align: "right", render: (r) => fmt(r.exit) },
    { key: "qty", label: "KL", align: "right", render: (r) => fmt(r.qty) },
    { key: "pnl", label: "Lãi/lỗ (đ)", align: "right", render: (r) => <span className={changeClass(r.pnl)}>{fmt(r.pnl)}</span> },
    { key: "pnl_pct", label: "%", align: "right", render: (r) => <span className={changeClass(r.pnl_pct)}>{fmtPct(r.pnl_pct)}</span> },
    { key: "days", label: "Phiên", align: "right" },
    { key: "reason", label: "Lý do thoát", render: (r) => REASON_LABELS[r.reason] ?? r.reason },
  ];

  const foldCols: Column<Fold>[] = [
    { key: "fold", label: "Đoạn", align: "right" },
    { key: "start", label: "Từ", render: (r) => fmtDate(r.start) },
    { key: "end", label: "Đến", render: (r) => fmtDate(r.end) },
    { key: "total_return_pct", label: "Lợi nhuận", align: "right", render: (r) => <span className={changeClass(r.total_return_pct)}>{fmtPct(r.total_return_pct)}</span> },
    { key: "vnindex_return_pct", label: "VN-Index", align: "right", render: (r) => <span className={changeClass(r.vnindex_return_pct)}>{fmtPct(r.vnindex_return_pct)}</span> },
    { key: "max_drawdown_pct", label: "MaxDD", align: "right", render: (r) => <span className="t-down">{fmtPct(r.max_drawdown_pct, 2, false)}</span> },
    { key: "sharpe", label: "Sharpe", align: "right", render: (r) => fmt(r.sharpe ?? null, 2) },
    { key: "win_rate_pct", label: "Tỷ lệ thắng", align: "right", render: (r) => fmtPct(r.win_rate_pct, 1, false) },
    { key: "profit_factor", label: "PF", align: "right", render: (r) => fmt(r.profit_factor ?? null, 2) },
    { key: "trades", label: "Số lệnh", align: "right" },
  ];

  return (
    <div className="space-y-4">
      {/* Chỉ số */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2">
        <StatTile label="Tổng lợi nhuận" value={fmtPct(s.total_return_pct)} color={changeColor(s.total_return_pct)} sub={`VN-Index ${fmtPct(s.vnindex_return_pct)} cùng kỳ`} />
        <StatTile label="CAGR" value={fmtPct(s.cagr_pct)} color={changeColor(s.cagr_pct)} sub="Lợi nhuận kép/năm" />
        <StatTile label={<Explain term="Drawdown">Mức sụt giảm tối đa</Explain>} value={fmtPct(s.max_drawdown_pct, 2, false)} color="var(--down)" />
        <StatTile label={<Explain term="Sharpe">Sharpe</Explain>} value={fmt(s.sharpe, 2)} sub="Lãi suất phi rủi ro 4,5%/năm" />
        <StatTile label="Sortino" value={s.sortino !== undefined ? fmt(s.sortino, 2) : "–"} sub={s.sortino === undefined ? "Backend chưa cung cấp" : undefined} />
        <StatTile label="Hệ số lợi nhuận (PF)" value={fmt(s.profit_factor, 2)} sub="Tổng lãi / tổng lỗ" />
        <StatTile label="Tỷ lệ thắng" value={fmtPct(s.win_rate_pct, 1, false)} sub={`${s.wins} thắng / ${s.losses} thua`} />
        <StatTile label="Số lệnh" value={fmt(s.trades)} sub={`Chuỗi thua dài nhất: ${s.max_losing_streak}`} />
        <StatTile label="Kỳ vọng/lệnh" value={fmtMoney(s.expectancy)} color={changeColor(s.expectancy)} sub="Lãi/lỗ trung bình mỗi lệnh" />
        <StatTile label="Lãi TB / Lỗ TB" value={<span className="text-base">{fmtMoney(s.avg_win)} / {fmtMoney(s.avg_loss)}</span>} />
        <StatTile label="Vốn cuối kỳ" value={fmtMoney(s.final_equity)} sub={`Vốn đầu ${fmtMoney(res.params.initial_capital)}`} />
        <StatTile label="Tổng lãi/lỗ" value={fmtMoney(s.total_pnl)} color={changeColor(s.total_pnl)} />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Card className="xl:col-span-2" title="Đường vốn so với VN-Index" subtitle="Chuẩn hóa về % thay đổi từ đầu kỳ · trục phải: số vị thế đang mở">
          <EChart
            height={320}
            option={{
              grid: { left: 48, right: 40, top: 28, bottom: 28 },
              legend: { top: 0, textStyle: { fontSize: 11 } },
              tooltip: { trigger: "axis", valueFormatter: (v) => (typeof v === "number" ? `${fmt(v, 2)}%` : "–") },
              xAxis: { type: "category", data: curve.map((p) => p.date), ...ax, axisLabel: { ...ax.axisLabel, formatter: (v: string) => v.slice(0, 7) } },
              yAxis: [{ type: "value", ...ax, axisLabel: { ...ax.axisLabel, formatter: "{value}%" } }, { type: "value", position: "right", splitLine: { show: false }, axisLabel: { ...ax.axisLabel }, minInterval: 1 }],
              dataZoom: [{ type: "inside" }],
              series: [
                { name: "Chiến lược", type: "line", showSymbol: false, data: curve.map((p) => +((p.equity / eq0 - 1) * 100).toFixed(2)), lineStyle: { color: "#00D4AA", width: 2 }, areaStyle: { color: "rgba(0,212,170,0.10)" } },
                { name: "VN-Index", type: "line", showSymbol: false, data: curve.map((p) => +((p.vnindex / vn0 - 1) * 100).toFixed(2)), lineStyle: { color: "#388BFF", width: 1.5, type: "dashed" } },
                { name: "Vị thế mở", type: "bar", yAxisIndex: 1, data: curve.map((p) => p.positions), itemStyle: { color: "rgba(148,163,184,0.25)" }, tooltip: { valueFormatter: (v) => `${v} vị thế` } },
              ],
            }}
          />
        </Card>
        <Card title="Drawdown" subtitle="Mức sụt giảm từ đỉnh vốn gần nhất (%)">
          <EChart
            height={320}
            option={{
              grid: { left: 44, right: 12, top: 12, bottom: 28 },
              tooltip: { trigger: "axis", valueFormatter: (v) => `${fmt(v as number, 2)}%` },
              xAxis: { type: "category", data: curve.map((p) => p.date), ...ax, axisLabel: { ...ax.axisLabel, formatter: (v: string) => v.slice(0, 7) } },
              yAxis: { type: "value", max: 0, ...ax, axisLabel: { ...ax.axisLabel, formatter: "{value}%" } },
              series: [{ type: "line", showSymbol: false, data: dd.map((v) => +v.toFixed(2)), lineStyle: { color: "#FF4560", width: 1.5 }, areaStyle: { color: "rgba(255,69,96,0.18)" } }],
            }}
          />
        </Card>
      </div>

      {/* Bảng lợi nhuận theo tháng */}
      <Card title="Lợi nhuận theo tháng" subtitle="Tính từ đường vốn trả về (equity cuối tháng so với cuối tháng trước)">
        {monthly.length === 0 ? <Empty /> : (
          <div className="overflow-x-auto">
            <table className="table-base [&_td]:py-1 [&_th]:py-1 text-xs">
              <thead>
                <tr><th>Năm</th>{Array.from({ length: 12 }).map((_, i) => <th key={i} className="text-right">T{i + 1}</th>)}</tr>
              </thead>
              <tbody>
                {monthly.map((row) => (
                  <tr key={row.year}>
                    <td className="font-semibold">{row.year}</td>
                    {row.months.map((v, i) => (
                      <td key={i} className="text-right num" style={v === null ? undefined : { background: `color-mix(in oklab, ${v >= 0 ? "var(--up)" : "var(--down)"} ${Math.min(45, Math.abs(v) * 6)}%, transparent)` }}>
                        {v === null ? "" : fmtPct(v, 1)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card title="Kiểm soát sai lệch (bias)" subtitle="Những gì engine đã kiểm soát trong lần chạy này">
          <ul className="space-y-1.5 text-sm">
            {res.bias_controls.map((b) => (
              <li key={b} className="flex gap-2 items-start"><CheckCircle2 size={15} className="text-up shrink-0 mt-0.5" /><span className="text-muted">{b}</span></li>
            ))}
          </ul>
          <div className="mt-3 text-xs text-muted">Tham số: phí {fmtPct(res.params.fee_rate * 100, 2, false)}, thuế bán {fmtPct(res.params.sell_tax_rate * 100, 2, false)}, trượt giá {fmtPct(res.params.slippage_pct * 100, 2, false)}, trần thanh khoản {fmtPct(res.params.max_volume_share * 100, 0, false)} KL TB20, tối đa {res.params.max_positions} vị thế × {fmtPct(res.params.position_pct * 100, 0, false)} vốn, nắm giữ tối đa {res.params.max_hold_days} phiên, T+{res.params.settlement_days}{res.params.require_market_ok ? ", có lọc thị trường" : ", không lọc thị trường"}.</div>
        </Card>
        <Card className="lg:col-span-2" title="Walk-forward" subtitle="Chia kỳ kiểm thử thành các đoạn liên tiếp để xem hiệu quả có ổn định theo thời gian">
          {res.walk_forward ? <DataTable rows={res.walk_forward.folds} columns={foldCols} rowKey={(r) => String(r.fold)} defaultSort="fold" defaultDesc={false} compact /> : <Empty text="Chưa bật walk-forward cho lần chạy này. Bật tùy chọn trong biểu mẫu và chạy lại." />}
        </Card>
      </div>

      <Card title={`Danh sách lệnh (${res.trades.length})`} subtitle="Khớp giá mở cửa phiên sau tín hiệu, đã gồm phí/thuế/trượt giá">
        <DataTable rows={res.trades} columns={tradeCols} rowKey={(r) => `${r.ticker}-${r.entry_date}-${r.exit_date}`} defaultSort="exit_date" pageSize={25} compact />
      </Card>

      <div className="rounded-lg border border-ref/40 bg-ref/10 text-xs px-3 py-2 flex gap-2 items-start">
        <AlertTriangle size={14} className="text-ref mt-0.5 shrink-0" />
        <span>
          {isDemo ? "Kết quả tính trên dữ liệu DEMO (mô phỏng theo seed) nên không phản ánh thị trường thật. " : ""}
          Hiệu suất quá khứ không đảm bảo kết quả tương lai; backtest chưa tính rủi ro khớp lệnh thực tế, thay đổi biên độ, cổ phiếu hủy niêm yết (survivorship bias) và không phải khuyến nghị đầu tư.
        </span>
      </div>
    </div>
  );
}

export default function BacktestPage() {
  const token = useAuth((s) => s.token);
  const qc = useQueryClient();
  const [form, setForm] = useState<Form>(DEFAULT_FORM);
  const [result, setResult] = useState<Result | null>(null);
  const [resultMeta, setResultMeta] = useState<Envelope<Result>["meta"] | null>(null);
  const [viewRun, setViewRun] = useState<Run | null>(null);

  const strategies = useQuery({ queryKey: ["backtest-strategies"], queryFn: () => apiGet<Envelope<StrategiesData>>("/api/backtest/strategies"), staleTime: 300_000 });
  const sectors = useQuery({ queryKey: ["sectors"], queryFn: () => getData<SectorRow[]>("/api/sectors"), staleTime: 300_000 });
  const sectorStocks = useQuery({ queryKey: ["stocks-by-sector", form.sector], queryFn: () => getData<StockRow[]>(`/api/stocks?sector=${encodeURIComponent(form.sector)}&limit=500`), enabled: form.universe === "sector" && !!form.sector });
  const runs = useQuery({ queryKey: ["backtest-runs", token], queryFn: () => getData<Run[]>("/api/backtest/runs"), enabled: !!token });

  const meta = strategies.data?.meta;
  const sd = strategies.data?.data;

  const buildBody = (f: Form) => {
    let tickers: string[] | null = null;
    if (f.universe === "tickers") tickers = f.tickers.split(/[\s,;]+/).map((t) => t.trim().toUpperCase()).filter(Boolean);
    if (f.universe === "sector") tickers = (sectorStocks.data ?? []).map((s) => s.ticker);
    return {
      tickers: tickers && tickers.length ? tickers : null, strategies: f.strategies, initial_capital: f.initial_capital, start: f.start || null, end: f.end || null,
      fee_rate: f.fee_pct / 100, sell_tax_rate: f.tax_pct / 100, slippage_pct: f.slip_pct / 100, position_pct: f.pos_pct / 100, max_positions: f.max_positions,
      stop_atr_mult: f.stop_atr === "" ? null : Number(f.stop_atr), trailing_atr_mult: f.trail_atr === "" ? null : Number(f.trail_atr), max_hold_days: f.max_hold_days,
      max_volume_share: f.liq_pct / 100, require_market_ok: f.require_market_ok, settlement_days: 2, walk_forward: f.walk_forward,
    };
  };

  const run = useMutation({
    mutationFn: (f: Form) => apiPost<Envelope<Result>>("/api/backtest/run", buildBody(f)),
    onSuccess: (env) => {
      setResult(env.data);
      setResultMeta(env.meta);
      setViewRun(null);
      qc.invalidateQueries({ queryKey: ["backtest-runs", token] });
    },
  });

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const toggleStrategy = (k: string) => setForm((f) => ({ ...f, strategies: f.strategies.includes(k) ? f.strategies.filter((x) => x !== k) : [...f.strategies, k] }));

  const formInvalid = form.strategies.length === 0 || (form.universe === "sector" && !form.sector) || (form.universe === "tickers" && !form.tickers.trim()) || form.initial_capital <= 0;

  const runCols: Column<Run>[] = [
    { key: "id", label: "#", align: "right" },
    { key: "created_at", label: "Thời điểm", render: (r) => fmtDateTime(r.created_at) },
    { key: "strategies", label: "Chiến lược", render: (r) => <span className="text-xs">{r.params.strategies.join(", ")}</span>, sortValue: (r) => r.params.strategies.join(",") },
    { key: "period", label: "Khoảng", render: (r) => <span className="text-xs">{r.params.start ? fmtDate(r.params.start) : "đầu dữ liệu"} → {r.params.end ? fmtDate(r.params.end) : "mới nhất"}</span>, sortValue: (r) => r.params.start ?? "" },
    { key: "ret", label: "Lợi nhuận", align: "right", render: (r) => <span className={changeClass(r.summary.total_return_pct)}>{fmtPct(r.summary.total_return_pct)}</span>, sortValue: (r) => r.summary.total_return_pct },
    { key: "dd", label: "MaxDD", align: "right", render: (r) => <span className="t-down">{fmtPct(r.summary.max_drawdown_pct, 2, false)}</span>, sortValue: (r) => r.summary.max_drawdown_pct },
    { key: "trades", label: "Lệnh", align: "right", render: (r) => fmt(r.summary.trades), sortValue: (r) => r.summary.trades },
    {
      key: "actions", label: "", render: (r) => (
        <div className="flex gap-1 justify-end">
          <button className="btn-ghost !py-0.5 text-xs" onClick={(e) => { e.stopPropagation(); setViewRun(r); setResult(null); }}>Xem tóm tắt</button>
          <button className="btn-primary !py-0.5 text-xs" disabled={run.isPending} onClick={(e) => { e.stopPropagation(); const f = formFromParams(r.params); setForm(f); run.mutate(f); }} title="Nạp lại tham số và chạy lại để lấy đầy đủ đường vốn, lệnh"><RotateCcw size={12} /> Chạy lại</button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader title="Backtest" desc="Kiểm thử chiến lược theo sự kiện từng phiên: có phí, thuế, trượt giá, giới hạn thanh khoản, T+2 và kiểm soát rò rỉ dữ liệu." right={<DemoBadge isDemo={meta?.is_demo} asOf={meta?.as_of} />} />

      {!token && <LoginPrompt text="Cần đăng nhập để chạy backtest và lưu lịch sử các lần chạy." />}

      <div className="grid grid-cols-1 xl:grid-cols-4 gap-4">
        {/* Biểu mẫu */}
        <Card className="xl:col-span-1" title={<span className="inline-flex items-center gap-1.5"><FlaskConical size={14} className="text-brand" /> Tham số</span>} subtitle={sd ? `Dữ liệu từ ${fmtDate(sd.data_from)} đến ${fmtDate(sd.data_to)}` : undefined}>
          {strategies.isLoading && <Loading rows={6} />}
          {strategies.error && <ErrorBox error={strategies.error} />}
          {sd && (
            <form className="space-y-3 text-sm" onSubmit={(e) => { e.preventDefault(); if (!formInvalid) run.mutate(form); }}>
              <div>
                <div className="text-xs text-muted mb-1">Chiến lược ({form.strategies.length} đã chọn)</div>
                <div className="max-h-56 overflow-y-auto space-y-1 pr-1">
                  {sd.strategies.map((s) => (
                    <label key={s.key} className={clsx("flex gap-2 items-start rounded-md px-2 py-1.5 cursor-pointer border", form.strategies.includes(s.key) ? "border-brand/50 bg-brand/10" : "border-border hover:bg-card-2")} title={s.doc}>
                      <input type="checkbox" className="mt-0.5" checked={form.strategies.includes(s.key)} onChange={() => toggleStrategy(s.key)} />
                      <span className="min-w-0"><span className="font-medium block truncate">{s.name}</span><span className="text-[11px] text-muted line-clamp-2">{s.doc}</span></span>
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-xs text-muted mb-1">Vũ trụ cổ phiếu</div>
                <div className="flex gap-1 mb-1.5">
                  {([["all", "Tất cả"], ["sector", "Theo ngành"], ["tickers", "Chọn mã"]] as const).map(([k, l]) => (
                    <button type="button" key={k} onClick={() => set("universe", k)} className={clsx("px-2 py-1 rounded-md text-xs flex-1", form.universe === k ? "bg-brand/20 text-brand font-semibold" : "bg-card-2 text-muted hover:text-text")}>{l}</button>
                  ))}
                </div>
                {form.universe === "sector" && (
                  <>
                    <select className="input" value={form.sector} onChange={(e) => set("sector", e.target.value)}>
                      <option value="">Chọn ngành…</option>
                      {sectors.data?.map((s) => <option key={s.sector} value={s.sector}>{s.sector}</option>)}
                    </select>
                    {form.sector && <div className="text-[11px] text-muted mt-1">{sectorStocks.isLoading ? "Đang tải mã…" : `${sectorStocks.data?.length ?? 0} mã: ${(sectorStocks.data ?? []).map((s) => s.ticker).join(", ")}`}</div>}
                  </>
                )}
                {form.universe === "tickers" && <input className="input" placeholder="FPT, HPG, VCB…" value={form.tickers} onChange={(e) => set("tickers", e.target.value.toUpperCase())} />}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="block"><span className="text-xs text-muted">Từ ngày</span><input type="date" className="input" value={form.start} min={sd.data_from} max={sd.data_to} onChange={(e) => set("start", e.target.value)} /></label>
                <label className="block"><span className="text-xs text-muted">Đến ngày</span><input type="date" className="input" value={form.end} min={sd.data_from} max={sd.data_to} onChange={(e) => set("end", e.target.value)} /></label>
              </div>
              <label className="block"><span className="text-xs text-muted">Vốn ban đầu (đồng)</span><input type="number" className="input num" min={10_000_000} step={10_000_000} value={form.initial_capital} onChange={(e) => set("initial_capital", Number(e.target.value))} /><span className="text-[11px] text-muted">= {fmtMoney(form.initial_capital)}</span></label>

              <div className="grid grid-cols-3 gap-2">
                <label className="block"><span className="text-xs text-muted">Phí (%)</span><input type="number" step={0.01} min={0} className="input num" value={form.fee_pct} onChange={(e) => set("fee_pct", Number(e.target.value))} /></label>
                <label className="block"><span className="text-xs text-muted">Thuế bán (%)</span><input type="number" step={0.01} min={0} className="input num" value={form.tax_pct} onChange={(e) => set("tax_pct", Number(e.target.value))} /></label>
                <label className="block"><span className="text-xs text-muted">Trượt giá (%)</span><input type="number" step={0.05} min={0} className="input num" value={form.slip_pct} onChange={(e) => set("slip_pct", Number(e.target.value))} /></label>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <label className="block"><span className="text-xs text-muted">Trần thanh khoản (% KL TB20)</span><input type="number" step={1} min={1} max={100} className="input num" value={form.liq_pct} onChange={(e) => set("liq_pct", Number(e.target.value))} /></label>
                <label className="block"><span className="text-xs text-muted">Tỷ trọng/vị thế (%)</span><input type="number" step={1} min={1} max={100} className="input num" value={form.pos_pct} onChange={(e) => set("pos_pct", Number(e.target.value))} /></label>
                <label className="block"><span className="text-xs text-muted">Số vị thế tối đa</span><input type="number" step={1} min={1} max={30} className="input num" value={form.max_positions} onChange={(e) => set("max_positions", Number(e.target.value))} /></label>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <label className="block"><span className="text-xs text-muted">Giữ tối đa (phiên)</span><input type="number" step={1} min={1} className="input num" value={form.max_hold_days} onChange={(e) => set("max_hold_days", Number(e.target.value))} /></label>
                <label className="block"><span className="text-xs text-muted"><Explain term="ATR">Dừng lỗ ×ATR</Explain></span><input type="number" step={0.1} min={0} className="input num" placeholder="theo CL" value={form.stop_atr} onChange={(e) => set("stop_atr", e.target.value)} /></label>
                <label className="block"><span className="text-xs text-muted">Trailing ×ATR</span><input type="number" step={0.1} min={0} className="input num" placeholder="tắt" value={form.trail_atr} onChange={(e) => set("trail_atr", e.target.value)} /></label>
              </div>
              <label className="flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={form.require_market_ok} onChange={(e) => set("require_market_ok", e.target.checked)} /><span>Lọc thị trường (chỉ mua khi VN-Index &gt; MA50 hoặc MA20 dốc lên)</span></label>
              <label className="flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={form.walk_forward} onChange={(e) => set("walk_forward", e.target.checked)} /><span>Walk-forward (3 đoạn liên tiếp)</span></label>

              <div className="flex gap-2 pt-1">
                <button type="submit" className="btn-primary flex-1" disabled={!token || formInvalid || run.isPending}><Play size={14} /> {run.isPending ? "Đang chạy…" : "Chạy backtest"}</button>
                <button type="button" className="btn-ghost" onClick={() => setForm(DEFAULT_FORM)} title="Khôi phục tham số mặc định"><RotateCcw size={14} /></button>
              </div>
              {!token && <div className="text-xs text-muted">Đăng nhập để chạy.</div>}
              {run.error && <ErrorBox error={run.error} />}
            </form>
          )}
        </Card>

        {/* Kết quả */}
        <div className="xl:col-span-3 space-y-4">
          {run.isPending && <Card><Loading rows={8} /><div className="text-xs text-muted mt-2">Đang mô phỏng từng phiên trên toàn bộ vũ trụ cổ phiếu, có thể mất 10–60 giây…</div></Card>}
          {!run.isPending && !result && !viewRun && (
            <Card>
              <Empty text="Chọn chiến lược và tham số rồi bấm “Chạy backtest”. Kết quả gồm đường vốn, drawdown, lợi nhuận theo tháng, danh sách lệnh và kiểm soát sai lệch." />
            </Card>
          )}
          {!run.isPending && result && <ResultView res={result} isDemo={resultMeta?.is_demo} />}
          {!run.isPending && !result && viewRun && (
            <Card title={`Tóm tắt lần chạy #${viewRun.id}`} subtitle={`${fmtDateTime(viewRun.created_at)} · ${viewRun.params.strategies.join(", ")} · lịch sử chỉ lưu tóm tắt; bấm “Chạy lại” để xem đầy đủ đường vốn và lệnh`} right={<Badge color="var(--muted)">Đã lưu</Badge>}>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                <StatTile label="Tổng lợi nhuận" value={fmtPct(viewRun.summary.total_return_pct)} color={changeColor(viewRun.summary.total_return_pct)} sub={`VN-Index ${fmtPct(viewRun.summary.vnindex_return_pct)}`} />
                <StatTile label="CAGR" value={fmtPct(viewRun.summary.cagr_pct)} color={changeColor(viewRun.summary.cagr_pct)} />
                <StatTile label="MaxDD" value={fmtPct(viewRun.summary.max_drawdown_pct, 2, false)} color="var(--down)" />
                <StatTile label="Sharpe" value={fmt(viewRun.summary.sharpe, 2)} />
                <StatTile label="PF" value={fmt(viewRun.summary.profit_factor, 2)} />
                <StatTile label="Tỷ lệ thắng" value={fmtPct(viewRun.summary.win_rate_pct, 1, false)} sub={`${viewRun.summary.wins}/${viewRun.summary.trades} lệnh`} />
                <StatTile label="Kỳ vọng/lệnh" value={fmtMoney(viewRun.summary.expectancy)} color={changeColor(viewRun.summary.expectancy)} />
                <StatTile label="Vốn cuối" value={fmtMoney(viewRun.summary.final_equity)} sub={`Đầu kỳ ${fmtMoney(viewRun.params.initial_capital)}`} />
              </div>
              <div className="mt-3 flex gap-2">
                <button className="btn-primary" disabled={run.isPending} onClick={() => { const f = formFromParams(viewRun.params); setForm(f); run.mutate(f); }}><RotateCcw size={14} /> Chạy lại với tham số này</button>
                <button className="btn-ghost" onClick={() => setViewRun(null)}>Đóng</button>
              </div>
            </Card>
          )}

          {token && (
            <Card title={<span className="inline-flex items-center gap-1.5"><History size={14} className="text-muted" /> Lịch sử chạy</span>} subtitle="30 lần gần nhất của bạn · bấm “Chạy lại” để tái tạo đầy đủ kết quả">
              {runs.isLoading && <Loading />}
              {runs.error && <ErrorBox error={runs.error} />}
              {runs.data && (runs.data.length === 0 ? <Empty text="Chưa có lần chạy nào" /> : <DataTable rows={runs.data} columns={runCols} rowKey={(r) => String(r.id)} defaultSort="id" compact pageSize={10} />)}
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
