"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { Brain, CheckCircle2, Copy, NotebookPen, Trash2, TrendingDown, TrendingUp } from "lucide-react";
import { apiDelete, apiGet, apiPost, type Envelope } from "@/lib/api";
import { useAuth } from "@/store/auth";
import { changeClass, fmt, fmtDate, fmtPct, scoreColor } from "@/lib/format";
import { Badge, Card, DataTable, DemoBadge, Empty, ErrorBox, Loading, Modal, PageHeader, ScoreBar, ScorePill, Tabs, TickerLink, type Column } from "@/components/ui";
import { RequireLogin } from "@/components/RequireLogin";

/* ---------------------------------------------------------------- kiểu dữ liệu theo routers/misc.py (JournalIn) + analysis/journal_ai.py */
type Entry = {
  id: number; ticker: string; side: "buy" | "sell"; trade_date: string; price: number; quantity: number; reason: string; plan: string;
  planned_stop: number | null; planned_target: number | null; emotion_before: string; emotion_after: string; mistakes: string; outcome_pct: number | null; strategy: string;
};
type EntryIn = Omit<Entry, "id">;
type Finding = { type: string; title: string; count: number; detail: string };
type Analysis = { discipline_score: number; findings: Finding[]; stats: { entries: number; with_plan: number; avg_outcome_pct: number | null; win_rate_pct: number | null; emotions: Record<string, number> } };
type Report = { period: string; message?: string; from?: string; to?: string; current?: Analysis; previous?: Analysis; delta_discipline?: number; advice?: string[] };
type JournalData = { entries: Entry[]; analysis: Analysis; weekly: Report; monthly: Report };

/** 7 hành vi backend kiểm tra (journal_ai.analyze_entries) – hiển thị cả khi không phát hiện. */
const BEHAVIORS: { type: string; title: string; hint: string }[] = [
  { type: "mua_duoi", title: "Mua đuổi", hint: "Mua sau khi giá đã tăng > 6% trong 3 phiên." },
  { type: "ban_hoang_loan", title: "Bán hoảng loạn", hint: "Bán khi giá giảm > 5% trong 2 phiên với tâm lý lo sợ/hoảng." },
  { type: "khong_cat_lo", title: "Không tuân thủ cắt lỗ", hint: "Bán lỗ sâu hơn kế hoạch dừng lỗ > 3 điểm %." },
  { type: "chot_som", title: "Chốt lời quá sớm", hint: "Chốt khi chưa đạt 50% quãng đường tới mục tiêu." },
  { type: "giao_dich_qua_nhieu", title: "Giao dịch quá nhiều", hint: "Hơn 12 lệnh trong 4 tuần." },
  { type: "tap_trung_von", title: "Tập trung vốn quá mức", hint: "Một lệnh mua > 30% tài sản (cần tổng tài sản để đánh giá)." },
  { type: "thieu_nhat_quan", title: "Thay đổi chiến lược thiếu nhất quán", hint: "Dùng ≥ 4 chiến lược khác nhau, không chiến lược nào chiếm 40%." },
];
const STRATEGIES = ["breakout", "pullback", "trend_following", "mean_reversion", "swing", "dài hạn", "khác"];
const EMOTIONS = ["bình tĩnh", "tự tin", "hưng phấn", "lo lắng", "sợ", "hoảng", "tiếc nuối", "chán nản"];

const EMPTY: EntryIn = { ticker: "", side: "buy", trade_date: new Date().toISOString().slice(0, 10), price: 0, quantity: 0, reason: "", plan: "", planned_stop: null, planned_target: null, emotion_before: "", emotion_after: "", mistakes: "", outcome_pct: null, strategy: "" };

export default function JournalPage() {
  return (
    <div className="space-y-4">
      <RequireLogin feature="Nhật ký giao dịch">
        <JournalInner />
      </RequireLogin>
    </div>
  );
}

