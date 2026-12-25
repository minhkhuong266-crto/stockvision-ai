"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { Plus, Trash2, Save, Play, FolderOpen, Sparkles, Wand2 } from "lucide-react";
import { apiDelete, apiGet, apiPost, getData, postData, type Envelope } from "@/lib/api";
import { useAuth } from "@/store/auth";
import { GRADE_COLORS, SIGNAL_LABELS } from "@/lib/format";
import { Card, DemoBadge, Empty, ErrorBox, Loading, Modal, PageHeader, Tabs } from "@/components/ui";
import { ScreenerResults } from "@/components/stock/ScreenerResults";
import type { ConditionGroup, ConditionLeaf, ConditionNode, PresetsPayload, SavedScreen, ScreenerField, ScreenerRow } from "@/components/stock/types";

/* ------------------------------------------------------------------ hằng số */
const GROUP_LABELS: Record<string, string> = { signal: "Tín hiệu", technical: "Kỹ thuật", flow: "Dòng tiền", strength: "Sức mạnh", fundamental: "Cơ bản", ai: "Điểm AI", sector: "Ngành", risk: "Rủi ro" };
const GROUP_ORDER = ["signal", "technical", "flow", "strength", "fundamental", "ai", "sector", "risk"];
/** Backend gán type "number" cho vài trường chuỗi; sửa lại phía client. */
const TEXT_FIELDS = new Set(["sector", "exchange", "signal_type", "grade"]);
const OPS_BY_TYPE: Record<ScreenerField["type"], { op: string; label: string }[]> = {
  number: [{ op: ">", label: "lớn hơn" }, { op: ">=", label: "≥" }, { op: "<", label: "nhỏ hơn" }, { op: "<=", label: "≤" }, { op: "==", label: "bằng" }, { op: "!=", label: "khác" }, { op: "between", label: "trong khoảng" }],
  bool: [{ op: "==", label: "là" }],
  text: [{ op: "==", label: "là" }, { op: "!=", label: "khác" }, { op: "in", label: "thuộc" }, { op: "contains", label: "chứa" }],
};
const SORT_OPTIONS = [["ai_score", "Điểm AI"], ["radar_score", "Điểm Radar"], ["smart_money_score", "Smart Money"], ["rs20", "RS 20 phiên"], ["market_cap", "Vốn hóa"], ["change_pct", "% thay đổi"], ["vol_ratio", "KL/TB20"], ["pe", "P/E"], ["roe", "ROE"], ["profit_growth", "Tăng trưởng LN"]] as const;
const NL_EXAMPLES = [
  "10 cổ phiếu ngân hàng ROE trên 15",
  "Cổ phiếu công nghệ tăng trưởng lợi nhuận trên 20% và P/E dưới 15",
  "Tìm cổ phiếu tích lũy ít nhất 15 phiên, dòng tiền tăng, mạnh hơn VN-Index",
  "Cổ phiếu thép có tín hiệu mua, khối lượng trên 150% trung bình",
  "Cổ phiếu cổ tức trên 5%, giá trên MA50, chưa tăng quá 10% trong 1 tháng",
  "15 mã bất động sản RSI từ 40 đến 60 được khối ngoại mua",
];

const isGroup = (n: ConditionNode): n is ConditionGroup => "children" in n;
const newLeaf = (): ConditionLeaf => ({ field: "ai_score", op: ">", value: 60 });
const newGroup = (op: ConditionGroup["op"] = "and"): ConditionGroup => ({ op, children: [newLeaf()] });

function updateAt(root: ConditionGroup, path: number[], fn: (n: ConditionNode) => ConditionNode | null): ConditionGroup {
  if (path.length === 0) { const r = fn(root); return r && isGroup(r) ? r : root; }
  const [i, ...rest] = path;
  const children = root.children.flatMap((c, idx) => {
    if (idx !== i) return [c];
    if (rest.length === 0) { const r = fn(c); return r ? [r] : []; }
    return isGroup(c) ? [updateAt(c, rest, fn)] : [c];
  });
  return { ...root, children };
}

function fieldType(f: ScreenerField | undefined): ScreenerField["type"] {
  if (!f) return "number";
  if (TEXT_FIELDS.has(f.key)) return "text";
  return f.type;
}

