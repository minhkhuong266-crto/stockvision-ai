"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { AlertTriangle, CheckCircle2, XCircle, Calculator } from "lucide-react";
import { apiGet, apiPost, getData, type Envelope } from "@/lib/api";
import { useAuth } from "@/store/auth";
import { fmt, fmtMoney, fmtPct, scoreColor } from "@/lib/format";
import { Badge, Card, DemoBadge, Empty, ErrorBox, Explain, Loading, PageHeader, ScoreBar, StatTile, TickerLink } from "@/components/ui";
import { Gauge } from "@/components/charts/Gauge";
import { RequireLogin } from "@/components/RequireLogin";
import { StressTable } from "@/components/portfolio/StressTable";
import type { ExposureGuide, FeesInfo, PortfolioDetail, PortfolioListItem, StressRow } from "@/components/portfolio/types";

/* ---------------------------------------------------------------- kiểu dữ liệu theo analysis/risk.py */
type SizeBody = { total_equity: number; risk_pct: number; entry: number; stop: number; ticker?: string; cash_available?: number; max_position_pct: number };
type Stage = { stage: string; pct: number; qty: number; condition: string };
type StopPlans = { atr: number; atr_stop_2x: number; atr_stop_3x: number; ma20_stop: number; swing_low_stop: number; trailing: { profit_pct: number; action: string }[] };
type SizeResult = {
  error?: string;
  risk_amount: number; risk_per_share_raw: number; cost_per_share: number; risk_per_share: number; quantity_raw: number; quantity: number; capital: number; capital_pct: number;
  max_loss_if_stop: number; gap_risk_note: string; constraints: string[]; stages: Stage[]; formula: string; stop_plans?: StopPlans; exposure_guide: ExposureGuide;
};
type AllocLine = { ticker: string; sector: string; price: number; weight_pct: number; quantity: number; amount: number; ai_score: number; stop_suggest: number };
type AllocPlan = { name: string; invest_pct: number; cash_pct: number; lines: AllocLine[]; max_loss_at_stop: number; note: string };
type Health = { current: { score: number; label: string; color: string } };

const DEFAULT_SIZE: SizeBody = { total_equity: 100_000_000, risk_pct: 0.01, entry: 25000, stop: 23000, ticker: "HPG", max_position_pct: 0.25 };
const DEFAULT_SHOCKS = [-3, -5, -10, -20];

export default function RiskPage() {
  return (
    <div className="space-y-4">
      <RequireLogin feature="Quản trị vốn">
        <RiskInner />
      </RequireLogin>
    </div>
  );
}

