"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { Bot, Send, ShieldCheck, Sparkles, User as UserIcon, Cpu, BookOpen } from "lucide-react";
import { apiGet, apiPost, getData, type Envelope } from "@/lib/api";
import { useAuth } from "@/store/auth";
import { fmtDateTime } from "@/lib/format";
import { Card, Badge, DemoBadge, Loading, ErrorBox, PageHeader, Empty } from "@/components/ui";
import { SafeMarkdown, detectSections } from "@/components/misc/SafeMarkdown";

type LlmStatus = { provider: string; configured: boolean; model: string | null; base_url: string | null; note: string };
type CopilotStatus = LlmStatus & { sample_questions: string[]; glossary: Record<string, string> };
type HistoryMsg = { role: "user" | "assistant"; content: string; meta: { kind?: string; llm_used?: boolean } | null; created_at: string };
type Answer = { kind: string; answer: string; data: Record<string, unknown>; facts: string[]; llm_used: boolean };
type AnswerDetail = { kind: string; facts: string[]; llm_used: boolean; asOf: string | null; isDemo: boolean };

const KIND_LABELS: Record<string, string> = {
  glossary: "Giải thích thuật ngữ", compare: "So sánh cổ phiếu", why: "Giải thích biến động", analyze: "Phân tích cổ phiếu", portfolio: "Danh mục", stress: "Kiểm tra sức chịu đựng",
  news: "Tin tức liên quan", allocation: "Phân bổ vốn", screen: "Lọc cổ phiếu", sector: "Dòng tiền ngành", market: "Thị trường", nl_screen: "Lọc bằng ngôn ngữ tự nhiên", error: "Không hiểu câu hỏi", general: "Chung",
};

const QUICK = ["Thị trường hôm nay thế nào?", "Phân tích FPT", "So sánh HPG và HSG", "Lọc cổ phiếu ngân hàng P/E dưới 10", "Danh mục của tôi có rủi ro gì?", "Nên phân bổ vốn thế nào với 100 triệu?", "RSI là gì?"];

const RULES = [
  "Không bịa số liệu: mọi con số lấy từ dữ liệu đã tính trong hệ thống, kèm thời điểm cập nhật.",
  "Tách rõ [Dữ kiện] – [Nhận định] – [Dự báo] và nêu mức độ bất định.",
  "Không phải khuyến nghị đầu tư cá nhân hóa; trình bày kịch bản để bạn tự quyết định.",
  "Không tạo nguồn tin hay đường dẫn giả; báo rõ khi thiếu dữ liệu.",
];

function Bubble({ m, detail }: { m: HistoryMsg; detail?: AnswerDetail }) {
  const isUser = m.role === "user";
  const sections = !isUser ? detectSections(m.content) : [];
  const kind = detail?.kind ?? m.meta?.kind;
  const llmUsed = detail?.llm_used ?? m.meta?.llm_used;
  return (
    <div className={clsx("flex gap-2", isUser ? "justify-end" : "justify-start")}>
      {!isUser && <div className="h-7 w-7 rounded-full bg-brand/20 text-brand grid place-items-center shrink-0 mt-1"><Bot size={14} /></div>}
      <div className={clsx("max-w-[85%] rounded-2xl px-3.5 py-2.5", isUser ? "bg-brand/15 rounded-br-sm" : "bg-card-2 rounded-bl-sm")}>
        {isUser ? <p className="text-sm whitespace-pre-wrap">{m.content}</p> : <SafeMarkdown text={m.content} />}
        {!isUser && (
          <div className="mt-2 pt-2 border-t border-border/60 flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
            {kind && <span className="pill bg-card text-text">Ý định: {KIND_LABELS[kind] ?? kind}</span>}
            {llmUsed !== undefined && <span className="pill bg-card">{llmUsed ? "LLM diễn giải" : "Trả lời theo quy tắc"}</span>}
            {detail?.isDemo && <span className="pill border" style={{ borderColor: "var(--ref)", color: "var(--ref)" }}>DEMO</span>}
            {detail?.asOf && <span>Dữ liệu đến phiên {detail.asOf}</span>}
            {sections.length > 0 && (
              <span className="inline-flex items-center gap-1">
                {sections.map((s) => <span key={s.label} className="pill" style={{ background: `color-mix(in oklab, ${s.color} 18%, transparent)`, color: s.color }}>{s.label}</span>)}
              </span>
            )}
            <span className="ml-auto">{fmtDateTime(m.created_at)}</span>
          </div>
        )}
        {!isUser && detail && detail.facts.length > 0 && <FactList facts={detail.facts} />}
      </div>
      {isUser && <div className="h-7 w-7 rounded-full bg-card-2 text-muted grid place-items-center shrink-0 mt-1"><UserIcon size={14} /></div>}
    </div>
  );
}

