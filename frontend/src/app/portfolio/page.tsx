"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { Plus, Trash2, ShieldCheck } from "lucide-react";
import { apiDelete, apiGet, getData, type Envelope } from "@/lib/api";
import { useAuth } from "@/store/auth";
import { changeClass, fmt, fmtDate, fmtMoney, fmtPct, SIGNAL_COLORS, SIGNAL_LABELS, scoreColor } from "@/lib/format";
import { Badge, Card, DataTable, DemoBadge, Empty, ErrorBox, Explain, Loading, Modal, PageHeader, StatTile, Tabs, TickerLink, type Column } from "@/components/ui";
import { RequireLogin } from "@/components/RequireLogin";
import { HealthCard } from "@/components/portfolio/HealthCard";
import { AllocationPie, EquityCurveChart } from "@/components/portfolio/Charts";
import { StressTable } from "@/components/portfolio/StressTable";
import { TransactionForm } from "@/components/portfolio/TransactionForm";
import { ImportTransactions } from "@/components/portfolio/ImportTransactions";
import { CreatePortfolioModal } from "@/components/portfolio/CreatePortfolioModal";
import { TX_SIDE_LABELS, type FeesInfo, type PortfolioDetail, type PortfolioListItem, type Position, type Transaction } from "@/components/portfolio/types";

type TabKey = "overview" | "transactions" | "risk";

export default function PortfolioPage() {
  return (
    <div className="space-y-4">
      <RequireLogin feature="Danh mục">
        <PortfolioInner />
      </RequireLogin>
    </div>
  );
}