function RiskInner() {
  const token = useAuth((s) => s.token);
  const health = useQuery({ queryKey: ["health"], queryFn: () => apiGet<Envelope<Health>>("/api/market/health") });
  const system = useQuery({ queryKey: ["system-fees"], queryFn: () => getData<{ fees: FeesInfo }>("/api/system"), staleTime: 600_000 });
  const portfolios = useQuery({ queryKey: ["portfolios", token], queryFn: () => apiGet<Envelope<PortfolioListItem[]>>("/api/portfolios"), enabled: !!token });

  // (a) Tính quy mô vị thế – tự chạy với tham số mặc định để có exposure_guide ngay
  const [form, setForm] = useState<SizeBody>(DEFAULT_SIZE);
  const [sizeBody, setSizeBody] = useState<SizeBody>(DEFAULT_SIZE);
  const size = useQuery({ queryKey: ["risk-size", sizeBody], queryFn: () => apiPost<Envelope<SizeResult>>("/api/risk/position-size", sizeBody) });

  // (e) Phân bổ
  const [amountInput, setAmountInput] = useState("100000000");
  const [amount, setAmount] = useState(100_000_000);
  const alloc = useQuery({ queryKey: ["risk-alloc", amount], queryFn: () => apiPost<Envelope<AllocPlan[]>>("/api/risk/allocate", { amount }) });

  // (d) Stress test trên danh mục đã chọn
  const [selected, setPid] = useState<number | null>(null);
  const pid = useMemo(() => {
    const items = portfolios.data?.data ?? [];
    if (selected !== null && items.some((p) => p.id === selected)) return selected;
    return items[0]?.id ?? null;
  }, [portfolios.data, selected]);
  const detail = useQuery({ queryKey: ["portfolio", pid, token], queryFn: () => apiGet<Envelope<PortfolioDetail>>(`/api/portfolios/${pid}`), enabled: !!token && pid !== null });
  const [shocksInput, setShocksInput] = useState(DEFAULT_SHOCKS.join(", "));
  const shocks = useMemo(() => shocksInput.split(/[,\s]+/).map(Number).filter((n) => Number.isFinite(n) && n !== 0), [shocksInput]);
  const holdings = useMemo(() => detail.data?.data.positions.map((p) => ({ ticker: p.ticker, market_value: p.market_value })) ?? [], [detail.data]);
  const stress = useQuery({
    queryKey: ["risk-stress", pid, shocks, holdings, detail.data?.data.cash],
    queryFn: () => apiPost<Envelope<StressRow[]>>("/api/risk/stress", { holdings, cash: detail.data?.data.cash ?? 0, shocks: shocks.length ? shocks : DEFAULT_SHOCKS }),
    enabled: !!detail.data && holdings.length > 0,
  });

  const meta = health.data?.meta ?? size.data?.meta;
  const hs = health.data?.data.current;
  const res = size.data?.data;
  const guide: ExposureGuide | undefined = res?.exposure_guide ?? detail.data?.data.exposure_guide;
  const fees = system.data?.fees;

  return (
    <>
      <PageHeader title="Quản trị vốn" desc="Tính khối lượng theo rủi ro, kế hoạch giải ngân nhiều lần, dừng lỗ, tỷ trọng theo sức khỏe thị trường, stress test và phương án phân bổ." right={<DemoBadge isDemo={meta?.is_demo} asOf={meta?.as_of} />} />

      {/* (c) Tỷ trọng theo sức khỏe thị trường + (f) checklist */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card title={<Explain term="Market Health Score">Tỷ trọng cổ phiếu khuyến nghị</Explain>} subtitle="Theo sức khỏe thị trường hiện tại">
          {health.isLoading && <Loading />}
          {health.error && <ErrorBox error={health.error} />}
          {hs && (
            <div className="flex items-center gap-4">
              <Gauge value={hs.score} size={150} label={hs.label} />
              <div className="flex-1">
                <div className="text-xs text-muted">Tối đa nên đầu tư</div>
                <div className="text-3xl font-bold num" style={{ color: guide ? scoreColor(guide.max_exposure_pct) : undefined }}>{guide ? `${guide.max_exposure_pct}%` : "–"}</div>
                <div className="text-xs text-muted mt-1">{guide?.note ?? "Đang tải khuyến nghị…"}</div>
              </div>
            </div>
          )}
          <div className="text-[11px] text-muted mt-2">Thang: &lt;21 → 10% · 21–40 → 30% · 41–55 → 50% · 56–70 → 75% · 71–85 → 90% · ≥86 → 70% (kiểm tra quá nhiệt).</div>
        </Card>
        <div className="lg:col-span-2">
          <RulesChecklist form={form} guide={guide} detail={detail.data?.data} portfolios={portfolios.data?.data ?? []} pid={pid} onPick={setPid} />
        </div>
      </div>

      {/* (a) Position size + (b) stop plans */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card title={<span className="inline-flex items-center gap-1.5"><Calculator size={14} className="text-brand" /> Tính khối lượng theo rủi ro</span>} subtitle={fees ? `Phí ${fmtPct(fees.fee_rate * 100, 2, false)} · thuế bán ${fmtPct(fees.sell_tax_rate * 100, 2, false)} · trượt giá 0,3% · lô ${fees.lot_size}` : "Phí, thuế, trượt giá và lô theo cấu hình hệ thống"}>
          <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); setSizeBody({ ...form, ticker: form.ticker?.trim() ? form.ticker.trim().toUpperCase() : undefined, cash_available: form.cash_available || undefined }); }}>
            <Field label="Tổng tài sản (đồng)"><input className="input" type="number" min={0} step={1000000} value={form.total_equity} onChange={(e) => setForm({ ...form, total_equity: Number(e.target.value) })} required /></Field>
            <Field label="Rủi ro mỗi lệnh (% tài sản)">
              <div className="flex gap-1">
                <input className="input" type="number" min={0.1} max={10} step={0.1} value={+(form.risk_pct * 100).toFixed(2)} onChange={(e) => setForm({ ...form, risk_pct: Number(e.target.value) / 100 })} required />
                {[0.5, 1, 2].map((p) => <button type="button" key={p} className={clsx("btn-ghost !px-2 text-xs", form.risk_pct === p / 100 && "border-brand text-brand")} onClick={() => setForm({ ...form, risk_pct: p / 100 })}>{p}%</button>)}
              </div>
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Giá mua"><input className="input" type="number" min={0} step={50} value={form.entry} onChange={(e) => setForm({ ...form, entry: Number(e.target.value) })} required /></Field>
              <Field label="Giá cắt lỗ"><input className="input" type="number" min={0} step={50} value={form.stop} onChange={(e) => setForm({ ...form, stop: Number(e.target.value) })} required /></Field>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Mã (để lấy ATR/MA20)"><input className="input uppercase" value={form.ticker ?? ""} onChange={(e) => setForm({ ...form, ticker: e.target.value.toUpperCase() })} placeholder="HPG" /></Field>
              <Field label="Tỷ trọng tối đa 1 mã (%)"><input className="input" type="number" min={1} max={100} step={1} value={+(form.max_position_pct * 100).toFixed(0)} onChange={(e) => setForm({ ...form, max_position_pct: Number(e.target.value) / 100 })} /></Field>
            </div>
            <Field label="Tiền mặt khả dụng (tùy chọn)"><input className="input" type="number" min={0} step={1000000} value={form.cash_available ?? ""} onChange={(e) => setForm({ ...form, cash_available: e.target.value ? Number(e.target.value) : undefined })} placeholder="Bỏ trống nếu không giới hạn" /></Field>
            {form.entry <= form.stop && <div className="text-xs t-down">Giá cắt lỗ phải thấp hơn giá mua.</div>}
            <button className="btn-primary w-full" disabled={size.isFetching || form.entry <= form.stop}>{size.isFetching ? "Đang tính…" : "Tính khối lượng"}</button>
          </form>
        </Card>

        <Card className="lg:col-span-2" title="Kết quả & kế hoạch giải ngân" subtitle={res?.formula}>
          {size.isLoading && <Loading rows={6} />}
          {size.error && <ErrorBox error={size.error} />}
          {res?.error && <ErrorBox error={res.error} />}
          {res && !res.error && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                <StatTile label="Khối lượng mua" value={`${fmt(res.quantity)} cp`} sub={`${fmt(res.quantity / (fees?.lot_size ?? 100))} lô · thô ${fmt(res.quantity_raw)}`} />
                <StatTile label="Giá trị vị thế" value={fmtMoney(res.capital)} sub={`${fmt(res.capital_pct, 1)}% tài sản`} />
                <StatTile label="Số tiền rủi ro" value={fmtMoney(res.risk_amount)} sub={`Lỗ tối đa khi dừng ${fmtMoney(res.max_loss_if_stop)}`} valueClass="t-down" />
                <StatTile label="Rủi ro mỗi cp" value={fmt(res.risk_per_share)} sub={`Chênh giá ${fmt(res.risk_per_share_raw)} + phí/thuế/trượt ${fmt(res.cost_per_share)}`} />
              </div>
              {res.constraints.length > 0 && (
                <div className="rounded-lg border border-ref/40 bg-ref/10 text-xs px-3 py-2 flex gap-2"><AlertTriangle size={14} className="t-ref mt-0.5 shrink-0" /><span>{res.constraints.join(" · ")}</span></div>
              )}
              <div>
                <div className="text-xs font-semibold mb-1.5">Kế hoạch giải ngân 3 bước</div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                  {res.stages.map((s, i) => (
                    <div key={s.stage} className="rounded-lg bg-card-2 px-3 py-2">
                      <div className="flex items-center justify-between"><span className="text-sm font-semibold"><Explain term={s.stage}>{i + 1}. {s.stage}</Explain></span><Badge color="var(--brand)">{fmt(s.pct * 100, 0)}%</Badge></div>
                      <div className="text-lg font-semibold num">{fmt(s.qty)} cp <span className="text-xs text-muted font-normal">≈ {fmtMoney(s.qty * sizeBody.entry)}</span></div>
                      <div className="text-[11px] text-muted mt-0.5">{s.condition}</div>
                    </div>
                  ))}
                </div>
              </div>
              <RRBox entry={sizeBody.entry} stop={sizeBody.stop} />
              <div className="text-[11px] text-muted flex gap-1.5"><AlertTriangle size={12} className="shrink-0 mt-0.5" />{res.gap_risk_note}</div>
              {res.stop_plans && <StopPlansBox sp={res.stop_plans} entry={sizeBody.entry} ticker={sizeBody.ticker} />}
              {!res.stop_plans && sizeBody.ticker && <div className="text-xs text-muted">Không tìm thấy dữ liệu mã {sizeBody.ticker} để tính kế hoạch dừng lỗ ATR/MA20.</div>}
            </div>
          )}
        </Card>
      </div>

      {/* (d) Stress test */}
      <Card
        title="Stress test danh mục"
        subtitle="Nếu VN-Index giảm mạnh, danh mục chịu tác động bao nhiêu theo beta từng mã"
        right={
          <div className="flex flex-wrap items-center gap-2">
            {portfolios.data && portfolios.data.data.length > 0 && (
              <select className="input !w-auto !py-1 text-xs" value={pid ?? ""} onChange={(e) => setPid(Number(e.target.value))}>
                {portfolios.data.data.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            )}
            <input className="input !w-40 !py-1 text-xs" value={shocksInput} onChange={(e) => setShocksInput(e.target.value)} title="Các mức sốc (%), cách nhau bằng dấu phẩy" />
          </div>
        }
      >
        {portfolios.isLoading && <Loading />}
        {portfolios.error && <ErrorBox error={portfolios.error} />}
        {portfolios.data && portfolios.data.data.length === 0 && <Empty text="Chưa có danh mục. Tạo danh mục và thêm giao dịch ở trang Danh mục." />}
        {detail.isLoading && <Loading />}
        {detail.error && <ErrorBox error={detail.error} />}
        {detail.data && holdings.length === 0 && <Empty text="Danh mục chưa có vị thế cổ phiếu." />}
        {stress.isLoading && holdings.length > 0 && <Loading />}
        {stress.error && <ErrorBox error={stress.error} />}
        {stress.data && (
          <>
            <div className="text-xs text-muted mb-2 num">Danh mục {detail.data?.data.portfolio.name}: {holdings.length} mã · thị giá {fmtMoney(detail.data?.data.stock_value)} · tiền mặt {fmtMoney(detail.data?.data.cash)}</div>
            <StressTable rows={stress.data.data} />
          </>
        )}
      </Card>

      {/* (e) Phân bổ 3 mức rủi ro */}
      <Card
        title="Phương án phân bổ vốn theo mức rủi ro"
        subtitle="Thận trọng (biến động thấp, điểm AI > 60) · Cân bằng (điểm AI > 65) · Tăng trưởng (Radar & sức mạnh tương đối) · tối đa 2 mã/ngành, dừng lỗ gợi ý −7%"
        right={
          <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); setAmount(Number(amountInput) || 0); }}>
            <input className="input !w-40 !py-1 text-xs" type="number" min={1000000} step={1000000} value={amountInput} onChange={(e) => setAmountInput(e.target.value)} />
            <button className="btn-primary !py-1 text-xs" disabled={alloc.isFetching}>Mô phỏng</button>
          </form>
        }
      >
        {alloc.isLoading && <Loading rows={6} />}
        {alloc.error && <ErrorBox error={alloc.error} />}
        {alloc.data && alloc.data.data.length === 0 && <Empty text="Không có cổ phiếu đủ điều kiện cho các phương án hiện tại." />}
        {alloc.data && alloc.data.data.length > 0 && (
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-3">
            {alloc.data.data.map((p) => (
              <div key={p.name} className="rounded-lg border border-border overflow-hidden">
                <div className="px-3 py-2 bg-card-2 flex items-center justify-between">
                  <div className="font-semibold text-sm">{p.name}</div>
                  <div className="text-xs text-muted num">Đầu tư {fmt(p.invest_pct, 0)}% · Tiền mặt {fmt(p.cash_pct, 1)}%</div>
                </div>
                <table className="table-base [&_td]:py-1 [&_th]:py-1">
                  <thead><tr><th>Mã</th><th className="text-right">Tỷ trọng</th><th className="text-right">KL</th><th className="text-right">Giá trị</th><th className="text-right">Dừng lỗ</th></tr></thead>
                  <tbody>
                    {p.lines.map((l) => (
                      <tr key={l.ticker}>
                        <td><TickerLink ticker={l.ticker} /><div className="text-[10px] text-muted">{l.sector} · AI {fmt(l.ai_score, 0)}</div></td>
                        <td className="text-right num">{fmt(l.weight_pct, 1)}%</td>
                        <td className="text-right num">{fmt(l.quantity)}</td>
                        <td className="text-right num">{fmtMoney(l.amount)}</td>
                        <td className="text-right num t-down">{fmt(l.stop_suggest)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="px-3 py-2 text-[11px] text-muted border-t border-border">Lỗ tối đa nếu tất cả chạm dừng lỗ: <span className="t-down num">{fmtMoney(p.max_loss_at_stop)}</span> · {p.note}</div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </>
  );
}

/* ---------------------------------------------------------------- phụ trợ */
function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block text-xs text-muted">{label}<div className="mt-1">{children}</div></label>;
}

/** Tỷ lệ lợi nhuận/rủi ro: người dùng nhập giá mục tiêu, tính R:R = (mục tiêu − mua)/(mua − dừng). */
function RRBox({ entry, stop }: { entry: number; stop: number }) {
  const [target, setTarget] = useState("");
  const t = Number(target);
  const risk = entry - stop;
  const rr = t > entry && risk > 0 ? (t - entry) / risk : null;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg bg-card-2 px-3 py-2">
      <div className="text-xs font-semibold"><Explain term="Tỷ lệ lợi nhuận/rủi ro">Tỷ lệ lợi nhuận / rủi ro (R:R)</Explain></div>
      <input className="input !w-36 !py-1 text-xs" type="number" min={0} step={50} placeholder="Giá mục tiêu" value={target} onChange={(e) => setTarget(e.target.value)} />
      {rr !== null ? (
        <span className={clsx("text-sm font-semibold num", rr >= 2 ? "t-up" : rr >= 1 ? "t-ref" : "t-down")}>1 : {fmt(rr, 2)} {rr >= 2 ? "– đạt chuẩn (≥ 2)" : rr >= 1 ? "– chấp nhận được" : "– không nên vào lệnh"}</span>
      ) : <span className="text-xs text-muted">Nhập giá mục tiêu cao hơn giá mua để tính (chuẩn ≥ 1:2).</span>}
      <span className="text-[11px] text-muted num ml-auto">Rủi ro/cp {fmt(risk)} · Dừng lỗ cách giá mua {fmtPct(entry ? (-risk / entry) * 100 : null)}</span>
    </div>
  );
}

function StopPlansBox({ sp, entry, ticker }: { sp: StopPlans; entry: number; ticker?: string }) {
  const items: [string, number][] = [["ATR ×2", sp.atr_stop_2x], ["ATR ×3", sp.atr_stop_3x], ["MA20 −2%", sp.ma20_stop], ["Đáy 10 phiên −1%", sp.swing_low_stop]];
  return (
    <div>
      <div className="text-xs font-semibold mb-1.5">Kế hoạch dừng lỗ {ticker && <>cho <TickerLink ticker={ticker} /></>} <span className="text-muted font-normal">(<Explain term="ATR">ATR</Explain> hiện tại {fmt(sp.atr)} đ)</span></div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        {items.map(([k, v]) => (
          <div key={k} className="rounded-lg bg-card-2 px-3 py-2">
            <div className="text-[11px] text-muted">{k}</div>
            <div className="text-sm font-semibold num">{fmt(v)}</div>
            <div className={clsx("text-[11px] num", v < entry ? "t-down" : "t-ref")}>{fmtPct(entry ? ((v - entry) / entry) * 100 : null)} so với giá mua</div>
          </div>
        ))}
      </div>
      <div className="text-xs font-semibold mt-3 mb-1">Dời dừng lỗ theo lợi nhuận (trailing)</div>
      <div className="flex flex-wrap gap-1.5">
        {sp.trailing.map((t) => <span key={t.profit_pct} className="pill bg-card-2"><b className="t-up num">+{t.profit_pct}%</b> → {t.action}</span>)}
      </div>
    </div>
  );
}

/** (f) Checklist quy tắc quản trị vốn, đối chiếu với danh mục đã chọn khi có dữ liệu. */
function RulesChecklist({ form, guide, detail, portfolios, pid, onPick }: { form: SizeBody; guide?: ExposureGuide; detail?: PortfolioDetail; portfolios: PortfolioListItem[]; pid: number | null; onPick: (id: number) => void }) {
  const weights = detail?.health.weights ?? {};
  const sectors = detail?.health.sector_weights ?? {};
  const maxStock = Object.entries(weights).sort((a, b) => b[1] - a[1])[0];
  const maxSector = Object.entries(sectors).sort((a, b) => b[1] - a[1])[0];
  const exposure = detail ? 100 - detail.cash_pct : null;
  const margin = detail && detail.equity ? (detail.portfolio.margin_debt / detail.equity) * 100 : null;
  const rules: { rule: string; limit: string; actual?: string; ok?: boolean; why: string }[] = [
    { rule: "Rủi ro mỗi lệnh", limit: `≤ ${fmt(form.risk_pct * 100, 1)}% tài sản`, why: "Mất tối đa 1–2% NAV cho một lệnh sai giúp sống sót qua chuỗi thua.", actual: undefined },
    { rule: "Tỷ trọng tối đa 1 mã", limit: `≤ ${fmt(form.max_position_pct * 100, 0)}% (cảnh báo khi > 35%)`, actual: maxStock ? `${maxStock[0]} ${fmt(maxStock[1], 1)}%` : undefined, ok: maxStock ? maxStock[1] <= Math.max(form.max_position_pct * 100, 35) : undefined, why: "Portfolio Health trừ điểm tập trung cổ phiếu theo HHI; một mã trên 35% là rủi ro lớn." },
    { rule: "Tỷ trọng tối đa 1 ngành", limit: "≤ 40% (cảnh báo khi > 50%)", actual: maxSector ? `${maxSector[0]} ${fmt(maxSector[1], 1)}%` : undefined, ok: maxSector ? maxSector[1] <= 40 : undefined, why: "Các mã cùng ngành thường cùng giảm; phương án phân bổ cũng giới hạn 2 mã/ngành." },
    { rule: "Tổng tỷ trọng cổ phiếu", limit: guide ? `≤ ${guide.max_exposure_pct}% theo sức khỏe thị trường` : "theo sức khỏe thị trường", actual: exposure !== null ? `${fmt(exposure, 1)}%` : undefined, ok: exposure !== null && guide ? exposure <= guide.max_exposure_pct : undefined, why: guide?.note ?? "Thị trường yếu thì giữ nhiều tiền mặt hơn." },
    { rule: "Dư nợ margin", limit: "≤ 30% tài sản", actual: margin !== null ? `${fmt(margin, 1)}%` : undefined, ok: margin !== null ? margin <= 30 : undefined, why: "Đòn bẩy khuếch đại thua lỗ và có thể bị bán giải chấp đúng đáy." },
    { rule: "Tương quan giữa các mã", limit: "≤ 0,6", actual: detail?.health.avg_correlation !== undefined ? fmt(detail.health.avg_correlation, 2) : undefined, ok: detail?.health.avg_correlation !== undefined ? detail.health.avg_correlation <= 0.6 : undefined, why: "Tương quan cao nghĩa là đa dạng hóa chỉ trên danh nghĩa." },
    { rule: "Tỷ lệ lợi nhuận/rủi ro", limit: "≥ 1 : 2", why: "Chỉ cần thắng 35–40% số lệnh vẫn có lãi nếu R:R ≥ 2." },
  ];
  return (
    <Card
      title="Checklist quy tắc quản trị vốn"
      subtitle={detail ? `Đối chiếu với danh mục “${detail.portfolio.name}” · Health ${fmt(detail.health.score, 1)}/100` : "Chọn danh mục để đối chiếu số liệu thực tế"}
      right={portfolios.length > 0 && (
        <select className="input !w-auto !py-1 text-xs" value={pid ?? ""} onChange={(e) => onPick(Number(e.target.value))}>
          {portfolios.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      )}
    >
      {detail && <div className="mb-2"><ScoreBar value={detail.health.score} /></div>}
      <div className="overflow-x-auto">
        <table className="table-base [&_td]:py-1.5 [&_th]:py-1">
          <thead><tr><th>Quy tắc</th><th>Giới hạn</th><th>Danh mục</th><th>Vì sao</th></tr></thead>
          <tbody>
            {rules.map((r) => (
              <tr key={r.rule}>
                <td className="font-medium">{r.rule}</td>
                <td className="num">{r.limit}</td>
                <td className="num">
                  {r.actual === undefined ? <span className="text-muted text-xs">{detail ? "–" : "chưa chọn"}</span> : (
                    <span className={clsx("inline-flex items-center gap-1", r.ok ? "t-up" : "t-down")}>{r.ok ? <CheckCircle2 size={14} /> : <XCircle size={14} />}{r.actual}</span>
                  )}
                </td>
                <td className="text-xs text-muted whitespace-normal min-w-56">{r.why}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {detail && detail.health.risks.length > 0 && (
        <div className="mt-2 text-xs space-y-1">
          {detail.health.risks.map((r, i) => <div key={i} className="flex gap-1.5"><AlertTriangle size={13} className="t-ref shrink-0 mt-0.5" />{r}</div>)}
        </div>
      )}
      {!detail && portfolios.length === 0 && <div className="text-xs text-muted mt-2">Chưa có danh mục – <Link href="/portfolio" className="text-brand underline">tạo danh mục</Link> để đối chiếu.</div>}
    </Card>
  );
}
