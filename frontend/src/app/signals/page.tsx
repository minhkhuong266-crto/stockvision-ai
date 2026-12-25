"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { AlertTriangle, ArrowRight, X } from "lucide-react";
import { apiGet, getData, type Envelope } from "@/lib/api";
import { changeClass, fmt, fmtDate, fmtDateTime, fmtPct, scoreColor, SIGNAL_COLORS, SIGNAL_LABELS, STATUS_LABELS } from "@/lib/format";
import { Badge, Card, DataTable, DemoBadge, Empty, ErrorBox, Explain, Loading, Modal, PageHeader, ScorePill, StatTile, Tabs, TickerLink, type Column } from "@/components/ui";
import { useUI } from "@/store/ui";
import { stockHref } from "@/lib/routes";

/* ------------------------------------------------------------------ kiểu dữ liệu (backend/app/routers/signals.py, stocks.py:_sig_out) */
type Explanation = { strategy_name?: string; reasons?: string[]; warnings?: string[]; other_strategies?: string[]; invalidate?: string; market_ok?: boolean; sector_score?: number };
type HistoryEvent = { date: string; event: string; version?: string; price?: number; pnl_pct?: number; note?: string };
type Signal = {
  id: string; ticker: string; signal_type: string; signal_name: string; strategy: string; strategy_name: string | null; bar_date: string; created_at: string; price: number;
  buy_zone: [number | null, number | null]; target1: number | null; target2: number | null; stop_loss: number | null; rr_ratio: number | null; expected_return_pct: number | null; risk_pct: number | null;
  score: number | null; horizon: string | null; explanation: Explanation | null; algo_version: string; status: string; closed_at: string | null; close_price: number | null; result_pct: number | null; outcome: string | null; history: HistoryEvent[] | null;
  name?: string; sector?: string; close?: number; change_pct?: number; ai_score?: number; grade?: string; sector_score?: number; pnl_pct?: number;
};
type SignalType = { key: string; name: string; meaning: string };
type Strategy = { key: string; name: string };
type SignalList = { items: Signal[]; types: SignalType[]; strategies: Strategy[]; summary: Record<string, number>; market_ok: boolean };

type TabKey = "all" | "open" | "glossary";
const TABS: { key: TabKey; label: string }[] = [{ key: "all", label: "Tất cả tín hiệu" }, { key: "open", label: "Đang mở" }, { key: "glossary", label: "Giải thích" }];
const DAYS = [3, 7, 10, 30, 90, 180];
const STATUS_COLORS: Record<string, string> = { open: "var(--blue)", target1: "#7FDDB0", target2: "var(--up)", stopped: "var(--down)", expired: "var(--muted)", closed: "var(--muted)" };
const EVENT_LABELS: Record<string, string> = {
  created: "Phát tín hiệu", cat_lo: "Cắt lỗ", chot_loi: "Chốt lời (mục tiêu 2)", chot_loi_mot_phan: "Chốt lời một phần (mục tiêu 1)", het_hieu_luc: "Hết hiệu lực", mua_gia_tang: "Mua gia tăng", nam_giu: "Nắm giữ", canh_bao_rui_ro: "Cảnh báo rủi ro",
};
const OUTCOME: Record<string, { label: string; color: string }> = { correct: { label: "Đúng", color: "var(--up)" }, wrong: { label: "Sai", color: "var(--down)" }, neutral: { label: "Hòa", color: "var(--ref)" } };