function PortfolioInner() {
  const token = useAuth((s) => s.token);
  const qc = useQueryClient();
  const [selected, setPid] = useState<number | null>(null);
  const [tab, setTab] = useState<TabKey>("overview");
  const [creating, setCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const list = useQuery({ queryKey: ["portfolios", token], queryFn: () => apiGet<Envelope<PortfolioListItem[]>>("/api/portfolios"), enabled: !!token });
  // Danh mục đang xem: lựa chọn của người dùng nếu còn tồn tại, nếu không lấy danh mục đầu tiên (suy ra, không cần effect).
  const pid = useMemo(() => {
    const items = list.data?.data ?? [];
    if (selected !== null && items.some((p) => p.id === selected)) return selected;
    return items[0]?.id ?? null;
  }, [list.data, selected]);
  const detail = useQuery({ queryKey: ["portfolio", pid, token], queryFn: () => apiGet<Envelope<PortfolioDetail>>(`/api/portfolios/${pid}`), enabled: !!token && pid !== null });
  const system = useQuery({ queryKey: ["system-fees"], queryFn: () => getData<{ fees: FeesInfo }>("/api/system"), staleTime: 600_000 });

  const delPortfolio = useMutation({
    mutationFn: () => apiDelete<{ ok: boolean }>(`/api/portfolios/${pid}`),
    onSuccess: () => { setConfirmDelete(false); setPid(null); qc.invalidateQueries({ queryKey: ["portfolios"] }); },
  });

  const meta = list.data?.meta ?? detail.data?.meta;
  const d = detail.data?.data;

  return (
    <>
      <PageHeader
        title="Danh mục"
        desc="Theo dõi tài sản, lãi lỗ, sức khỏe danh mục và nhật ký giao dịch. Giá vốn tính theo bình quân gia quyền, phí/thuế theo cấu hình hệ thống."
        right={
          <div className="flex flex-wrap items-center gap-2">
            <DemoBadge isDemo={meta?.is_demo} asOf={meta?.as_of} />
            {list.data && list.data.data.length > 0 && (
              <select className="input !w-auto !py-1 text-sm" value={pid ?? ""} onChange={(e) => setPid(Number(e.target.value))}>
                {list.data.data.map((p) => <option key={p.id} value={p.id}>{p.name} · {fmtMoney(p.equity)}</option>)}
              </select>
            )}
            <button className="btn-primary !py-1" onClick={() => setCreating(true)}><Plus size={14} /> Danh mục mới</button>
            {pid !== null && <button className="btn-ghost !py-1 !px-2" title="Xóa danh mục" onClick={() => setConfirmDelete(true)}><Trash2 size={14} /></button>}
          </div>
        }
      />

      <CreatePortfolioModal open={creating} onClose={() => setCreating(false)} onCreated={(id) => { setPid(id); setTab("transactions"); }} />
      <Modal open={confirmDelete} onClose={() => setConfirmDelete(false)} title="Xóa danh mục?">
        <p className="text-sm">Toàn bộ giao dịch của danh mục <b>{d?.portfolio.name}</b> sẽ bị xóa và không thể khôi phục.</p>
        {delPortfolio.error && <div className="mt-2"><ErrorBox error={delPortfolio.error} /></div>}
        <div className="flex justify-end gap-2 mt-4">
          <button className="btn-ghost" onClick={() => setConfirmDelete(false)}>Hủy</button>
          <button className="btn-primary !bg-down !text-white" disabled={delPortfolio.isPending} onClick={() => delPortfolio.mutate()}>Xóa</button>
        </div>
      </Modal>

      {list.isLoading && <Loading rows={6} />}
      {list.error && <ErrorBox error={list.error} />}
      {list.data && list.data.data.length === 0 && (
        <Card>
          <Empty text="Bạn chưa có danh mục nào." />
          <div className="text-center"><button className="btn-primary" onClick={() => setCreating(true)}><Plus size={14} /> Tạo danh mục đầu tiên</button></div>
        </Card>
      )}

      {pid !== null && detail.isLoading && <Loading rows={8} />}
      {detail.error && <ErrorBox error={detail.error} />}

      {d && (
        <>
          <SummaryTiles d={d} />
          <Tabs<TabKey> tabs={[{ key: "overview", label: "Tổng quan" }, { key: "transactions", label: `Giao dịch (${d.transactions.length})` }, { key: "risk", label: "Rủi ro & stress test" }]} value={tab} onChange={setTab} />
          {tab === "overview" && <OverviewTab d={d} />}
          {tab === "transactions" && <TransactionsTab d={d} fees={system.data?.fees} />}
          {tab === "risk" && <RiskTab d={d} />}
        </>
      )}
    </>
  );
}

/* ---------------------------------------------------------------- Ô tổng hợp */
function SummaryTiles({ d }: { d: PortfolioDetail }) {
  const m = d.metrics;
  // Thay đổi hôm nay: ưu tiên ret_day_pct từ backend; nếu thiếu, suy ra từ % thay đổi từng mã (giá trị hôm qua = MV / (1 + change%)).
  const todayChange = useMemo(() => {
    if (typeof m.ret_day_pct === "number") return { pct: m.ret_day_pct, value: d.equity - d.equity / (1 + m.ret_day_pct / 100), src: "backend" as const };
    let v = 0, any = false;
    for (const p of d.positions) if (typeof p.change_pct === "number") { v += p.market_value - p.market_value / (1 + p.change_pct / 100); any = true; }
    if (!any) return null;
    return { value: v, pct: d.equity ? (v / (d.equity - v)) * 100 : 0, src: "derived" as const };
  }, [d, m.ret_day_pct]);
  const unrealPct = d.invested ? (d.unrealized / d.invested) * 100 : null;
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-2">
      <StatTile label="Tổng tài sản (NAV)" value={fmtMoney(d.equity)} sub={`${d.positions.length} mã · phí đã trả ${fmtMoney(d.fees)}`} />
      <StatTile label="Tiền mặt" value={fmtMoney(d.cash)} sub={`${fmt(d.cash_pct, 1)}% tài sản${d.portfolio.margin_debt ? ` · margin ${fmtMoney(d.portfolio.margin_debt)}` : ""}`} />
      <StatTile label="Giá trị đầu tư" value={fmtMoney(d.invested)} sub={`Thị giá ${fmtMoney(d.stock_value)}`} />
      <StatTile label="Lãi/lỗ chưa thực hiện" value={fmtMoney(d.unrealized)} valueClass={changeClass(d.unrealized)} sub={unrealPct !== null ? fmtPct(unrealPct) : undefined} />
      <StatTile label="Lãi/lỗ đã thực hiện" value={fmtMoney(d.realized)} valueClass={changeClass(d.realized)} sub={`${d.trades.length} lệnh bán · cổ tức ${fmtMoney(d.dividends)}`} />
      <StatTile label="Tổng lợi nhuận" value={typeof m.total_return_pct === "number" ? fmtPct(m.total_return_pct) : "–"} valueClass={changeClass(m.total_return_pct)} sub={typeof m.vnindex_return_pct === "number" ? `VN-Index ${fmtPct(m.vnindex_return_pct)} cùng kỳ` : "Cần đường tài sản > 0 từ đầu kỳ"} />
      <StatTile label="Thay đổi hôm nay" value={todayChange ? fmtMoney(todayChange.value) : "–"} valueClass={changeClass(todayChange?.value)} sub={todayChange ? `${fmtPct(todayChange.pct)}${todayChange.src === "derived" ? " · ước tính từ % từng mã" : ""}` : "Chưa có dữ liệu"} />
    </div>
  );
}

