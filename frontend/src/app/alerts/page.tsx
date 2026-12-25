"use client";

import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { Bell, BellOff, CheckCheck, Play, Plus, Send, Trash2 } from "lucide-react";
import { apiDelete, apiGet, apiPatch, apiPost, getData, type Envelope } from "@/lib/api";
import { useAuth } from "@/store/auth";
import { fmtDateTime } from "@/lib/format";
import { Badge, Card, DemoBadge, Empty, ErrorBox, Loading, Modal, PageHeader, TickerLink } from "@/components/ui";
import { RequireLogin } from "@/components/RequireLogin";

/* ---------------------------------------------------------------- kiểu dữ liệu theo routers/misc.py (RuleIn) + services/alerts.py */
type Rule = { id: number; name: string; kind: string; ticker: string | null; params: Record<string, unknown>; channels: string[]; priority: string; quiet_from: string | null; quiet_to: string | null; cooldown_minutes: number; enabled: boolean; last_fired_at: string | null };
type Event = { id: number; title: string; body: string; priority: string; channels_sent: string[]; read: boolean; created_at: string };
type Channels = { in_app: boolean; telegram: boolean; email: boolean; zalo: boolean; push: boolean };
type AlertsData = { rules: Rule[]; events: Event[]; kinds: Record<string, string>; channels: Channels; unread: number };
type Screen = { id: number; name: string; mine: boolean };
type RuleIn = { name: string; kind: string; ticker: string | null; params: Record<string, unknown>; channels: string[]; priority: string; quiet_from: string | null; quiet_to: string | null; cooldown_minutes: number; enabled: boolean };

const PRIORITY_COLOR: Record<string, string> = { high: "var(--down)", normal: "var(--blue)", low: "var(--muted)" };
const PRIORITY_LABEL: Record<string, string> = { high: "Cao", normal: "Bình thường", low: "Thấp" };
const CHANNEL_LABEL: Record<string, string> = { in_app: "Trong ứng dụng", telegram: "Telegram", email: "Email", zalo: "Zalo", push: "Push" };
/** Tham số theo loại cảnh báo (đọc trong services/alerts.py::_evaluate_rule) */
const KIND_PARAMS: Record<string, { key: string; label: string; type: "number" | "text" | "screen"; placeholder?: string; step?: number }[]> = {
  price_above: [{ key: "price", label: "Ngưỡng giá (đồng)", type: "number", step: 50 }],
  price_below: [{ key: "price", label: "Ngưỡng giá (đồng)", type: "number", step: 50 }],
  volume_spike: [{ key: "ratio", label: "Gấp bao nhiêu lần TB20 (mặc định 2)", type: "number", step: 0.1, placeholder: "2" }],
  ai_score_change: [{ key: "delta", label: "Biến động điểm AI tối thiểu (mặc định 8)", type: "number", step: 1, placeholder: "8" }],
  sector_flow: [{ key: "sector", label: "Ngành (bỏ trống = mọi ngành)", type: "text", placeholder: "Ngân hàng" }],
  news: [{ key: "min_impact", label: "Mức ảnh hưởng tối thiểu 1–5 (mặc định 4)", type: "number", step: 1, placeholder: "4" }],
  screen: [{ key: "screen_id", label: "Bộ lọc đã lưu", type: "screen" }],
};
const NEEDS_TICKER = new Set(["price_above", "price_below", "volume_spike", "ai_score_change"]);
const OPTIONAL_TICKER = new Set(["signal", "stop_hit", "target_hit", "news"]);
/** Loại có trong KINDS nhưng backend chưa có logic đánh giá */
const NOT_EVALUATED = new Set(["portfolio_risk"]);

export default function AlertsPage() {
  return (
    <div className="space-y-4">
      <RequireLogin feature="Cảnh báo">
        <AlertsInner />
      </RequireLogin>
    </div>
  );
}

