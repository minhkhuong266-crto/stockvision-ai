"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { Gamepad2, RotateCcw } from "lucide-react";
import { apiGet, apiPost, getData, type Envelope } from "@/lib/api";
import { useAuth } from "@/store/auth";
import { changeClass, fmt, fmtDate, fmtDateTime, fmtMoney, fmtPct } from "@/lib/format";
import { Badge, Card, DataTable, DemoBadge, Empty, ErrorBox, Explain, Loading, Modal, PageHeader, StatTile, TickerLink, type Column } from "@/components/ui";
import { RequireLogin } from "@/components/RequireLogin";
import type { FeesInfo } from "@/components/portfolio/types";

/* ---------------------------------------------------------------- kiểu dữ liệu theo services/paper.py + routers/misc.py */
type PaperPosition = { ticker: string; quantity: number; avg_cost: number; price: number; market_value: number; pnl: number; pnl_pct: number; last_buy: string | null; sellable: boolean };
type PaperOrder = { id: number; ticker: string; side: "buy" | "sell"; quantity: number; order_type: string; limit_price: number | null; fill_price: number | null; fee: number; tax: number; status: "filled" | "rejected"; reason: string; trade_date: string; created_at: string };
type PaperSummary = {
  account: { id: number; name: string; initial_cash: number; cash: number; created_at: string };
  positions: PaperPosition[]; equity: number; stock_value: number; pnl: number; return_pct: number; vnindex_return_pct: number; orders: PaperOrder[];
};
type OrderResult = { id: number; status: "filled" | "rejected"; reason: string; fill_price: number | null; fee: number; tax: number };

export default function PaperPage() {
  return (
    <div className="space-y-4">
      <RequireLogin feature="Giao dịch ảo">
        <PaperInner />
      </RequireLogin>
    </div>
  );
}