/* ------------------------------------------------------------------ trang */
export default function ScreenerPage() {
  const [tab, setTab] = useState<"presets" | "custom" | "natural">("presets");
  const presets = useQuery({ queryKey: ["screener-presets"], queryFn: () => apiGet<Envelope<PresetsPayload>>("/api/screener/presets") });
  const meta = presets.data?.meta;
  const payload = presets.data?.data;
  const [root, setRoot] = useState<ConditionGroup>(() => newGroup());
  const loadIntoBuilder = (g: ConditionGroup) => { setRoot(g); setTab("custom"); };

  return (
    <div className="space-y-4">
      <PageHeader title="Bộ lọc cổ phiếu" desc="30 bộ lọc có sẵn, bộ lọc tùy chỉnh VÀ/HOẶC/KHÔNG lồng nhau và lọc bằng câu tiếng Việt. Kết quả tính trên bảng đặc trưng mới nhất." right={<DemoBadge isDemo={meta?.is_demo} asOf={meta?.as_of} />} />
      <Tabs tabs={[{ key: "presets", label: "Bộ lọc có sẵn" }, { key: "custom", label: "Tùy chỉnh" }, { key: "natural", label: "Ngôn ngữ tự nhiên" }]} value={tab} onChange={setTab} />
      {presets.isLoading && <Loading rows={6} />}
      {presets.error && <ErrorBox error={presets.error} />}
      {payload && tab === "presets" && <PresetsTab payload={payload} />}
      {payload && tab === "custom" && <CustomTab payload={payload} root={root} setRoot={setRoot} />}
      {payload && tab === "natural" && <NaturalTab onOpenBuilder={loadIntoBuilder} />}
    </div>
  );
}