function FactList({ facts }: { facts: string[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-1.5">
      <button className="text-[11px] text-brand hover:underline" onClick={() => setOpen((o) => !o)}>{open ? "Ẩn dữ kiện nguồn" : `Xem ${facts.length} dữ kiện nguồn (tính bằng mã)`}</button>
      {open && (
        <ul className="mt-1 text-xs text-muted list-disc pl-4 space-y-0.5">
          {facts.map((f, i) => <li key={i}>{f}</li>)}
        </ul>
      )}
    </div>
  );
}

export default function CopilotPage() {
  const token = useAuth((s) => s.token);
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [local, setLocal] = useState<HistoryMsg[]>([]);
  const [details, setDetails] = useState<Record<string, AnswerDetail>>({});
  const [pendingQ, setPendingQ] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const status = useQuery({ queryKey: ["copilot-status"], queryFn: () => apiGet<Envelope<CopilotStatus>>("/api/copilot/status"), staleTime: 300_000 });
  const history = useQuery({ queryKey: ["copilot-history", token], queryFn: () => getData<HistoryMsg[]>("/api/copilot/history"), enabled: !!token });

  const ask = useMutation({
    mutationFn: (question: string) => apiPost<Envelope<Answer>>("/api/copilot/ask", { question }),
    onMutate: (question) => setPendingQ(question),
    onSuccess: (env, question) => {
      const now = new Date().toISOString();
      const userMsg: HistoryMsg = { role: "user", content: question, meta: {}, created_at: now };
      const botMsg: HistoryMsg = { role: "assistant", content: env.data.answer, meta: { kind: env.data.kind, llm_used: env.data.llm_used }, created_at: now };
      setDetails((d) => ({ ...d, [env.data.answer]: { kind: env.data.kind, facts: env.data.facts ?? [], llm_used: env.data.llm_used, asOf: env.meta.as_of, isDemo: env.meta.is_demo } }));
      if (token) {
        qc.setQueryData<HistoryMsg[]>(["copilot-history", token], (old) => [...(old ?? []), userMsg, botMsg]);
        qc.invalidateQueries({ queryKey: ["copilot-history", token] });
      } else {
        setLocal((l) => [...l, userMsg, botMsg]);
      }
    },
    onSettled: () => setPendingQ(null),
  });

  const messages = useMemo(() => (token ? history.data ?? [] : local), [token, history.data, local]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages.length, pendingQ]);

  const send = (text?: string) => {
    const question = (text ?? q).trim();
    if (!question || ask.isPending) return;
    setQ("");
    ask.mutate(question);
  };

  const meta = status.data?.meta;
  const st = status.data?.data;
  const chips = useMemo(() => {
    const set = new Set<string>(QUICK);
    for (const s of st?.sample_questions ?? []) set.add(s);
    return Array.from(set);
  }, [st]);

  return (
    <div className="space-y-4">
      <PageHeader title="Trợ lý AI" desc="Hỏi đáp bằng tiếng Việt về thị trường, cổ phiếu, danh mục. Mọi phép tính thực hiện bằng mã; AI chỉ diễn giải dữ liệu đã có." right={<DemoBadge isDemo={meta?.is_demo} asOf={meta?.as_of} />} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Khung chat */}
        <Card className="lg:col-span-2 flex flex-col" padded={false}>
          <div className="px-4 pt-3 pb-2 border-b border-border flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold inline-flex items-center gap-1.5"><Sparkles size={14} className="text-brand" /> Hội thoại</h3>
              <p className="text-xs text-muted mt-0.5">{token ? "Lịch sử 60 tin nhắn gần nhất được lưu theo tài khoản." : "Chưa đăng nhập: có thể hỏi nhưng lịch sử không được lưu."}</p>
            </div>
            {st && <Badge color={st.configured ? "var(--up)" : "var(--ref)"}>{st.configured ? `LLM: ${st.provider}` : "Chế độ quy tắc"}</Badge>}
          </div>

          <div ref={scrollRef} className="h-[55vh] min-h-[360px] overflow-y-auto px-4 py-3 space-y-3">
            {!token && (
              <div className="rounded-lg border border-border bg-card-2 text-xs px-3 py-2 text-muted">
                <Link href="/login" className="text-brand underline">Đăng nhập</Link> để lưu lịch sử hội thoại và hỏi về danh mục cá nhân của bạn.
              </div>
            )}
            {token && history.isLoading && <Loading rows={5} />}
            {token && history.error && <ErrorBox error={history.error} />}
            {messages.length === 0 && !history.isLoading && !pendingQ && <Empty text="Chưa có hội thoại. Chọn câu hỏi gợi ý bên dưới hoặc nhập câu hỏi của bạn." />}
            {messages.map((m, i) => <Bubble key={`${m.created_at}-${i}`} m={m} detail={m.role === "assistant" ? details[m.content] : undefined} />)}
            {pendingQ && (
              <>
                <Bubble m={{ role: "user", content: pendingQ, meta: {}, created_at: new Date().toISOString() }} />
                <div className="flex gap-2">
                  <div className="h-7 w-7 rounded-full bg-brand/20 text-brand grid place-items-center shrink-0 mt-1"><Bot size={14} /></div>
                  <div className="rounded-2xl rounded-bl-sm bg-card-2 px-3.5 py-2.5 text-sm text-muted inline-flex items-center gap-1">
                    <span className="h-1.5 w-1.5 rounded-full bg-muted animate-bounce" />
                    <span className="h-1.5 w-1.5 rounded-full bg-muted animate-bounce [animation-delay:120ms]" />
                    <span className="h-1.5 w-1.5 rounded-full bg-muted animate-bounce [animation-delay:240ms]" />
                    <span className="ml-1">Đang truy vấn dữ liệu…</span>
                  </div>
                </div>
              </>
            )}
            {ask.error && <ErrorBox error={ask.error} />}
          </div>

          {/* Chip câu hỏi nhanh */}
          <div className="px-4 pb-2 flex gap-1.5 overflow-x-auto">
            {chips.map((c) => (
              <button key={c} onClick={() => send(c)} disabled={ask.isPending} className="pill border border-border text-muted hover:text-text hover:border-brand/50 whitespace-nowrap shrink-0 disabled:opacity-50">{c}</button>
            ))}
          </div>

          {/* Ô nhập */}
          <form className="px-4 pb-4 pt-1 flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); send(); }}>
            <textarea
              ref={inputRef}
              className="input resize-none min-h-[42px] max-h-32"
              rows={1}
              placeholder="Nhập câu hỏi… (Enter để gửi, Shift+Enter xuống dòng)"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
            />
            <button type="submit" className="btn-primary h-[42px]" disabled={!q.trim() || ask.isPending}><Send size={14} /> Gửi</button>
          </form>
        </Card>

        {/* Cột phải */}
        <div className="space-y-4">
          <Card title={<span className="inline-flex items-center gap-1.5"><Cpu size={14} className="text-blue" /> Trạng thái mô hình</span>} subtitle="Nhà cung cấp LLM và chế độ trả lời">
            {status.isLoading && <Loading rows={3} />}
            {status.error && <ErrorBox error={status.error} />}
            {st && (
              <div className="text-sm space-y-1.5">
                <div className="flex justify-between gap-2"><span className="text-muted">Nhà cung cấp</span><span className="font-medium">{st.provider === "none" ? "Chưa cấu hình" : st.provider}</span></div>
                <div className="flex justify-between gap-2"><span className="text-muted">Mô hình</span><span className="font-medium">{st.model ?? "–"}</span></div>
                <div className="flex justify-between gap-2"><span className="text-muted">Trạng thái</span><Badge color={st.configured ? "var(--up)" : "var(--ref)"}>{st.configured ? "Đã cấu hình" : "Dự phòng theo quy tắc"}</Badge></div>
                <p className="text-xs text-muted pt-1">{st.note}</p>
                {!st.configured && <p className="text-xs text-muted">Để bật diễn giải bằng LLM: đặt <code>LLM_PROVIDER</code>, <code>LLM_API_KEY</code> (và <code>LLM_MODEL</code>) trong <code>backend/.env</code>.</p>}
              </div>
            )}
          </Card>

          <Card title={<span className="inline-flex items-center gap-1.5"><ShieldCheck size={14} className="text-up" /> Quy định bắt buộc của trợ lý</span>} subtitle="Áp dụng cho cả câu trả lời theo quy tắc lẫn LLM">
            <ul className="text-xs text-muted space-y-1.5 list-disc pl-4">
              {RULES.map((r) => <li key={r}>{r}</li>)}
            </ul>
          </Card>

          {st && Object.keys(st.glossary).length > 0 && (
            <Card title={<span className="inline-flex items-center gap-1.5"><BookOpen size={14} className="text-brand" /> Thuật ngữ nhanh</span>} subtitle="Bấm để hỏi trợ lý giải thích">
              <div className="flex flex-wrap gap-1.5">
                {Object.keys(st.glossary).map((k) => (
                  <button key={k} onClick={() => send(`${k.toUpperCase()} là gì?`)} disabled={ask.isPending} className="pill bg-card-2 text-muted hover:text-text uppercase disabled:opacity-50" title={st.glossary[k]}>{k}</button>
                ))}
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