function PaperInner() {
  const token = useAuth((s) => s.token);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["paper", token], queryFn: () => apiGet<Envelope<PaperSummary>>("/api/paper"), enabled: !!token });
  const system = useQuery({ queryKey: ["system-fees"], queryFn: () => getData<{ fees: FeesInfo }>("/api/system"), staleTime: 600_000 });
  const [resetOpen, setResetOpen] = useState(false);
  const [resetCash, setResetCash] = useState("100000000");
  const reset = useMutation({
    mutationFn: () => apiPost<{ ok: boolean }>("/api/paper/reset", { initial_cash: Number(resetCash) || 100_000_000 }),
    onSuccess: () => { setResetOpen(false); qc.invalidateQueries({ queryKey: ["paper"] }); },
  });

  const meta = q.data?.meta;
  const d = q.data?.data;
  const fees = system.data?.fees;

  return (
    <>
      <PageHeader
        title="Giao dịch ảo"
        desc="Luyện tập với tiền ảo: khớp theo giá đóng cửa gần nhất (hoặc giá giới hạn trong biên độ phiên), có phí, thuế và quy tắc T+2 như thật."
        right={
          <div className="flex items-center gap-2">
            <DemoBadge isDemo={meta?.is_demo} asOf={meta?.as_of} />
            <button className="btn-ghost !py-1 text-xs" onClick={() => setResetOpen(true)}><RotateCcw size={13} /> Đặt lại tài khoản</button>
          </div>
        }
      />

      <Modal open={resetOpen} onClose={() => setResetOpen(false)} title="Đặt lại tài khoản giả lập?">
        <p className="text-sm">Toàn bộ lệnh và vị thế sẽ bị xóa, tiền mặt được đặt lại về số dư ban đầu. Không thể hoàn tác.</p>
        <label className="block text-xs text-muted mt-3">Số dư ban đầu (đồng)
          <input className="input mt-1" type="number" min={1000000} step={10000000} value={resetCash} onChange={(e) => setResetCash(e.target.value)} />
        </label>
        {reset.error && <div className="mt-2"><ErrorBox error={reset.error} /></div>}
        <div className="flex justify-end gap-2 mt-4">
          <button className="btn-ghost" onClick={() => setResetOpen(false)}>Hủy</button>
          <button className="btn-primary !bg-down !text-white" disabled={reset.isPending} onClick={() => reset.mutate()}>{reset.isPending ? "Đang đặt lại…" : "Đặt lại"}</button>
        </div>
      </Modal>

      {q.isLoading && <Loading rows={8} />}
      {q.error && <ErrorBox error={q.error} />}

      {d && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2">
            <StatTile label="Tổng tài sản (NAV)" value={fmtMoney(d.equity)} sub={`Vốn ban đầu ${fmtMoney(d.account.initial_cash)}`} />
            <StatTile label="Tiền mặt" value={fmtMoney(d.account.cash)} sub={d.equity ? `${fmt((d.account.cash / d.equity) * 100, 1)}% tài sản` : undefined} />
            <StatTile label="Giá trị cổ phiếu" value={fmtMoney(d.stock_value)} sub={`${d.positions.length} mã`} />
            <StatTile label="Lãi/lỗ" value={fmtMoney(d.pnl)} valueClass={changeClass(d.pnl)} sub={fmtPct(d.return_pct)} />
            <StatTile label="VN-Index cùng kỳ" value={fmtPct(d.vnindex_return_pct)} valueClass={changeClass(d.vnindex_return_pct)} sub={`Từ ${fmtDate(d.account.created_at)}`} />
            <StatTile label="So với VN-Index" value={fmtPct(d.return_pct - d.vnindex_return_pct)} valueClass={changeClass(d.return_pct - d.vnindex_return_pct)} sub="Chênh lệch điểm %" />
          </div>
          <div className="text-[11px] text-muted">Backend chưa cung cấp lịch sử NAV theo ngày cho tài khoản giả lập nên chưa vẽ được đường tài sản; theo dõi qua các ô trên và lịch sử lệnh.</div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <OrderTicket positions={d.positions} cash={d.account.cash} fees={fees} />
            <Card className="lg:col-span-2" title="Vị thế đang nắm giữ" subtitle={<Explain term="T+2">Cổ phiếu mua ngày T bán được từ T+2</Explain>}>
              {d.positions.length === 0 ? <Empty text="Chưa có vị thế. Đặt lệnh mua để bắt đầu." /> : (
                <div className="overflow-x-auto">
                  <table className="table-base [&_td]:py-1.5 [&_th]:py-1">
                    <thead><tr><th>Mã</th><th className="text-right">KL</th><th className="text-right">Giá vốn</th><th className="text-right">Giá</th><th className="text-right">Thị giá</th><th className="text-right">Lãi/lỗ</th><th>Trạng thái</th></tr></thead>
                    <tbody>
                      {d.positions.map((p) => (
                        <tr key={p.ticker}>
                          <td><TickerLink ticker={p.ticker} /></td>
                          <td className="text-right num">{fmt(p.quantity)}</td>
                          <td className="text-right num">{fmt(p.avg_cost)}</td>
                          <td className="text-right num">{fmt(p.price)}</td>
                          <td className="text-right num">{fmtMoney(p.market_value)}</td>
                          <td className={clsx("text-right num", changeClass(p.pnl))}>{fmtMoney(p.pnl)}<div className="text-[10px]">{fmtPct(p.pnl_pct)}</div></td>
                          <td>{p.sellable ? <Badge color="var(--up)">Được bán</Badge> : <Badge color="var(--ref)">Chờ về (T+2) · mua {fmtDate(p.last_buy)}</Badge>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>

          <OrderHistory orders={d.orders} />
        </>
      )}
    </>
  );
}

/* ---------------------------------------------------------------- Phiếu lệnh */
function OrderTicket({ positions, cash, fees }: { positions: PaperPosition[]; cash: number; fees?: FeesInfo }) {
  const qc = useQueryClient();
  const [ticker, setTicker] = useState("");
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [type, setType] = useState<"MP" | "LO">("MP");
  const [qty, setQty] = useState("100");
  const [limit, setLimit] = useState("");
  const [result, setResult] = useState<OrderResult | null>(null);

  const mut = useMutation({
    mutationFn: () => apiPost<Envelope<OrderResult>>("/api/paper/orders", { ticker: ticker.trim().toUpperCase(), side, quantity: Number(qty), order_type: type, limit_price: type === "LO" && limit ? Number(limit) : null }),
    onSuccess: (r) => { setResult(r.data); qc.invalidateQueries({ queryKey: ["paper"] }); },
  });

  const lot = fees?.lot_size ?? 100;
  const held = positions.find((p) => p.ticker === ticker.trim().toUpperCase());
  const qtyOk = Number(qty) > 0 && Number(qty) % lot === 0;
  const est = type === "LO" && limit ? Number(qty) * Number(limit) : null;

  return (
    <Card title={<span className="inline-flex items-center gap-1.5"><Gamepad2 size={14} className="text-brand" /> Đặt lệnh</span>} subtitle={fees ? `Phí ${fmtPct(fees.fee_rate * 100, 2, false)} · thuế bán ${fmtPct(fees.sell_tax_rate * 100, 2, false)} · lô ${lot} cp` : undefined}>
      <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); setResult(null); mut.mutate(); }}>
        <div className="grid grid-cols-2 gap-1">
          <button type="button" onClick={() => setSide("buy")} className={clsx("rounded-lg py-1.5 text-sm font-semibold border", side === "buy" ? "bg-up/20 text-up border-up/40" : "border-border text-muted")}>MUA</button>
          <button type="button" onClick={() => setSide("sell")} className={clsx("rounded-lg py-1.5 text-sm font-semibold border", side === "sell" ? "bg-down/20 text-down border-down/40" : "border-border text-muted")}>BÁN</button>
        </div>
        <label className="block text-xs text-muted">Mã cổ phiếu
          <input className="input mt-1 uppercase" value={ticker} onChange={(e) => setTicker(e.target.value.toUpperCase())} placeholder="FPT" required list="paper-held" />
          <datalist id="paper-held">{positions.map((p) => <option key={p.ticker} value={p.ticker} />)}</datalist>
        </label>
        {held && <div className="text-[11px] text-muted num">Đang giữ {fmt(held.quantity)} cp · giá vốn {fmt(held.avg_cost)} · {held.sellable ? "được bán" : "chưa về tài khoản (T+2)"}</div>}
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-xs text-muted">Loại lệnh
            <select className="input mt-1" value={type} onChange={(e) => setType(e.target.value as "MP" | "LO")}>
              <option value="MP">MP – thị trường</option>
              <option value="LO">LO – giới hạn</option>
            </select>
          </label>
          <label className="block text-xs text-muted">Khối lượng
            <input className="input mt-1" type="number" min={lot} step={lot} value={qty} onChange={(e) => setQty(e.target.value)} required />
          </label>
        </div>
        {type === "LO" && (
          <label className="block text-xs text-muted">Giá giới hạn (đồng)
            <input className="input mt-1" type="number" min={0} step={50} value={limit} onChange={(e) => setLimit(e.target.value)} placeholder="Trong biên độ phiên gần nhất" required />
          </label>
        )}
        {!qtyOk && qty && <div className="text-xs t-down">Khối lượng phải là bội số của {lot}.</div>}
        <div className="text-[11px] text-muted num">Tiền mặt khả dụng {fmtMoney(cash)}{est !== null && <> · giá trị ước tính {fmtMoney(est)}{fees && <> + phí {fmtMoney(est * fees.fee_rate)}</>}</>}</div>
        <button className={clsx("btn-primary w-full", side === "sell" && "!bg-down !text-white")} disabled={!ticker || !qtyOk || mut.isPending || (type === "LO" && !limit)}>{mut.isPending ? "Đang gửi…" : side === "buy" ? "Đặt lệnh MUA" : "Đặt lệnh BÁN"}</button>
      </form>
      {mut.error && <div className="mt-2"><ErrorBox error={mut.error} /></div>}
      {result && (
        <div className={clsx("mt-3 rounded-lg border px-3 py-2 text-sm", result.status === "filled" ? "border-up/40 bg-up/10" : "border-down/40 bg-down/10")}>
          <div className="font-semibold">{result.status === "filled" ? "Khớp lệnh" : "Bị từ chối"} <span className="text-xs text-muted">#{result.id}</span></div>
          {result.status === "filled" ? (
            <div className="text-xs num mt-1 space-y-0.5">
              <div>Giá khớp <b>{fmt(result.fill_price)}</b> đ · Phí {fmt(result.fee)} đ{result.tax ? <> · Thuế {fmt(result.tax)} đ</> : null}</div>
              {side === "buy" && <div className="text-muted">Cổ phiếu về tài khoản và được bán từ phiên T+2.</div>}
            </div>
          ) : <div className="text-xs t-down mt-1">{result.reason}</div>}
        </div>
      )}
    </Card>
  );
}

/* ---------------------------------------------------------------- Lịch sử lệnh */
function OrderHistory({ orders }: { orders: PaperOrder[] }) {
  const cols: Column<PaperOrder>[] = [
    { key: "created_at", label: "Thời gian", render: (o) => <span className="text-xs">{fmtDateTime(o.created_at)}<div className="text-[10px] text-muted">Phiên {fmtDate(o.trade_date)}</div></span> },
    { key: "side", label: "Lệnh", render: (o) => <Badge color={o.side === "buy" ? "var(--up)" : "var(--down)"}>{o.side === "buy" ? "Mua" : "Bán"} {o.order_type}</Badge> },
    { key: "ticker", label: "Mã", render: (o) => <TickerLink ticker={o.ticker} /> },
    { key: "quantity", label: "KL", align: "right", render: (o) => fmt(o.quantity) },
    { key: "limit_price", label: "Giá đặt", align: "right", render: (o) => o.limit_price ? fmt(o.limit_price) : <span className="text-muted">MP</span> },
    { key: "fill_price", label: "Giá khớp", align: "right", render: (o) => fmt(o.fill_price) },
    { key: "value", label: "Giá trị", align: "right", render: (o) => o.fill_price ? fmtMoney(o.quantity * o.fill_price) : "–", sortValue: (o) => (o.fill_price ?? 0) * o.quantity },
    { key: "fee", label: "Phí + thuế", align: "right", render: (o) => fmt(o.fee + o.tax) },
    { key: "status", label: "Trạng thái", render: (o) => o.status === "filled" ? <Badge color="var(--up)">Khớp</Badge> : <span className="inline-flex flex-col"><Badge color="var(--down)">Từ chối</Badge><span className="text-[10px] text-muted whitespace-normal max-w-56">{o.reason}</span></span> },
  ];
  return (
    <Card title="Lịch sử lệnh" subtitle={`${orders.length} lệnh gần nhất (tối đa 100)`}>
      {orders.length === 0 ? <Empty text="Chưa có lệnh nào" /> : <DataTable rows={orders} columns={cols} rowKey={(o) => String(o.id)} defaultSort="created_at" compact pageSize={25} />}
    </Card>
  );
}