/* ---------------------------------------------------------------- Tab Tổng quan */
function riskNote(p: Position): string[] {
  const out: string[] = [];
  if (p.weight_pct > 35) out.push(`Tỷ trọng ${fmt(p.weight_pct, 1)}% > 35%`);
  if (p.above_ma20 === false) out.push("Dưới MA20");
  if (p.signal_type === "canh_bao_rui_ro" || p.signal_type === "cat_lo") out.push(SIGNAL_LABELS[p.signal_type]);
  if (p.unrealized_pct <= -7) out.push(`Lỗ ${fmtPct(p.unrealized_pct)} – xem lại dừng lỗ`);
  return out;
}

function OverviewTab({ d }: { d: PortfolioDetail }) {
  const cols: Column<Position>[] = [
    { key: "ticker", label: "Mã", render: (p) => <div><TickerLink ticker={p.ticker} /><div className="text-[10px] text-muted truncate max-w-32">{p.name} · {p.sector}</div></div>, sortValue: (p) => p.ticker },
    { key: "quantity", label: "KL", align: "right", render: (p) => fmt(p.quantity) },
    { key: "avg_cost", label: "Giá vốn", align: "right", render: (p) => fmt(p.avg_cost) },
    { key: "price", label: "Giá", align: "right", render: (p) => <div>{fmt(p.price)}<div className={clsx("text-[10px]", changeClass(p.change_pct))}>{fmtPct(p.change_pct)}</div></div> },
    { key: "market_value", label: "Thị giá", align: "right", render: (p) => fmtMoney(p.market_value) },
    { key: "unrealized", label: "Lãi/lỗ", align: "right", render: (p) => <div className={changeClass(p.unrealized)}>{fmtMoney(p.unrealized)}<div className="text-[10px]">{fmtPct(p.unrealized_pct)}</div></div> },
    { key: "weight_pct", label: "Tỷ trọng", align: "right", render: (p) => `${fmt(p.weight_pct, 1)}%` },
    { key: "ai_score", label: "AI", align: "right", render: (p) => p.ai_score !== null ? <span className="pill num" style={{ color: scoreColor(p.ai_score), background: `color-mix(in oklab, ${scoreColor(p.ai_score)} 20%, transparent)` }}>{fmt(p.ai_score, 0)}</span> : "–" },
    { key: "signal_type", label: "Tín hiệu", render: (p) => p.signal_type ? <span className="text-xs" style={{ color: SIGNAL_COLORS[p.signal_type] }}>{SIGNAL_LABELS[p.signal_type] ?? p.signal_type}</span> : <span className="text-xs text-muted">–</span>, sortValue: (p) => p.signal_type },
    { key: "risk", label: "Lưu ý rủi ro", render: (p) => { const n = riskNote(p); return n.length ? <div className="flex flex-wrap gap-1 max-w-56 whitespace-normal">{n.map((x) => <span key={x} className="pill bg-ref/15 text-ref">{x}</span>)}</div> : <span className="text-xs text-muted">–</span>; }, sortValue: (p) => riskNote(p).length },
  ];
  const m = d.metrics;
  const hasMetrics = Object.keys(m).length > 0;
  return (
    <div className="space-y-4">
      <Card title="Vị thế đang nắm giữ" subtitle="Bấm tiêu đề cột để sắp xếp · lưu ý rủi ro suy ra từ tỷ trọng, MA20 và tín hiệu hiện tại">
        {d.positions.length === 0 ? <Empty text="Chưa có cổ phiếu nào. Thêm giao dịch mua ở tab Giao dịch." /> : <DataTable rows={d.positions} columns={cols} rowKey={(p) => p.ticker} defaultSort="market_value" compact />}
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <HealthCard health={d.health} />
        <Card title="Phân bổ theo ngành" subtitle="Theo thị giá, gồm tiền mặt">
          <AllocationPie positions={d.positions} cash={d.cash} />
          {d.health.sector_weights && (
            <div className="flex flex-wrap gap-1 mt-2">
              {Object.entries(d.health.sector_weights).sort((a, b) => b[1] - a[1]).map(([s, w]) => <span key={s} className={clsx("pill bg-card-2 num", w > 40 && "!bg-ref/15 text-ref")}>{s} {fmt(w, 1)}%</span>)}
            </div>
          )}
        </Card>
        <Card title="Đường tài sản so với VN-Index" subtitle="Quy về 100 tại phiên đầu có tài sản · 250 phiên gần nhất">
          <EquityCurveChart curve={d.equity_curve} />
        </Card>
      </div>

      <Card title="Chỉ số hiệu quả" subtitle="Tính trên đường tài sản 250 phiên và các lệnh bán đã chốt">
        {!hasMetrics ? (
          <Empty text="Chưa đủ dữ liệu: backend chỉ tính chỉ số khi đường tài sản có giá trị > 0 từ đầu kỳ 250 phiên và/hoặc có lệnh bán đã chốt." />
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-2">
            <MetricTile label="Lợi nhuận tổng" value={fmtPct(m.total_return_pct)} cls={changeClass(m.total_return_pct)} sub={`VN-Index ${fmtPct(m.vnindex_return_pct)}`} />
            <MetricTile label="CAGR (ước tính 250 phiên)" value={fmtPct(m.ret_year_pct ?? m.total_return_pct)} cls={changeClass(m.ret_year_pct ?? m.total_return_pct)} sub={`Tuần ${fmtPct(m.ret_week_pct)} · Tháng ${fmtPct(m.ret_month_pct)}`} />
            <MetricTile label={<Explain term="Drawdown">Max Drawdown</Explain>} value={fmtPct(m.max_drawdown_pct)} cls="t-down" sub={`Biến động ${fmtPct(m.volatility_pct, 1, false)}/năm`} />
            <MetricTile label={<Explain term="Sharpe">Sharpe</Explain>} value={fmt(m.sharpe, 2)} sub={`Sortino ${fmt(m.sortino, 2)}`} />
            <MetricTile label="Profit factor" value={fmt(m.profit_factor, 2)} sub={`${m.trades ?? 0} lệnh bán`} />
            <MetricTile label="Tỷ lệ thắng" value={fmtPct(m.win_rate_pct, 1, false)} sub={`TB lãi ${fmtMoney(m.avg_win)} · TB lỗ ${fmtMoney(m.avg_loss)}`} />
          </div>
        )}
      </Card>
    </div>
  );
}