function JournalInner() {
  const token = useAuth((s) => s.token);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["journal", token], queryFn: () => apiGet<Envelope<JournalData>>("/api/journal"), enabled: !!token });
  const [form, setForm] = useState<EntryIn>(EMPTY);
  const [formOpen, setFormOpen] = useState(false);
  const [toDelete, setToDelete] = useState<Entry | null>(null);
  const [period, setPeriod] = useState<"weekly" | "monthly">("weekly");

  const add = useMutation({
    mutationFn: (body: EntryIn) => apiPost<{ ok: boolean }>("/api/journal", { ...body, ticker: body.ticker.trim().toUpperCase() }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["journal"] }); setForm(EMPTY); setFormOpen(false); },
  });
  const del = useMutation({
    mutationFn: (id: number) => apiDelete<{ ok: boolean }>(`/api/journal/${id}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["journal"] }); setToDelete(null); },
  });

  const meta = q.data?.meta;
  const d = q.data?.data;

  const cols: Column<Entry>[] = [
    { key: "trade_date", label: "Ngày", render: (e) => fmtDate(e.trade_date) },
    { key: "side", label: "Lệnh", render: (e) => <Badge color={e.side === "buy" ? "var(--up)" : "var(--down)"}>{e.side === "buy" ? "Mua" : "Bán"}</Badge> },
    { key: "ticker", label: "Mã", render: (e) => <TickerLink ticker={e.ticker} /> },
    { key: "price", label: "Giá", align: "right", render: (e) => fmt(e.price) },
    { key: "quantity", label: "KL", align: "right", render: (e) => fmt(e.quantity) },
    { key: "plan", label: "Kế hoạch", render: (e) => <div className="text-xs whitespace-normal max-w-48"><div>{e.plan || <span className="text-muted">–</span>}</div><div className="text-[10px] text-muted num">{e.planned_stop ? `Dừng ${fmt(e.planned_stop)}` : ""}{e.planned_target ? ` · Mục tiêu ${fmt(e.planned_target)}` : ""}</div></div>, sortValue: (e) => e.plan },
    { key: "reason", label: "Lý do", render: (e) => <span className="text-xs whitespace-normal max-w-48 inline-block">{e.reason || "–"}</span> },
    { key: "strategy", label: "Chiến lược", render: (e) => e.strategy ? <span className="pill bg-card-2">{e.strategy}</span> : "–" },
    { key: "emotion_before", label: "Cảm xúc", render: (e) => <span className="text-xs">{e.emotion_before || "–"}{e.emotion_after ? ` → ${e.emotion_after}` : ""}</span> },
    { key: "outcome_pct", label: "Kết quả", align: "right", render: (e) => <span className={changeClass(e.outcome_pct)}>{fmtPct(e.outcome_pct)}</span> },
    { key: "mistakes", label: "Bài học / sai lầm", render: (e) => <span className="text-xs whitespace-normal max-w-48 inline-block text-muted">{e.mistakes || "–"}</span> },
    { key: "actions", label: "", render: (e) => (
      <div className="flex gap-1">
        <button className="btn-ghost !py-0.5 !px-1.5" title="Sao chép vào form (backend chưa có API sửa trực tiếp)" onClick={() => { const { id: _id, ...rest } = e; void _id; setForm(rest); setFormOpen(true); }}><Copy size={13} /></button>
        <button className="btn-ghost !py-0.5 !px-1.5 text-down" title="Xóa" onClick={() => setToDelete(e)}><Trash2 size={13} /></button>
      </div>
    ) },
  ];

  return (
    <>
      <PageHeader
        title="Nhật ký giao dịch"
        desc="Ghi lại lý do, kế hoạch, cảm xúc của từng lệnh. AI phát hiện 7 hành vi sai lầm phổ biến và chấm điểm kỷ luật theo tuần/tháng."
        right={
          <div className="flex items-center gap-2">
            <DemoBadge isDemo={meta?.is_demo} asOf={meta?.as_of} />
            <button className="btn-primary !py-1" onClick={() => { setForm(EMPTY); setFormOpen(true); }}><NotebookPen size={14} /> Ghi nhật ký</button>
          </div>
        }
      />

      {q.isLoading && <Loading rows={8} />}
      {q.error && <ErrorBox error={q.error} />}

      {d && (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Điểm kỷ luật + 7 hành vi */}
            <Card className="lg:col-span-2" title={<span className="inline-flex items-center gap-1.5"><Brain size={14} className="text-brand" /> Phân tích hành vi bằng AI</span>} subtitle={`${d.analysis.stats.entries} lệnh · ${d.analysis.stats.with_plan} lệnh có kế hoạch · điểm kỷ luật = 100 − 5 điểm mỗi lần vi phạm (tối đa 20/hành vi)`} right={<ScorePill score={d.analysis.discipline_score} />}>
              <div className="flex items-center gap-3 mb-3">
                <div className="text-3xl font-bold num" style={{ color: scoreColor(d.analysis.discipline_score) }}>{fmt(d.analysis.discipline_score)}</div>
                <div className="flex-1"><ScoreBar value={d.analysis.discipline_score} height={8} /><div className="text-[11px] text-muted mt-1">Điểm kỷ luật toàn bộ nhật ký</div></div>
                <div className="text-xs text-muted num text-right">
                  <div>Tỷ lệ thắng: <b className="text-text">{fmtPct(d.analysis.stats.win_rate_pct, 1, false)}</b></div>
                  <div>Kết quả TB: <b className={changeClass(d.analysis.stats.avg_outcome_pct)}>{fmtPct(d.analysis.stats.avg_outcome_pct)}</b></div>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {BEHAVIORS.map((b) => {
                  const f = d.analysis.findings.find((x) => x.type === b.type);
                  return (
                    <div key={b.type} className={clsx("rounded-lg border px-3 py-2", f ? "border-down/40 bg-down/10" : "border-border bg-card-2/50")}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium">{b.title}</span>
                        {f ? <Badge color="var(--down)">{f.count} lần</Badge> : <span className="inline-flex items-center gap-1 text-xs t-up"><CheckCircle2 size={13} /> Không phát hiện</span>}
                      </div>
                      <div className="text-[11px] text-muted mt-0.5">{f ? f.detail : b.hint}</div>
                    </div>
                  );
                })}
              </div>
              {Object.keys(d.analysis.stats.emotions).length > 0 && (
                <div className="mt-3 text-xs"><span className="text-muted">Cảm xúc trước lệnh: </span>{Object.entries(d.analysis.stats.emotions).sort((a, b) => b[1] - a[1]).map(([k, v]) => <span key={k} className="pill bg-card-2 mr-1">{k} ×{v}</span>)}</div>
              )}
            </Card>

            {/* Báo cáo tuần/tháng */}
            <Card title="Báo cáo kỷ luật" right={<Tabs<"weekly" | "monthly"> tabs={[{ key: "weekly", label: "Tuần" }, { key: "monthly", label: "Tháng" }]} value={period} onChange={setPeriod} className="!border-0" />}>
              <PeriodReport r={d[period]} />
            </Card>
          </div>

          <Card title="Các lệnh đã ghi" subtitle={`${d.entries.length} lệnh · mới nhất trước · dùng nút sao chép để tạo bản sửa rồi xóa bản cũ`}>
            {d.entries.length === 0 ? <Empty text="Chưa có nhật ký. Bấm “Ghi nhật ký” để thêm lệnh đầu tiên." /> : <DataTable rows={d.entries} columns={cols} rowKey={(e) => String(e.id)} defaultSort="trade_date" compact pageSize={25} />}
          </Card>
        </>
      )}

      {/* Form thêm */}
      <Modal open={formOpen} onClose={() => setFormOpen(false)} title="Ghi nhật ký giao dịch" wide>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); add.mutate(form); }}>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            <L label="Mã"><input className="input uppercase" value={form.ticker} onChange={(e) => setForm({ ...form, ticker: e.target.value.toUpperCase() })} required placeholder="FPT" /></L>
            <L label="Lệnh"><select className="input" value={form.side} onChange={(e) => setForm({ ...form, side: e.target.value as "buy" | "sell" })}><option value="buy">Mua</option><option value="sell">Bán</option></select></L>
            <L label="Ngày"><input className="input" type="date" value={form.trade_date} onChange={(e) => setForm({ ...form, trade_date: e.target.value })} required /></L>
            <L label="Chiến lược"><input className="input" list="jr-strats" value={form.strategy} onChange={(e) => setForm({ ...form, strategy: e.target.value })} placeholder="breakout" /><datalist id="jr-strats">{STRATEGIES.map((s) => <option key={s} value={s} />)}</datalist></L>
            <L label="Giá (đồng)"><input className="input" type="number" min={0} step={50} value={form.price || ""} onChange={(e) => setForm({ ...form, price: Number(e.target.value) })} required /></L>
            <L label="Khối lượng"><input className="input" type="number" min={0} step={100} value={form.quantity || ""} onChange={(e) => setForm({ ...form, quantity: Number(e.target.value) })} required /></L>
            <L label="Dừng lỗ dự kiến"><input className="input" type="number" min={0} step={50} value={form.planned_stop ?? ""} onChange={(e) => setForm({ ...form, planned_stop: e.target.value ? Number(e.target.value) : null })} /></L>
            <L label="Mục tiêu dự kiến"><input className="input" type="number" min={0} step={50} value={form.planned_target ?? ""} onChange={(e) => setForm({ ...form, planned_target: e.target.value ? Number(e.target.value) : null })} /></L>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            <L label="Lý do vào lệnh"><textarea className="input min-h-16" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="Vượt nền với khối lượng lớn, ngành dẫn dắt…" /></L>
            <L label="Kế hoạch (dừng lỗ / chốt lời / thời gian)"><textarea className="input min-h-16" value={form.plan} onChange={(e) => setForm({ ...form, plan: e.target.value })} placeholder="Cắt lỗ -7%, chốt 1/3 tại +10%…" /></L>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            <L label="Cảm xúc trước lệnh"><input className="input" list="jr-emo" value={form.emotion_before} onChange={(e) => setForm({ ...form, emotion_before: e.target.value })} placeholder="bình tĩnh / hưng phấn / sợ" /></L>
            <L label="Cảm xúc sau lệnh"><input className="input" list="jr-emo" value={form.emotion_after} onChange={(e) => setForm({ ...form, emotion_after: e.target.value })} /></L>
            <datalist id="jr-emo">{EMOTIONS.map((s) => <option key={s} value={s} />)}</datalist>
            <L label="Kết quả (%) – nếu đã đóng"><input className="input" type="number" step={0.1} value={form.outcome_pct ?? ""} onChange={(e) => setForm({ ...form, outcome_pct: e.target.value ? Number(e.target.value) : null })} /></L>
            <L label="Bài học / sai lầm"><input className="input" value={form.mistakes} onChange={(e) => setForm({ ...form, mistakes: e.target.value })} placeholder="Mua đuổi, không đặt dừng lỗ…" /></L>
          </div>
          <div className="text-[11px] text-muted">AI dùng “Cảm xúc trước lệnh” (sợ/hoảng/lo lắng) để nhận diện bán hoảng loạn; “Dừng lỗ/Mục tiêu dự kiến” để kiểm tra tuân thủ kế hoạch và chốt sớm.</div>
          {add.error && <ErrorBox error={add.error} />}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost" onClick={() => setFormOpen(false)}>Hủy</button>
            <button className="btn-primary" disabled={add.isPending || !form.ticker || form.price <= 0 || form.quantity <= 0}>{add.isPending ? "Đang lưu…" : "Lưu nhật ký"}</button>
          </div>
        </form>
      </Modal>

      <Modal open={!!toDelete} onClose={() => setToDelete(null)} title="Xóa nhật ký?">
        {toDelete && <p className="text-sm">Xóa lệnh {toDelete.side === "buy" ? "mua" : "bán"} <b>{toDelete.ticker}</b> ngày {fmtDate(toDelete.trade_date)}? Không thể hoàn tác.</p>}
        {del.error && <div className="mt-2"><ErrorBox error={del.error} /></div>}
        <div className="flex justify-end gap-2 mt-4">
          <button className="btn-ghost" onClick={() => setToDelete(null)}>Hủy</button>
          <button className="btn-primary !bg-down !text-white" disabled={del.isPending} onClick={() => toDelete && del.mutate(toDelete.id)}>Xóa</button>
        </div>
      </Modal>
    </>
  );
}

function L({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block text-xs text-muted">{label}<div className="mt-1">{children}</div></label>;
}

function PeriodReport({ r }: { r: Report }) {
  if (!r.current) return <Empty text={r.message ?? "Chưa có dữ liệu"} />;
  const delta = r.delta_discipline ?? 0;
  return (
    <div className="space-y-3">
      <div className="text-xs text-muted">{fmtDate(r.from)} → {fmtDate(r.to)} (tính từ lệnh gần nhất)</div>
      <div className="flex items-center gap-3">
        <div><div className="text-[11px] text-muted">Kỳ này</div><div className="text-2xl font-bold num" style={{ color: scoreColor(r.current.discipline_score) }}>{fmt(r.current.discipline_score)}</div></div>
        <div><div className="text-[11px] text-muted">Kỳ trước</div><div className="text-2xl font-bold num text-muted">{fmt(r.previous?.discipline_score)}</div></div>
        <div className={clsx("ml-auto inline-flex items-center gap-1 text-sm font-semibold num", delta > 0 ? "t-up" : delta < 0 ? "t-down" : "text-muted")}>
          {delta > 0 ? <TrendingUp size={16} /> : delta < 0 ? <TrendingDown size={16} /> : null}{delta > 0 ? "+" : ""}{fmt(delta)} điểm
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-lg bg-card-2 px-3 py-2"><div className="text-muted">Số lệnh</div><div className="font-semibold num">{r.current.stats.entries} <span className="text-muted font-normal">(kỳ trước {r.previous?.stats.entries ?? 0})</span></div></div>
        <div className="rounded-lg bg-card-2 px-3 py-2"><div className="text-muted">Có kế hoạch</div><div className="font-semibold num">{r.current.stats.with_plan}/{r.current.stats.entries}</div></div>
      </div>
      {r.current.findings.length > 0 && (
        <ul className="text-xs space-y-1">
          {r.current.findings.map((f) => <li key={f.type} className="flex gap-1.5"><span className="t-down">•</span><span><b>{f.title}</b> ({f.count}): {f.detail}</span></li>)}
        </ul>
      )}
      <div>
        <div className="text-xs font-semibold mb-1">Lời khuyên</div>
        <ul className="text-xs space-y-1">{(r.advice ?? []).map((a, i) => <li key={i} className="flex gap-1.5"><CheckCircle2 size={13} className="text-brand shrink-0 mt-0.5" />{a}</li>)}</ul>
      </div>
    </div>
  );
}