/** Giải thích ngắn cho người mới theo từng loại tín hiệu (bổ sung cho `meaning` từ backend). */
const BEGINNER_TIPS: Record<string, string> = {
  theo_doi: "Chưa mua. Thêm vào danh sách theo dõi và chờ tín hiệu rõ hơn.",
  chuan_bi_mua: "Giá đang áp sát đỉnh nền. Chuẩn bị vốn, chờ phiên bứt phá có khối lượng.",
  mua_tham_do: "Có thể mua tỷ trọng nhỏ (1/3 kế hoạch). Luôn đặt dừng lỗ theo mức gợi ý.",
  mua_xac_nhan: "Xu hướng đã xác nhận bằng giá và khối lượng; có thể mua phần chính của kế hoạch.",
  mua_gia_tang: "Vị thế đang lãi và giá vượt đỉnh mới: có thể mua thêm một phần nhỏ.",
  nam_giu: "Giữ nguyên vị thế, không bán khi giá vẫn trên MA20.",
  canh_bao_rui_ro: "Xuất hiện dấu hiệu xấu. Xem lại dừng lỗ, cân nhắc giảm tỷ trọng.",
  chot_loi_mot_phan: "Đạt mục tiêu 1: bán một phần, dời dừng lỗ về giá vào để bảo toàn.",
  chot_loi: "Đạt mục tiêu 2: đóng vị thế theo kế hoạch.",
  cat_lo: "Giá chạm dừng lỗ: thoát ngay, không bình quân giá xuống.",
  dung_ngoai: "Thị trường chung xấu, không mở vị thế mới.",
};