function MetricTile({ label, value, sub, cls }: { label: ReactNode; value: string; sub?: string; cls?: string }) {
  return (
    <div className="rounded-lg bg-card-2 px-3 py-2">
      <div className="text-[11px] text-muted">{label}</div>
      <div className={clsx("text-base font-semibold num", cls)}>{value}</div>
      {sub && <div className="text-[11px] text-muted num">{sub}</div>}
    </div>
  );
}

/* ---------------------------------------------------------------- Tab Giao dịch */
function TransactionsTab({ d, fees }: { d: PortfolioDetail; fees?: FeesInfo }) {
  const qc = useQueryClient();
  const pid = d.portfolio.id;
  const [toDelete, setToDelete] = useState<Transaction | null>(null);
  const del = useMutation({
    mutationFn: (tid: number) => apiDelete<{ ok: boolean }>(`/api/portfolios/${pid}/transactions/${tid}`),
    onSuccess: () => { setToDelete(null); qc.invalidateQueries({ queryKey: ["portfolio", pid] }); qc.invalidateQueries({ queryKey: ["portfolios"] }); },
  });
  const cols: Column<Transaction>[] = [
    { key: "trade_date", label: "Ngày", render: (t) => fmtDate(t.trade_date) },
    { key: "side", label: "Loại", render: (t) => <Badge color={t.side === "buy" || t.side === "deposit" ? "var(--up)" : t.side === "sell" || t.side === "withdraw" ? "var(--down)" : "var(--blue)"}>{TX_SIDE_LABELS[t.side] ?? t.side}</Badge> },
    { key: "ticker", label: "Mã", render: (t) => t.ticker === "CASH" ? <span className="text-muted">Tiền</span> : <TickerLink ticker={t.ticker} /> },
    { key: "quantity", label: "KL", align: "right", render: (t) => t.side === "deposit" || t.side === "withdraw" ? "–" : fmt(t.quantity) },
    { key: "price", label: "Giá / số tiền", align: "right", render: (t) => t.side === "split" ? `×${fmt(t.price, 2)}` : fmt(t.price) },
    { key: "value", label: "Giá trị", align: "right", render: (t) => t.side === "split" || t.side === "dividend_stock" ? "–" : fmtMoney(t.quantity * t.price), sortValue: (t) => t.quantity * t.price },
    { key: "fee", label: "Phí/thuế", align: "right", render: (t) => t.fee || t.tax ? `${fmt(t.fee)} / ${fmt(t.tax)}` : <span className="text-muted text-xs">tự tính</span> },
    { key: "note", label: "Ghi chú", render: (t) => <span className="text-xs text-muted truncate max-w-48 inline-block" title={t.note}>{t.note || "–"}</span> },
    { key: "actions", label: "", render: (t) => <button className="btn-ghost !py-0.5 !px-1.5 text-down" title="Xóa giao dịch" onClick={() => setToDelete(t)}><Trash2 size={13} /></button> },
  ];
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Card className="xl:col-span-2" title="Thêm giao dịch" subtitle={fees ? `Phí mặc định ${fmtPct(fees.fee_rate * 100, 2, false)}, thuế bán ${fmtPct(fees.sell_tax_rate * 100, 2, false)}, lô ${fees.lot_size} cp – để trống phí/thuế để hệ thống tự tính` : "Để trống phí/thuế để hệ thống tự tính"}>
          <TransactionForm pid={pid} fees={fees} />
        </Card>
        <Card title="Nhập từ CSV / Excel" subtitle="Tải file mẫu, điền và nhập hàng loạt">
          <ImportTransactions pid={pid} />
        </Card>
      </div>
      <Card title="Lịch sử giao dịch" subtitle={`${d.transactions.length} giao dịch · mới nhất trước`}>
        <DataTable rows={d.transactions} columns={cols} rowKey={(t) => String(t.id)} defaultSort="trade_date" compact pageSize={30} />
      </Card>
      <Modal open={!!toDelete} onClose={() => setToDelete(null)} title="Xóa giao dịch?">
        {toDelete && <p className="text-sm">Xóa {TX_SIDE_LABELS[toDelete.side]?.toLowerCase()} <b>{toDelete.ticker}</b> ngày {fmtDate(toDelete.trade_date)} ({fmt(toDelete.quantity)} × {fmt(toDelete.price)})? Vị thế và giá vốn sẽ được tính lại.</p>}
        {del.error && <div className="mt-2"><ErrorBox error={del.error} /></div>}
        <div className="flex justify-end gap-2 mt-4">
          <button className="btn-ghost" onClick={() => setToDelete(null)}>Hủy</button>
          <button className="btn-primary !bg-down !text-white" disabled={del.isPending} onClick={() => toDelete && del.mutate(toDelete.id)}>Xóa</button>
        </div>
      </Modal>
    </div>
  );
}