/* ------------------------------------------------------------------ (a) có sẵn */
function PresetsTab({ payload }: { payload: PresetsPayload }) {
  const [sel, setSel] = useState<number | null>(null);
  const res = useQuery({ queryKey: ["screener-preset", sel], queryFn: () => getData<{ id: number; name: string; items: ScreenerRow[] }>(`/api/screener/presets/${sel}`), enabled: sel !== null });
  const groups = useMemo(() => {
    const m = new Map<string, PresetsPayload["presets"]>();
    for (const p of payload.presets) m.set(p.group, [...(m.get(p.group) ?? []), p]);
    return [...m.entries()].sort((a, b) => GROUP_ORDER.indexOf(a[0]) - GROUP_ORDER.indexOf(b[0]));
  }, [payload]);
  const selected = payload.presets.find((p) => p.id === sel);
  return (
    <div className="space-y-4">
      <div className="space-y-3">
        {groups.map(([g, list]) => (
          <div key={g}>
            <div className="text-xs font-semibold text-muted uppercase tracking-wide mb-1.5">{GROUP_LABELS[g] ?? g} <span className="font-normal">({list.length})</span></div>
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-2">
              {list.map((p) => (
                <button key={p.id} onClick={() => setSel(p.id)} className={clsx("card text-left px-3 py-2 transition-colors", sel === p.id ? "border-brand bg-brand/10" : "hover:border-brand/50")}>
                  <div className="text-sm font-medium leading-snug">{p.name}</div>
                  <div className={clsx("text-xs num mt-1", p.count === 0 ? "text-muted" : "text-brand")}>{p.count} mã</div>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      {sel === null && <Empty text="Chọn một bộ lọc ở trên để xem danh sách mã" />}
      {sel !== null && (
        <ScreenerResults rows={res.data?.items} isLoading={res.isLoading} error={res.error} title={`Kết quả: ${selected?.name ?? ""}`} subtitle={res.data ? `${res.data.items.length} mã thỏa điều kiện · sắp xếp mặc định theo điểm AI` : undefined} filename={`bo-loc-${sel}.csv`} />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ (b) tùy chỉnh */
function CustomTab({ payload, root, setRoot }: { payload: PresetsPayload; root: ConditionGroup; setRoot: (g: ConditionGroup) => void }) {
  const token = useAuth((s) => s.token);
  const qc = useQueryClient();
  const [sort, setSort] = useState<string>("ai_score");
  const [desc, setDesc] = useState(true);
  const [limit, setLimit] = useState(100);
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [saveAlert, setSaveAlert] = useState(false);
  const [saveShared, setSaveShared] = useState(false);

  const run = useMutation({ mutationFn: () => postData<{ description: string; count: number; items: ScreenerRow[] }>("/api/screener/custom", { conditions: root, sort, desc, limit }) });
  const screens = useQuery({ queryKey: ["screens", token], queryFn: () => getData<SavedScreen[]>("/api/screens"), enabled: !!token });
  const save = useMutation({
    mutationFn: () => apiPost<{ id: number }>("/api/screens", { name: saveName.trim(), conditions: root, alert_enabled: saveAlert, shared: saveShared }),
    onSuccess: () => { setSaveOpen(false); setSaveName(""); qc.invalidateQueries({ queryKey: ["screens"] }); },
  });
  const del = useMutation({ mutationFn: (id: number) => apiDelete<{ ok: boolean }>(`/api/screens/${id}`), onSuccess: () => qc.invalidateQueries({ queryKey: ["screens"] }) });

  const leafCount = (n: ConditionNode): number => (isGroup(n) ? n.children.reduce((a, c) => a + leafCount(c), 0) : 1);
  const canRun = leafCount(root) > 0;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Card title="Điều kiện lọc" subtitle="Lồng nhóm VÀ / HOẶC / KHÔNG tùy ý. Giá trị % nhập dạng số (ví dụ 15 = 15%)." className="xl:col-span-2"
          right={
            <div className="flex gap-1">
              <button className="btn-ghost !py-1 text-xs" onClick={() => setRoot(newGroup())}>Làm mới</button>
              <button className="btn-ghost !py-1 text-xs" disabled={!token} title={token ? "Lưu bộ lọc này" : "Cần đăng nhập"} onClick={() => setSaveOpen(true)}><Save size={12} /> Lưu</button>
            </div>
          }
        >
          <GroupEditor node={root} path={[]} root={root} setRoot={setRoot} fields={payload.fields} sectors={payload.sectors} />
          <div className="flex flex-wrap items-center gap-2 mt-3 pt-3 border-t border-border">
            <label className="text-xs text-muted">Sắp xếp</label>
            <select className="input !w-auto !py-1 text-xs" value={sort} onChange={(e) => setSort(e.target.value)}>
              {SORT_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
            <button className="btn-ghost !py-1 text-xs" onClick={() => setDesc(!desc)}>{desc ? "Giảm dần ▼" : "Tăng dần ▲"}</button>
            <select className="input !w-auto !py-1 text-xs" value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
              {[20, 50, 100, 200].map((n) => <option key={n} value={n}>Tối đa {n}</option>)}
            </select>
            <button className="btn-primary !py-1.5 text-sm ml-auto" disabled={!canRun || run.isPending} onClick={() => run.mutate()}><Play size={14} /> {run.isPending ? "Đang lọc..." : "Chạy bộ lọc"}</button>
          </div>
        </Card>

        <Card title="Bộ lọc đã lưu" subtitle="Của bạn và bộ lọc được chia sẻ" right={<FolderOpen size={14} className="text-muted" />}>
          {!token && <div className="text-sm text-muted py-2">Đăng nhập để lưu và tải lại bộ lọc. <Link href="/login" className="text-brand underline">Đăng nhập</Link></div>}
          {token && screens.isLoading && <Loading rows={3} />}
          {token && screens.error && <ErrorBox error={screens.error} />}
          {token && screens.data && screens.data.length === 0 && <Empty text="Chưa có bộ lọc nào được lưu" />}
          <div className="space-y-2">
            {screens.data?.map((s) => (
              <div key={s.id} className="rounded-lg border border-border px-3 py-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-medium truncate">{s.name} {!s.mine && <span className="text-muted font-normal">(chia sẻ)</span>}</div>
                  <div className="flex gap-1 shrink-0">
                    <button className="btn-ghost !py-0.5 !px-1.5" title="Tải vào trình soạn" onClick={() => setRoot(s.conditions)}><FolderOpen size={12} /></button>
                    {s.mine && <button className="btn-ghost !py-0.5 !px-1.5 text-down" title="Xóa bộ lọc" disabled={del.isPending} onClick={() => { if (window.confirm(`Xóa bộ lọc "${s.name}"? Thao tác không hoàn tác.`)) del.mutate(s.id); }}><Trash2 size={12} /></button>}
                  </div>
                </div>
                <div className="text-muted mt-0.5 truncate">{describe(s.conditions, payload.fields)}</div>
                <div className="text-[10px] text-muted mt-0.5">{s.alert_enabled ? "Có cảnh báo" : "Không cảnh báo"}{s.last_matches && s.last_matches.length > 0 && ` · lần khớp gần nhất: ${s.last_matches.slice(0, 6).join(", ")}${s.last_matches.length > 6 ? "..." : ""}`}</div>
              </div>
            ))}
          </div>
          {del.error && <ErrorBox error={del.error} />}
        </Card>
      </div>

      {(run.data || run.isPending || run.error) && (
        <ScreenerResults rows={run.data?.items} isLoading={run.isPending} error={run.error} title={`Kết quả tùy chỉnh${run.data ? ` (${run.data.count} mã)` : ""}`} subtitle={run.data ? `Điều kiện: ${run.data.description}${run.data.count > run.data.items.length ? ` · hiển thị ${run.data.items.length}/${run.data.count}` : ""}` : undefined} filename="bo-loc-tuy-chinh.csv" />
      )}
      {!run.data && !run.isPending && !run.error && <p className="text-xs text-muted text-center">Điều kiện hiện tại: {describe(root, payload.fields)}</p>}

      <Modal open={saveOpen} onClose={() => setSaveOpen(false)} title="Lưu bộ lọc">
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (saveName.trim()) save.mutate(); }}>
          <input className="input" placeholder="Tên bộ lọc" value={saveName} onChange={(e) => setSaveName(e.target.value)} required maxLength={80} />
          <div className="text-xs text-muted">{describe(root, payload.fields)}</div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={saveAlert} onChange={(e) => setSaveAlert(e.target.checked)} /> Tạo cảnh báo khi có mã mới khớp bộ lọc</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={saveShared} onChange={(e) => setSaveShared(e.target.checked)} /> Chia sẻ với người dùng khác</label>
          {save.error && <ErrorBox error={save.error} />}
          <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={() => setSaveOpen(false)}>Hủy</button><button className="btn-primary" disabled={save.isPending || !saveName.trim()}>{save.isPending ? "Đang lưu..." : "Lưu"}</button></div>
        </form>
      </Modal>
    </div>
  );
}

function describe(n: ConditionNode, fields: ScreenerField[]): string {
  if (isGroup(n)) {
    const inner = n.children.map((c) => describe(c, fields));
    if (n.op === "not") return `KHÔNG (${inner[0] ?? ""})`;
    return inner.length ? `(${inner.join(n.op === "and" ? " VÀ " : " HOẶC ")})` : "(trống)";
  }
  const label = fields.find((f) => f.key === n.field)?.label ?? n.field;
  const v = Array.isArray(n.value) ? `[${n.value.join(", ")}]` : typeof n.value === "boolean" ? (n.value ? "có" : "không") : n.field === "signal_type" && typeof n.value === "string" ? SIGNAL_LABELS[n.value] ?? n.value : String(n.value);
  return `${label} ${n.op} ${v}`;
}

function GroupEditor({ node, path, root, setRoot, fields, sectors, depth = 0 }: { node: ConditionGroup; path: number[]; root: ConditionGroup; setRoot: (g: ConditionGroup) => void; fields: ScreenerField[]; sectors: string[]; depth?: number }) {
  const set = (p: number[], fn: (n: ConditionNode) => ConditionNode | null) => setRoot(updateAt(root, p, fn));
  return (
    <div className={clsx("rounded-lg border p-2 space-y-2", depth === 0 ? "border-border" : "border-dashed border-border bg-card-2/40")}>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-muted">Nhóm:</span>
        <div className="flex gap-0.5 rounded-md bg-card-2 p-0.5">
          {(["and", "or", "not"] as const).map((op) => (
            <button key={op} onClick={() => set(path, (n) => (isGroup(n) ? { ...n, op } : n))} className={clsx("px-2 py-0.5 rounded", node.op === op ? "bg-brand/20 text-brand font-semibold" : "text-muted hover:text-text")}>{op === "and" ? "VÀ" : op === "or" ? "HOẶC" : "KHÔNG"}</button>
          ))}
        </div>
        {node.op === "not" && node.children.length > 1 && <span className="text-ref">KHÔNG chỉ áp dụng cho điều kiện đầu tiên</span>}
        <div className="ml-auto flex gap-1">
          <button className="btn-ghost !py-0.5 !px-1.5" onClick={() => set(path, (n) => (isGroup(n) ? { ...n, children: [...n.children, newLeaf()] } : n))}><Plus size={12} /> Điều kiện</button>
          {depth < 3 && <button className="btn-ghost !py-0.5 !px-1.5" onClick={() => set(path, (n) => (isGroup(n) ? { ...n, children: [...n.children, newGroup(n.op === "and" ? "or" : "and")] } : n))}><Plus size={12} /> Nhóm</button>}
          {depth > 0 && <button className="btn-ghost !py-0.5 !px-1.5 text-down" onClick={() => set(path, () => null)}><Trash2 size={12} /></button>}
        </div>
      </div>
      {node.children.length === 0 && <div className="text-xs text-muted px-1">Nhóm trống – thêm điều kiện.</div>}
      {node.children.map((c, i) =>
        isGroup(c) ? (
          <GroupEditor key={i} node={c} path={[...path, i]} root={root} setRoot={setRoot} fields={fields} sectors={sectors} depth={depth + 1} />
        ) : (
          <LeafEditor key={i} leaf={c} fields={fields} sectors={sectors} onChange={(l) => set([...path, i], () => l)} onRemove={() => set([...path, i], () => null)} />
        ),
      )}
    </div>
  );
}

function LeafEditor({ leaf, fields, sectors, onChange, onRemove }: { leaf: ConditionLeaf; fields: ScreenerField[]; sectors: string[]; onChange: (l: ConditionLeaf) => void; onRemove: () => void }) {
  const f = fields.find((x) => x.key === leaf.field);
  const type = fieldType(f);
  const ops = OPS_BY_TYPE[type];
  const changeField = (key: string) => {
    const nf = fields.find((x) => x.key === key);
    const t = fieldType(nf);
    onChange({ field: key, op: OPS_BY_TYPE[t][0].op, value: t === "bool" ? true : t === "text" ? (key === "sector" ? sectors[0] ?? "" : key === "signal_type" ? "mua_xac_nhan" : key === "grade" ? "A" : key === "exchange" ? "HOSE" : "") : 0 });
  };
  const textOptions = leaf.field === "sector" ? sectors : leaf.field === "signal_type" ? Object.keys(SIGNAL_LABELS) : leaf.field === "grade" ? Object.keys(GRADE_COLORS) : leaf.field === "exchange" ? ["HOSE", "HNX", "UPCOM"] : null;
  const textLabel = (v: string) => (leaf.field === "signal_type" ? SIGNAL_LABELS[v] ?? v : v);
  const between = Array.isArray(leaf.value) ? (leaf.value as unknown[]) : [0, 0];

  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <select className="input !w-auto !py-1 text-xs" value={leaf.field} onChange={(e) => changeField(e.target.value)}>
        {fields.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
      </select>
      <select className="input !w-auto !py-1 text-xs" value={leaf.op} onChange={(e) => { const op = e.target.value; onChange({ ...leaf, op, value: op === "between" ? [0, 100] : op === "in" ? [] : Array.isArray(leaf.value) ? "" : leaf.value }); }}>
        {ops.map((o) => <option key={o.op} value={o.op}>{o.label}</option>)}
      </select>
      {type === "bool" && (
        <select className="input !w-auto !py-1 text-xs" value={String(leaf.value)} onChange={(e) => onChange({ ...leaf, value: e.target.value === "true" })}><option value="true">Có</option><option value="false">Không</option></select>
      )}
      {type === "number" && leaf.op !== "between" && <input type="number" step="any" className="input !w-28 !py-1 text-xs num" value={typeof leaf.value === "number" ? leaf.value : ""} onChange={(e) => onChange({ ...leaf, value: e.target.value === "" ? "" : Number(e.target.value) })} />}
      {type === "number" && leaf.op === "between" && (
        <>
          <input type="number" step="any" className="input !w-24 !py-1 text-xs num" value={String(between[0] ?? "")} onChange={(e) => onChange({ ...leaf, value: [Number(e.target.value), between[1]] })} />
          <span className="text-muted">và</span>
          <input type="number" step="any" className="input !w-24 !py-1 text-xs num" value={String(between[1] ?? "")} onChange={(e) => onChange({ ...leaf, value: [between[0], Number(e.target.value)] })} />
        </>
      )}
      {type === "text" && leaf.op === "in" && (
        textOptions ? (
          <select multiple className="input !w-48 !py-1 text-xs h-20" value={Array.isArray(leaf.value) ? (leaf.value as string[]) : []} onChange={(e) => onChange({ ...leaf, value: [...e.target.selectedOptions].map((o) => o.value) })}>
            {textOptions.map((v) => <option key={v} value={v}>{textLabel(v)}</option>)}
          </select>
        ) : <input className="input !w-48 !py-1 text-xs" placeholder="giá trị, cách nhau bằng dấu phẩy" value={Array.isArray(leaf.value) ? (leaf.value as string[]).join(",") : ""} onChange={(e) => onChange({ ...leaf, value: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) })} />
      )}
      {type === "text" && leaf.op !== "in" && (
        textOptions && leaf.op !== "contains" ? (
          <select className="input !w-auto !py-1 text-xs" value={String(leaf.value ?? "")} onChange={(e) => onChange({ ...leaf, value: e.target.value })}>
            {textOptions.map((v) => <option key={v} value={v}>{textLabel(v)}</option>)}
          </select>
        ) : <input className="input !w-40 !py-1 text-xs" value={String(leaf.value ?? "")} onChange={(e) => onChange({ ...leaf, value: e.target.value })} />
      )}
      {f && type === "number" && /%/.test(f.label) && <span className="text-muted">%</span>}
      <button className="btn-ghost !py-0.5 !px-1.5 text-down ml-auto" onClick={onRemove} title="Xóa điều kiện"><Trash2 size={12} /></button>
    </div>
  );
}

/* ------------------------------------------------------------------ (c) ngôn ngữ tự nhiên */
function NaturalTab({ onOpenBuilder }: { onOpenBuilder: (g: ConditionGroup) => void }) {
  const [text, setText] = useState("");
  const nl = useMutation({ mutationFn: (query: string) => postData<{ understood: string; conditions: ConditionGroup; notes: string[]; count: number; items: ScreenerRow[] }>("/api/screener/natural", { query }) });
  const submit = (q: string) => { setText(q); if (q.trim()) nl.mutate(q.trim()); };
  return (
    <div className="space-y-4">
      <Card title={<span className="inline-flex items-center gap-1.5"><Sparkles size={14} className="text-brand" /> Mô tả điều kiện bằng tiếng Việt</span>} subtitle="Bộ phân tích theo luật nhận diện ngành, ROE, P/E, P/B, tăng trưởng, RSI, tích lũy, khối lượng, cổ tức, MA, khối ngoại, tín hiệu mua, sức mạnh so với VN-Index, số lượng mã...">
        <form onSubmit={(e) => { e.preventDefault(); submit(text); }} className="space-y-2">
          <textarea className="input min-h-20" placeholder="Ví dụ: 10 cổ phiếu ngân hàng ROE trên 15, P/B dưới 1.5, giá trên MA20" value={text} onChange={(e) => setText(e.target.value)} />
          <div className="flex flex-wrap gap-1.5">
            {NL_EXAMPLES.map((ex) => <button type="button" key={ex} onClick={() => submit(ex)} className="pill border border-border text-muted hover:text-text hover:border-brand/50 text-[11px]">{ex}</button>)}
          </div>
          <div className="flex justify-end"><button className="btn-primary" disabled={!text.trim() || nl.isPending}><Wand2 size={14} /> {nl.isPending ? "Đang phân tích..." : "Lọc"}</button></div>
        </form>
        {nl.error && <div className="mt-2"><ErrorBox error={nl.error} /></div>}
        {nl.data && (
          <div className="mt-3 rounded-lg bg-card-2 px-3 py-2 text-sm space-y-1">
            <div><span className="text-muted text-xs">Hệ thống hiểu: </span><span className="font-medium">{nl.data.understood}</span></div>
            {nl.data.notes.map((n, i) => <div key={i} className="text-xs t-ref">{n}</div>)}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-xs text-muted">{nl.data.conditions.children.length} điều kiện · {nl.data.count} mã khớp</span>
              {nl.data.conditions.children.length > 0 && <button className="btn-ghost !py-0.5 text-xs" onClick={() => onOpenBuilder(nl.data!.conditions)}>Chỉnh tiếp trong bộ lọc tùy chỉnh</button>}
            </div>
          </div>
        )}
      </Card>
      {(nl.data || nl.isPending) && <ScreenerResults rows={nl.data?.items} isLoading={nl.isPending} title="Kết quả" subtitle={nl.data ? `${nl.data.items.length} mã hiển thị trên ${nl.data.count} mã khớp` : undefined} filename="bo-loc-ngon-ngu.csv" />}
    </div>
  );
}