export default function SignalsPage() {
  const mode = useUI((s) => s.mode);
  const [tab, setTab] = useState<TabKey>("all");
  const [days, setDays] = useState(30);
  const [type, setType] = useState("");
  const [strategy, setStrategy] = useState("");
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  const qs = useMemo(() => {
    const p = new URLSearchParams({ days: String(days), limit: "500" });
    if (type) p.set("signal_type", type);
    if (strategy) p.set("strategy", strategy);
    if (status) p.set("status", status);
    return p.toString();
  }, [days, type, strategy, status]);

  const list = useQuery({ queryKey: ["signals", qs], queryFn: () => apiGet<Envelope<SignalList>>(`/api/signals?${qs}`) });
  const open = useQuery({ queryKey: ["signals", "open"], queryFn: () => getData<Signal[]>("/api/signals/open"), enabled: tab === "open" });
  const detail = useQuery({ queryKey: ["signal", openId], queryFn: () => getData<Signal>(`/api/signals/${encodeURIComponent(openId!)}`), enabled: !!openId });
  const meta = list.data?.meta;
  const data = list.data?.data;

  const rows = useMemo(() => {
    const items = data?.items ?? [];
    if (!q.trim()) return items;
    const qq = q.trim().toUpperCase();
    return items.filter((s) => s.ticker.includes(qq) || (s.name ?? "").toUpperCase().includes(qq));
  }, [data, q]);
  const openRows = useMemo(() => {
    const items = open.data ?? [];
    if (!q.trim()) return items;
    const qq = q.trim().toUpperCase();
    return items.filter((s) => s.ticker.includes(qq) || (s.name ?? "").toUpperCase().includes(qq));
  }, [open.data, q]);

  const typePill = (s: Signal) => <span className="pill font-medium" style={{ background: `color-mix(in oklab, ${SIGNAL_COLORS[s.signal_type] ?? "var(--muted)"} 18%, transparent)`, color: SIGNAL_COLORS[s.signal_type] ?? "var(--muted)" }}>{SIGNAL_LABELS[s.signal_type] ?? s.signal_name}</span>;
  const statusPill = (s: Signal) => <Badge color={STATUS_COLORS[s.status] ?? "var(--muted)"}>{STATUS_LABELS[s.status] ?? s.status}</Badge>;

  const cols: Column<Signal>[] = [
    { key: "bar_date", label: "Ngày", render: (s) => <span className="num text-xs">{fmtDate(s.bar_date)}</span> },
    { key: "ticker", label: "Mã", render: (s) => <div><TickerLink ticker={s.ticker} /><div className="text-[10px] text-muted truncate max-w-32">{s.name ?? ""}{s.sector ? ` · ${s.sector}` : ""}</div></div> },
    { key: "signal_type", label: "Loại", render: typePill },
    { key: "strategy", label: "Chiến lược", render: (s) => <span className="text-xs">{s.strategy_name ?? s.strategy}</span> },
    { key: "price", label: "Giá tín hiệu", align: "right", render: (s) => fmt(s.price) },
    { key: "buy_zone", label: "Vùng mua", align: "right", render: (s) => s.buy_zone[0] !== null ? <span className="text-xs">{fmt(s.buy_zone[0])} – {fmt(s.buy_zone[1])}</span> : <span className="text-muted">–</span>, sortValue: (s) => s.buy_zone[0] },
    { key: "stop_loss", label: "Dừng lỗ", align: "right", render: (s) => <span className="t-down">{fmt(s.stop_loss)}</span> },
    { key: "target1", label: "Mục tiêu 1", align: "right", render: (s) => <span className="t-up">{fmt(s.target1)}</span> },
    { key: "target2", label: "Mục tiêu 2", align: "right", render: (s) => <span className="t-up">{fmt(s.target2)}</span> },
    { key: "rr_ratio", label: <Explain term="Tỷ lệ lợi nhuận/rủi ro">R:R</Explain>, align: "right", render: (s) => s.rr_ratio === null ? <span className="text-muted">–</span> : <span className={s.rr_ratio >= 2 ? "t-up font-semibold" : s.rr_ratio < 1 ? "t-down" : ""}>{fmt(s.rr_ratio, 2)}</span> },
    { key: "status", label: "Trạng thái", render: statusPill },
    { key: "result_pct", label: "Kết quả", align: "right", render: (s) => s.result_pct === null ? <span className="text-muted">–</span> : <span className={changeClass(s.result_pct)}>{fmtPct(s.result_pct)}</span> },
    { key: "score", label: "Độ mạnh", align: "right", render: (s) => <ScorePill score={s.score} /> },
  ];

  const openCols: Column<Signal>[] = [
    { key: "bar_date", label: "Ngày", render: (s) => <span className="num text-xs">{fmtDate(s.bar_date)}</span> },
    { key: "ticker", label: "Mã", render: (s) => <div><TickerLink ticker={s.ticker} /><div className="text-[10px] text-muted truncate max-w-32">{s.name ?? ""}</div></div> },
    { key: "signal_type", label: "Loại", render: typePill },
    { key: "strategy", label: "Chiến lược", render: (s) => <span className="text-xs">{s.strategy_name ?? s.strategy}</span> },
    { key: "price", label: "Giá vào", align: "right", render: (s) => fmt(s.price) },
    { key: "close", label: "Giá hiện tại", align: "right", render: (s) => fmt(s.close) },
    { key: "pnl_pct", label: "Lãi/lỗ tạm tính", align: "right", render: (s) => <span className={clsx("font-semibold", changeClass(s.pnl_pct))}>{fmtPct(s.pnl_pct)}</span> },
    { key: "stop_loss", label: "Dừng lỗ", align: "right", render: (s) => <span className="t-down">{fmt(s.stop_loss)}</span> },
    { key: "target1", label: "Mục tiêu 1", align: "right", render: (s) => <span className="t-up">{fmt(s.target1)}</span> },
    { key: "target2", label: "Mục tiêu 2", align: "right", render: (s) => <span className="t-up">{fmt(s.target2)}</span> },
    { key: "horizon", label: "Kỳ vọng", render: (s) => <span className="text-xs">{s.horizon ?? "–"}</span> },
    { key: "status", label: "Trạng thái", render: statusPill },
  ];

  const d = detail.data;

  return (
    <div className="space-y-4">
      <PageHeader title="Tín hiệu" desc="Tín hiệu mua/bán theo 11 loại và 14 chiến lược, có vùng mua, dừng lỗ, mục tiêu, lý do và điều kiện vô hiệu. Mọi tín hiệu đều có mã định danh và được theo dõi kết quả." right={<DemoBadge isDemo={meta?.is_demo} asOf={meta?.as_of} />} />

      {data && !data.market_ok && (
        <div className="rounded-lg border border-down/40 bg-down/10 text-sm px-3 py-2 flex gap-2 items-start">
          <AlertTriangle size={16} className="text-down mt-0.5 shrink-0" />
          <span><b className="text-down">Thị trường chung đang xấu</b> (điểm sức khỏe dưới 41): tín hiệu mua bị hạ cấp xuống Theo dõi, chỉ giải ngân tỷ trọng nhỏ.</span>
        </div>
      )}

      {/* Tóm tắt theo loại */}
      {data && (
        <div className="flex flex-wrap gap-1.5">
          {Object.entries(data.summary).map(([k, n]) => (
            <button key={k} onClick={() => setType(type === k ? "" : k)} className={clsx("pill border transition-colors", type === k ? "border-brand" : "border-transparent hover:border-border")} style={{ background: `color-mix(in oklab, ${SIGNAL_COLORS[k] ?? "var(--muted)"} ${n > 0 ? 18 : 8}%, transparent)`, color: n > 0 ? SIGNAL_COLORS[k] : "var(--muted)" }}>
              {SIGNAL_LABELS[k] ?? k} <b className="num">{n}</b>
            </button>
          ))}
        </div>
      )}

      <Tabs tabs={TABS} value={tab} onChange={setTab} />

      {tab !== "glossary" && (
        <Card
          title={tab === "all" ? `Tín hiệu ${days} ngày gần nhất` : "Tín hiệu mua đang mở"}
          subtitle={tab === "all" ? `${rows.length} tín hiệu · bấm dòng để xem chi tiết "vì sao", điều kiện vô hiệu và lịch sử` : `${openRows.length} vị thế đang theo dõi (trạng thái Đang mở / Đạt mục tiêu 1) · lãi/lỗ tạm tính theo giá đóng cửa gần nhất`}
          right={
            <div className="flex flex-wrap gap-1 items-center">
              <input className="input !w-32 !py-1 text-xs" placeholder="Tìm mã..." value={q} onChange={(e) => setQ(e.target.value)} />
              {tab === "all" && (
                <>
                  <select className="input !w-auto !py-1 text-xs" value={days} onChange={(e) => setDays(Number(e.target.value))}>
                    {DAYS.map((n) => <option key={n} value={n}>{n} ngày</option>)}
                  </select>
                  <select className="input !w-auto !py-1 text-xs" value={type} onChange={(e) => setType(e.target.value)}>
                    <option value="">Mọi loại</option>
                    {(data?.types ?? Object.entries(SIGNAL_LABELS).map(([key, name]) => ({ key, name, meaning: "" }))).map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}
                  </select>
                  <select className="input !w-auto !py-1 text-xs" value={strategy} onChange={(e) => setStrategy(e.target.value)}>
                    <option value="">Mọi chiến lược</option>
                    {data?.strategies.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}
                  </select>
                  <select className="input !w-auto !py-1 text-xs" value={status} onChange={(e) => setStatus(e.target.value)}>
                    <option value="">Mọi trạng thái</option>
                    {Object.entries(STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                  {(type || strategy || status || q) && <button className="btn-ghost !py-1 text-xs" onClick={() => { setType(""); setStrategy(""); setStatus(""); setQ(""); }}><X size={12} /> Xóa lọc</button>}
                </>
              )}
            </div>
          }
        >
          {tab === "all" && (
            <>
              {list.isLoading && <Loading rows={8} />}
              {list.error && <ErrorBox error={list.error} />}
              {data && rows.length === 0 && <Empty text="Không có tín hiệu phù hợp bộ lọc" />}
              {rows.length > 0 && <DataTable rows={rows} columns={cols} rowKey={(s) => s.id} defaultSort="bar_date" compact pageSize={30} onRowClick={(s) => setOpenId(s.id)} />}
            </>
          )}
          {tab === "open" && (
            <>
              {open.isLoading && <Loading rows={8} />}
              {open.error && <ErrorBox error={open.error} />}
              {open.data && openRows.length === 0 && <Empty text="Không có tín hiệu mua nào đang mở" />}
              {openRows.length > 0 && (
                <>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-3">
                    <StatTile label="Đang mở" value={fmt(openRows.length)} sub="tín hiệu" />
                    <StatTile label="Đang lãi" value={fmt(openRows.filter((s) => (s.pnl_pct ?? 0) > 0).length)} valueClass="t-up" />
                    <StatTile label="Đang lỗ" value={fmt(openRows.filter((s) => (s.pnl_pct ?? 0) < 0).length)} valueClass="t-down" />
                    <StatTile label="Lãi/lỗ tạm tính TB" value={fmtPct(openRows.reduce((a, s) => a + (s.pnl_pct ?? 0), 0) / openRows.length)} valueClass={changeClass(openRows.reduce((a, s) => a + (s.pnl_pct ?? 0), 0))} sub="chưa gồm phí, thuế" />
                  </div>
                  <DataTable rows={openRows} columns={openCols} rowKey={(s) => s.id} defaultSort="bar_date" compact pageSize={30} onRowClick={(s) => setOpenId(s.id)} />
                </>
              )}
            </>
          )}
        </Card>
      )}

      {tab === "glossary" && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          <Card className="xl:col-span-2" title="11 loại tín hiệu" subtitle="Ý nghĩa từng loại và gợi ý hành động cho người mới">
            {list.isLoading && <Loading rows={8} />}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {(data?.types ?? []).map((t) => (
                <div key={t.key} className="rounded-lg border border-border p-3" style={{ borderLeftColor: SIGNAL_COLORS[t.key] ?? "var(--muted)", borderLeftWidth: 3 }}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold" style={{ color: SIGNAL_COLORS[t.key] }}>{t.name}</span>
                    <span className="text-xs text-muted num">{data?.summary[t.key] ?? 0} tín hiệu / {days} ngày</span>
                  </div>
                  <div className="text-sm mt-1">{t.meaning}</div>
                  {BEGINNER_TIPS[t.key] && <div className={clsx("text-xs mt-1", mode === "beginner" ? "text-text" : "text-muted")}>Gợi ý: {BEGINNER_TIPS[t.key]}</div>}
                </div>
              ))}
            </div>
          </Card>
          <Card title="14 chiến lược" subtitle="Mỗi tín hiệu mua gắn với chiến lược có điều kiện vào/ra rõ ràng">
            <ul className="space-y-1.5 text-sm">
              {(data?.strategies ?? []).map((s) => (
                <li key={s.key} className="flex items-center justify-between gap-2 rounded-lg bg-card-2 px-3 py-1.5">
                  <span>{s.name}</span>
                  <button className="text-xs text-brand hover:underline" onClick={() => { setStrategy(s.key); setTab("all"); }}>Lọc</button>
                </li>
              ))}
            </ul>
            <div className="text-xs text-muted mt-3 leading-relaxed">
              Cách đọc: <b>Vùng mua</b> là khoảng giá nên vào lệnh; <b>Dừng lỗ</b> là mức thoát nếu sai; <b>Mục tiêu 1/2</b> là mức chốt lời; <b>R:R</b> là lợi nhuận kỳ vọng chia rủi ro (≥ 2 là tốt). Hiệu suất thực tế của từng chiến lược xem tại <Link href="/ai-performance" className="text-brand underline">Hiệu suất AI</Link>.
            </div>
          </Card>
        </div>
      )}

      {/* ------------------------------------------------------------ Modal chi tiết */}
      <Modal open={!!openId} onClose={() => setOpenId(null)} wide title={d ? <span className="inline-flex items-center gap-2 flex-wrap"><TickerLink ticker={d.ticker} /> {typePill(d)} <span className="text-xs text-muted font-normal">{d.strategy_name ?? d.strategy}</span></span> : "Chi tiết tín hiệu"}>
        {detail.isLoading && <Loading rows={8} />}
        {detail.error && <ErrorBox error={detail.error} />}
        {d && (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
              <span>Mã tín hiệu: <code className="text-text">{d.id}</code></span><span>·</span><span>Phiên {fmtDate(d.bar_date)}</span><span>·</span><span>Tạo lúc {fmtDateTime(d.created_at)}</span><span>·</span><span>Thuật toán <code className="text-text">{d.algo_version}</code></span><span>·</span>{statusPill(d)}
              {d.outcome && OUTCOME[d.outcome] && <Badge color={OUTCOME[d.outcome].color}>Kết quả: {OUTCOME[d.outcome].label}</Badge>}
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              <StatTile label="Giá tín hiệu" value={fmt(d.price)} sub="đồng" />
              <StatTile label="Vùng mua" value={d.buy_zone[0] !== null ? `${fmt(d.buy_zone[0])} – ${fmt(d.buy_zone[1])}` : "–"} />
              <StatTile label="Dừng lỗ" value={fmt(d.stop_loss)} valueClass="t-down" sub={d.risk_pct !== null ? `rủi ro ${fmt(d.risk_pct, 2)}%` : undefined} />
              <StatTile label="Mục tiêu 1 / 2" value={`${fmt(d.target1)} / ${fmt(d.target2)}`} valueClass="t-up" sub={d.expected_return_pct !== null ? `kỳ vọng ${fmtPct(d.expected_return_pct)}` : undefined} />
              <StatTile label={<Explain term="Tỷ lệ lợi nhuận/rủi ro">R:R</Explain>} value={d.rr_ratio === null ? "–" : fmt(d.rr_ratio, 2)} valueClass={d.rr_ratio !== null && d.rr_ratio >= 2 ? "t-up" : undefined} />
              <StatTile label="Kỳ vọng thời gian" value={d.horizon ?? "–"} />
              <StatTile label="Độ mạnh (Điểm AI lúc phát)" value={fmt(d.score, 1)} color={scoreColor(d.score)} />
              <StatTile label="Kết quả" value={d.result_pct === null ? "Đang theo dõi" : fmtPct(d.result_pct)} valueClass={changeClass(d.result_pct)} sub={d.closed_at ? `đóng ${fmtDate(d.closed_at)} @ ${fmt(d.close_price)}` : undefined} />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="rounded-lg border border-border p-3">
                <div className="font-semibold mb-1">Vì sao có tín hiệu này?</div>
                {d.explanation?.reasons?.length ? <ul className="list-disc pl-5 space-y-0.5">{d.explanation.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul> : <Empty text="Backend không cung cấp lý do" />}
                {d.explanation?.other_strategies && d.explanation.other_strategies.length > 0 && <div className="text-xs text-muted mt-2">Chiến lược khác cũng thỏa: {d.explanation.other_strategies.join(", ")}</div>}
              </div>
              <div className="space-y-3">
                <div className="rounded-lg border border-down/40 bg-down/5 p-3">
                  <div className="font-semibold mb-1 t-down">Điều kiện vô hiệu</div>
                  <div>{d.explanation?.invalidate ?? "–"}</div>
                </div>
                <div className="rounded-lg border border-border p-3">
                  <div className="font-semibold mb-1">Bối cảnh</div>
                  <div className="text-xs space-y-1">
                    <div>Thị trường chung lúc phát: {d.explanation?.market_ok === undefined ? "–" : d.explanation.market_ok ? <span className="t-up">thuận lợi</span> : <span className="t-down">bất lợi</span>}</div>
                    <div>Điểm ngành lúc phát: {d.explanation?.sector_score !== undefined ? <span className="num" style={{ color: scoreColor(d.explanation.sector_score) }}>{fmt(d.explanation.sector_score, 0)}</span> : "–"}</div>
                    {d.explanation?.warnings && d.explanation.warnings.length > 0 && (
                      <ul className="t-ref list-disc pl-4">{d.explanation.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div>
              <div className="font-semibold mb-1">Lịch sử sự kiện</div>
              {!d.history?.length && <Empty text="Chưa có sự kiện" />}
              <ol className="relative border-l border-border ml-2 space-y-2">
                {d.history?.map((h, i) => (
                  <li key={i} className="ml-4">
                    <span className="absolute -left-1.5 mt-1.5 w-3 h-3 rounded-full border-2 border-card" style={{ background: SIGNAL_COLORS[h.event] ?? (h.event === "created" ? "var(--blue)" : h.event === "cat_lo" || h.event === "het_hieu_luc" ? "var(--down)" : "var(--up)") }} />
                    <div className="text-xs text-muted num">{fmtDate(h.date)}</div>
                    <div className="text-sm">
                      <b>{EVENT_LABELS[h.event] ?? h.event}</b>
                      {h.price !== undefined && <span className="num"> @ {fmt(h.price)}</span>}
                      {h.pnl_pct !== undefined && <span className={clsx("num ml-1", changeClass(h.pnl_pct))}>({fmtPct(h.pnl_pct)})</span>}
                      {h.version && <span className="text-xs text-muted ml-1">· {h.version}</span>}
                      {h.note && <div className="text-xs text-muted">{h.note}</div>}
                    </div>
                  </li>
                ))}
              </ol>
            </div>

            <div className="flex justify-end gap-2">
              <Link href={stockHref(d.ticker)} className="btn-primary text-xs">Xem phân tích {d.ticker} <ArrowRight size={12} /></Link>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