/* ---------------------------------------------------------------- Tab Rủi ro */
function RiskTab({ d }: { d: PortfolioDetail }) {
  const betas = d.stress[0]?.detail ?? [];
  const exposure = 100 - d.cash_pct;
  const over = exposure > d.exposure_guide.max_exposure_pct;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card title="Tỷ trọng cổ phiếu so với khuyến nghị" subtitle="Theo Market Health Score hiện tại" right={<ShieldCheck size={16} className={over ? "t-down" : "t-up"} />}>
          <div className="flex items-end gap-3">
            <div><div className="text-2xl font-semibold num">{fmt(exposure, 1)}%</div><div className="text-xs text-muted">đang đầu tư</div></div>
            <div><div className={clsx("text-2xl font-semibold num", over ? "t-down" : "t-up")}>{d.exposure_guide.max_exposure_pct}%</div><div className="text-xs text-muted">tối đa khuyến nghị</div></div>
          </div>
          <div className="w-full h-2 rounded-full bg-card-2 mt-3 relative overflow-hidden">
            <div className="h-2 rounded-full" style={{ width: `${Math.min(100, exposure)}%`, background: over ? "var(--down)" : "var(--brand)" }} />
            <div className="absolute top-0 h-2 w-0.5 bg-text/70" style={{ left: `${d.exposure_guide.max_exposure_pct}%` }} />
          </div>
          <p className="text-xs text-muted mt-2">{d.exposure_guide.note}</p>
          {over && <p className="text-xs t-down mt-1">Danh mục đang vượt tỷ trọng khuyến nghị {fmt(exposure - d.exposure_guide.max_exposure_pct, 1)} điểm %.</p>}
          <Link href="/risk" className="btn-ghost !py-1 text-xs mt-3 inline-flex">Mở Quản trị vốn</Link>
        </Card>
        <Card title={<Explain term="Beta">Beta các mã nắm giữ</Explain>} subtitle="120 phiên so với VN-Index · dùng cho stress test">
          {betas.length === 0 ? <Empty text="Chưa có vị thế" /> : (
            <table className="table-base [&_td]:py-1 [&_th]:py-1">
              <thead><tr><th>Mã</th><th className="text-right">Beta</th><th className="text-right">Tỷ trọng</th><th className="text-right">Lỗ nếu VN-Index {fmtPct(d.stress[0]?.shock_pct ?? -3, 0)}</th></tr></thead>
              <tbody>
                {betas.map((b) => {
                  const pos = d.positions.find((p) => p.ticker === b.ticker);
                  return (
                    <tr key={b.ticker}>
                      <td><TickerLink ticker={b.ticker} /></td>
                      <td className={clsx("text-right num", b.beta > 1.3 ? "t-ref" : "")}>{fmt(b.beta, 2)}</td>
                      <td className="text-right num">{pos ? `${fmt(pos.weight_pct, 1)}%` : "–"}</td>
                      <td className="text-right num t-down">{fmtMoney(b.pnl)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>
        <Card title="Tỷ trọng từng mã" subtitle="Cảnh báo khi một mã vượt 35% tài sản">
          {d.health.weights ? (
            <div className="space-y-1.5">
              {Object.entries(d.health.weights).sort((a, b) => b[1] - a[1]).map(([t, w]) => (
                <div key={t} className="flex items-center gap-2 text-xs">
                  <span className="w-12 font-semibold">{t}</span>
                  <div className="flex-1 h-2 rounded-full bg-card-2"><div className="h-2 rounded-full" style={{ width: `${Math.min(100, w)}%`, background: w > 35 ? "var(--down)" : "var(--blue)" }} /></div>
                  <span className={clsx("w-12 text-right num", w > 35 && "t-down")}>{fmt(w, 1)}%</span>
                </div>
              ))}
            </div>
          ) : <Empty text="Chưa có vị thế" />}
        </Card>
      </div>
      <Card title="Stress test danh mục" subtitle="Nếu VN-Index giảm 3 / 5 / 10 / 20% thì danh mục mất bao nhiêu (theo beta từng mã)">
        <StressTable rows={d.stress} />
      </Card>
    </div>
  );
}