function AlertsInner() {
  const token = useAuth((s) => s.token);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["alerts", token], queryFn: () => apiGet<Envelope<AlertsData>>("/api/alerts"), enabled: !!token, refetchInterval: 120_000 });
  const [ruleOpen, setRuleOpen] = useState(false);
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [runMsg, setRunMsg] = useState<string | null>(null);

  const invalidate = () => { qc.invalidateQueries({ queryKey: ["alerts"] }); qc.invalidateQueries({ queryKey: ["alerts-unread"] }); };
  const markRead = useMutation({ mutationFn: () => apiPost<{ ok: boolean }>("/api/alerts/read"), onSuccess: invalidate });
  const run = useMutation({
    mutationFn: () => apiPost<{ fired: number }>("/api/alerts/run"),
    onSuccess: (r) => { setRunMsg(r.fired > 0 ? `Đã tạo ${r.fired} cảnh báo mới.` : "Không có cảnh báo mới (các quy tắc chưa thỏa điều kiện, đang trong cooldown/khung giờ im lặng, hoặc sự kiện đã được gửi trước đó)."); invalidate(); },
  });
  const toggle = useMutation({ mutationFn: (r: Rule) => apiPatch<{ ok: boolean }>(`/api/alerts/rules/${r.id}?enabled=${!r.enabled}`), onSuccess: invalidate });
  const [toDelete, setToDelete] = useState<Rule | null>(null);
  const del = useMutation({ mutationFn: (id: number) => apiDelete<{ ok: boolean }>(`/api/alerts/rules/${id}`), onSuccess: () => { setToDelete(null); invalidate(); } });

  const meta = q.data?.meta;
  const d = q.data?.data;
  const events = (d?.events ?? []).filter((e) => filter === "all" || !e.read);

  return (
    <>
      <PageHeader
        title="Cảnh báo"
        desc="Quy tắc cảnh báo giá, khối lượng, tín hiệu, dòng tiền ngành, tin tức, bộ lọc… Có chống trùng, giới hạn tần suất và khung giờ im lặng."
        right={
          <div className="flex flex-wrap items-center gap-2">
            <DemoBadge isDemo={meta?.is_demo} asOf={meta?.as_of} />
            <button className="btn-ghost !py-1 text-xs" disabled={run.isPending} onClick={() => { setRunMsg(null); run.mutate(); }}><Play size={13} /> {run.isPending ? "Đang kiểm tra…" : "Chạy kiểm tra ngay"}</button>
            <button className="btn-primary !py-1" onClick={() => setRuleOpen(true)}><Plus size={14} /> Quy tắc mới</button>
          </div>
        }
      />
      {run.error && <ErrorBox error={run.error} />}
      {runMsg && <div className="rounded-lg border border-border bg-card-2 text-sm px-3 py-2">{runMsg}</div>}

      {q.isLoading && <Loading rows={8} />}
      {q.error && <ErrorBox error={q.error} />}

      {d && (
        <div className="grid grid-cols-1 xl:grid-cols-5 gap-4">
          {/* Sự kiện */}
          <Card
            className="xl:col-span-3"
            title={<span className="inline-flex items-center gap-2"><Bell size={14} className="text-brand" /> Sự kiện cảnh báo {d.unread > 0 && <span className="pill bg-down text-white">{d.unread} chưa đọc</span>}</span>}
            subtitle="Mỗi sự kiện chỉ phát một lần (khóa chống trùng); mỗi quy tắc nghỉ theo cooldown sau khi phát; khung giờ im lặng chỉ bỏ qua với ưu tiên khác Cao."
            right={
              <div className="flex items-center gap-1">
                <select className="input !w-auto !py-1 text-xs" value={filter} onChange={(e) => setFilter(e.target.value as "all" | "unread")}><option value="all">Tất cả</option><option value="unread">Chưa đọc</option></select>
                <button className="btn-ghost !py-1 text-xs" disabled={d.unread === 0 || markRead.isPending} onClick={() => markRead.mutate()}><CheckCheck size={13} /> Đánh dấu đã đọc</button>
              </div>
            }
          >
            {markRead.error && <ErrorBox error={markRead.error} />}
            {events.length === 0 ? <Empty text={filter === "unread" ? "Không còn cảnh báo chưa đọc" : "Chưa có cảnh báo. Tạo quy tắc rồi bấm “Chạy kiểm tra ngay”."} /> : (
              <div className="divide-y divide-border/60 max-h-[70vh] overflow-y-auto -mx-4 px-4">
                {events.map((e) => (
                  <div key={e.id} className={clsx("py-2.5 flex gap-3", !e.read && "bg-brand/5 -mx-4 px-4")}>
                    <div className="w-1 rounded-full shrink-0" style={{ background: PRIORITY_COLOR[e.priority] ?? "var(--muted)" }} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className={clsx("text-sm", !e.read && "font-semibold")}>{e.title}</div>
                        <div className="text-[11px] text-muted whitespace-nowrap">{fmtDateTime(e.created_at)}</div>
                      </div>
                      <div className="text-xs text-muted mt-0.5">{e.body}</div>
                      <div className="flex flex-wrap gap-1 mt-1">
                        <Badge color={PRIORITY_COLOR[e.priority]}>{PRIORITY_LABEL[e.priority] ?? e.priority}</Badge>
                        {e.channels_sent.map((c) => <span key={c} className="pill bg-card-2">{c === "telegram" && <Send size={10} />}{CHANNEL_LABEL[c] ?? c}</span>)}
                        {!e.read && <span className="pill bg-brand/15 text-brand">Mới</span>}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* Quy tắc + kênh */}
          <div className="xl:col-span-2 space-y-4">
            <Card title={`Quy tắc (${d.rules.length})`} subtitle="Bật/tắt, xóa. Quy tắc mới được kiểm tra ngay khi tạo.">
              {toggle.error && <ErrorBox error={toggle.error} />}
              {d.rules.length === 0 ? <Empty text="Chưa có quy tắc nào" /> : (
                <div className="space-y-2">
                  {d.rules.map((r) => (
                    <div key={r.id} className={clsx("rounded-lg border border-border px-3 py-2", !r.enabled && "opacity-60")}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-medium truncate">{r.name}</div>
                          <div className="text-[11px] text-muted">{d.kinds[r.kind] ?? r.kind}{r.ticker && <> · <TickerLink ticker={r.ticker} className="!text-xs" /></>}{Object.keys(r.params).length > 0 && <> · {Object.entries(r.params).map(([k, v]) => `${k}=${String(v)}`).join(", ")}</>}</div>
                          {NOT_EVALUATED.has(r.kind) && <div className="text-[11px] t-ref">Chưa khả dụng – backend chưa có logic đánh giá loại này.</div>}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button className="btn-ghost !py-0.5 !px-1.5" title={r.enabled ? "Tắt quy tắc" : "Bật quy tắc"} disabled={toggle.isPending} onClick={() => toggle.mutate(r)}>{r.enabled ? <Bell size={13} /> : <BellOff size={13} />}</button>
                          <button className="btn-ghost !py-0.5 !px-1.5 text-down" title="Xóa quy tắc (xóa cả sự kiện liên quan)" onClick={() => setToDelete(r)}><Trash2 size={13} /></button>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1 mt-1.5 text-[11px]">
                        <Badge color={PRIORITY_COLOR[r.priority]}>{PRIORITY_LABEL[r.priority] ?? r.priority}</Badge>
                        {r.channels.map((c) => <span key={c} className="pill bg-card-2">{CHANNEL_LABEL[c] ?? c}</span>)}
                        <span className="pill bg-card-2">Nghỉ {r.cooldown_minutes} phút</span>
                        {r.quiet_from && r.quiet_to && <span className="pill bg-card-2">Im lặng {r.quiet_from}–{r.quiet_to}</span>}
                        {r.last_fired_at && <span className="pill bg-card-2 text-muted">Lần cuối {fmtDateTime(r.last_fired_at)}</span>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card title="Kênh gửi" subtitle="Trạng thái cấu hình phía máy chủ">
              <div className="space-y-1.5 text-sm">
                {(Object.keys(CHANNEL_LABEL) as (keyof Channels)[]).map((c) => (
                  <div key={c} className="flex items-center justify-between">
                    <span>{CHANNEL_LABEL[c]}</span>
                    {d.channels[c] ? <Badge color="var(--up)">Sẵn sàng</Badge> : <Badge color="var(--muted)">Chưa khả dụng{c === "telegram" ? " – cần cấu hình TELEGRAM_BOT_TOKEN và TELEGRAM_CHAT_ID" : c === "email" || c === "zalo" || c === "push" ? " – chưa tích hợp" : ""}</Badge>}
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-muted mt-2">Telegram: đặt biến môi trường <code>TELEGRAM_BOT_TOKEN</code> (từ @BotFather) và <code>TELEGRAM_CHAT_ID</code> trong cấu hình backend rồi khởi động lại; cảnh báo có kênh Telegram sẽ gửi tin nhắn <code>[ƯU TIÊN] tiêu đề + nội dung</code>.</p>
            </Card>
          </div>
        </div>
      )}

      {d && <RuleModal open={ruleOpen} onClose={() => setRuleOpen(false)} kinds={d.kinds} channels={d.channels} onSaved={invalidate} />}

      <Modal open={!!toDelete} onClose={() => setToDelete(null)} title="Xóa quy tắc?">
        {toDelete && <p className="text-sm">Xóa quy tắc <b>{toDelete.name}</b> và toàn bộ sự kiện đã phát từ quy tắc này? Không thể hoàn tác.</p>}
        {del.error && <div className="mt-2"><ErrorBox error={del.error} /></div>}
        <div className="flex justify-end gap-2 mt-4">
          <button className="btn-ghost" onClick={() => setToDelete(null)}>Hủy</button>
          <button className="btn-primary !bg-down !text-white" disabled={del.isPending} onClick={() => toDelete && del.mutate(toDelete.id)}>Xóa</button>
        </div>
      </Modal>
    </>
  );
}

/* ---------------------------------------------------------------- Form quy tắc */
function RuleModal({ open, onClose, kinds, channels, onSaved }: { open: boolean; onClose: () => void; kinds: Record<string, string>; channels: Channels; onSaved: () => void }) {
  const token = useAuth((s) => s.token);
  const [kind, setKind] = useState("price_above");
  const [name, setName] = useState("");
  const [ticker, setTicker] = useState("");
  const [params, setParams] = useState<Record<string, string>>({});
  const [chan, setChan] = useState<string[]>(["in_app"]);
  const [priority, setPriority] = useState("normal");
  const [quietFrom, setQuietFrom] = useState("");
  const [quietTo, setQuietTo] = useState("");
  const [cooldown, setCooldown] = useState("60");
  const screens = useQuery({ queryKey: ["screens", token], queryFn: () => getData<Screen[]>("/api/screens"), enabled: !!token && open && kind === "screen" });

  const spec = KIND_PARAMS[kind] ?? [];
  const needsTicker = NEEDS_TICKER.has(kind);
  const optTicker = OPTIONAL_TICKER.has(kind);

  const mut = useMutation({
    mutationFn: () => {
      const p: Record<string, unknown> = {};
      for (const s of spec) {
        const v = params[s.key];
        if (v === undefined || v === "") continue;
        p[s.key] = s.type === "text" ? v : Number(v);
      }
      const body: RuleIn = {
        name: name.trim() || `${kinds[kind]}${ticker ? ` ${ticker.toUpperCase()}` : ""}`,
        kind, ticker: needsTicker || optTicker ? (ticker.trim() ? ticker.trim().toUpperCase() : null) : null, params: p, channels: chan, priority,
        quiet_from: quietFrom || null, quiet_to: quietTo || null, cooldown_minutes: Number(cooldown) || 60, enabled: true,
      };
      return apiPost<{ id: number }>("/api/alerts/rules", body);
    },
    onSuccess: () => { onSaved(); onClose(); setName(""); setTicker(""); setParams({}); },
  });

  const toggleChan = (c: string) => setChan((cs) => (cs.includes(c) ? cs.filter((x) => x !== c) : [...cs, c]));
  const requiredParamMissing = spec.some((s) => s.type === "screen" && !params[s.key]) || ((kind === "price_above" || kind === "price_below") && !params.price);

  return (
    <Modal open={open} onClose={onClose} title="Tạo quy tắc cảnh báo" wide>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); mut.mutate(); }}>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          <F label="Loại cảnh báo">
            <select className="input" value={kind} onChange={(e) => { setKind(e.target.value); setParams({}); }}>
              {Object.entries(kinds).map(([k, v]) => <option key={k} value={k}>{v}{NOT_EVALUATED.has(k) ? " (chưa khả dụng)" : ""}</option>)}
            </select>
            {NOT_EVALUATED.has(kind) && <div className="text-[11px] t-ref mt-1">Chưa khả dụng – backend chưa có logic đánh giá loại này; quy tắc sẽ được lưu nhưng không phát cảnh báo.</div>}
          </F>
          <F label="Tên quy tắc (tùy chọn)"><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={`${kinds[kind] ?? ""}${ticker ? ` ${ticker}` : ""}`} /></F>
          {(needsTicker || optTicker) && (
            <F label={needsTicker ? "Mã cổ phiếu" : "Mã cổ phiếu (bỏ trống = toàn thị trường)"}><input className="input uppercase" value={ticker} onChange={(e) => setTicker(e.target.value.toUpperCase())} placeholder="FPT" required={needsTicker} /></F>
          )}
          {spec.map((s) => (
            <F key={s.key} label={s.label}>
              {s.type === "screen" ? (
                <select className="input" value={params[s.key] ?? ""} onChange={(e) => setParams({ ...params, [s.key]: e.target.value })} required>
                  <option value="">— chọn bộ lọc —</option>
                  {screens.data?.map((sc) => <option key={sc.id} value={sc.id}>{sc.name}{!sc.mine ? " (chia sẻ)" : ""}</option>)}
                </select>
              ) : (
                <input className="input" type={s.type} step={s.step} value={params[s.key] ?? ""} onChange={(e) => setParams({ ...params, [s.key]: e.target.value })} placeholder={s.placeholder} required={kind === "price_above" || kind === "price_below"} />
              )}
              {s.type === "screen" && screens.data?.length === 0 && <div className="text-[11px] text-muted mt-1">Chưa có bộ lọc đã lưu – tạo ở trang Bộ lọc.</div>}
            </F>
          ))}
        </div>
        <div>
          <div className="text-xs text-muted mb-1">Kênh gửi</div>
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(CHANNEL_LABEL) as (keyof Channels)[]).map((c) => {
              const avail = channels[c];
              return (
                <button type="button" key={c} disabled={!avail} onClick={() => toggleChan(c)} className={clsx("pill border", chan.includes(c) ? "border-brand text-brand bg-brand/10" : "border-border text-muted", !avail && "opacity-50 cursor-not-allowed")} title={avail ? undefined : "Chưa khả dụng – cần cấu hình phía máy chủ"}>
                  {CHANNEL_LABEL[c]}{!avail && " · chưa khả dụng"}
                </button>
              );
            })}
          </div>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          <F label="Ưu tiên">
            <select className="input" value={priority} onChange={(e) => setPriority(e.target.value)}><option value="low">Thấp</option><option value="normal">Bình thường</option><option value="high">Cao (bỏ qua giờ im lặng)</option></select>
          </F>
          <F label="Nghỉ giữa 2 lần (phút)"><input className="input" type="number" min={0} step={5} value={cooldown} onChange={(e) => setCooldown(e.target.value)} /></F>
          <F label="Im lặng từ"><input className="input" type="time" value={quietFrom} onChange={(e) => setQuietFrom(e.target.value)} /></F>
          <F label="Im lặng đến"><input className="input" type="time" value={quietTo} onChange={(e) => setQuietTo(e.target.value)} /></F>
        </div>
        {mut.error && <ErrorBox error={mut.error} />}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Hủy</button>
          <button className="btn-primary" disabled={mut.isPending || chan.length === 0 || requiredParamMissing || (needsTicker && !ticker.trim())}>{mut.isPending ? "Đang lưu…" : "Lưu và kiểm tra ngay"}</button>
        </div>
      </form>
    </Modal>
  );
}

function F({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block text-xs text-muted">{label}<div className="mt-1">{children}</div></label>;
}
