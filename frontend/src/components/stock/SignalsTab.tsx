"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { getData } from "@/lib/api";
import { fmt, fmtDate, fmtPct, SIGNAL_COLORS, SIGNAL_LABELS, STATUS_LABELS } from "@/lib/format";
import { Badge, Card, Empty, ErrorBox, Loading, StatTile } from "@/components/ui";
import { CandleChart } from "@/components/charts/CandleChart";
import { SignalCard, statusColor } from "./SignalCard";
import { useCandles } from "./TechnicalPanel";
import type { SignalOut } from "./types";

const BUY_TYPES = new Set(["chuan_bi_mua", "mua_tham_do", "mua_xac_nhan", "mua_gia_tang"]);
const HEX: Record<string, string> = { chuan_bi_mua: "#388BFF", mua_tham_do: "#7FDDB0", mua_xac_nhan: "#00C878", mua_gia_tang: "#00D4AA", nam_giu: "#388BFF", canh_bao_rui_ro: "#F5C542", chot_loi_mot_phan: "#D946EF", chot_loi: "#D946EF", cat_lo: "#FF4560", dung_ngoai: "#94A3B8", theo_doi: "#94A3B8" };

export function SignalsTab({ ticker }: { ticker: string }) {
  const q = useQuery({ queryKey: ["stock-signals", ticker], queryFn: () => getData<SignalOut[]>(`/api/stocks/${encodeURIComponent(ticker)}/signals`) });
  const candles = useCandles(ticker, "1D", 250);
  const [sel, setSel] = useState<string | null>(null);
  const [view, setView] = useState<"table" | "cards">("table");

  const items = useMemo(() => q.data ?? [], [q.data]);
  const candleRows = useMemo(() => candles.data?.candles ?? [], [candles.data]);
  const markers = useMemo(() => {
    if (!candleRows.length) return [];
    const dates = new Set(candleRows.map((c) => String(c.time)));
    return items
      .filter((s) => dates.has(s.bar_date))
      .map((s) => ({ time: s.bar_date, text: SIGNAL_LABELS[s.signal_type] ?? s.signal_type, color: HEX[s.signal_type] ?? "#94A3B8", position: BUY_TYPES.has(s.signal_type) ? ("belowBar" as const) : ("aboveBar" as const) }))
      .sort((a, b) => String(a.time).localeCompare(String(b.time)));
  }, [items, candleRows]);
  const priceLines = useMemo(() => {
    const s = items.find((x) => x.id === sel);
    if (!s) return [];
    const out: { price: number; color: string; title: string; dashed?: boolean }[] = [];
    if (s.buy_zone[0]) out.push({ price: s.buy_zone[0], color: "#388BFF", title: "Vùng mua" });
    if (s.stop_loss) out.push({ price: s.stop_loss, color: "#FF4560", title: "Dừng lỗ" });
    if (s.target1) out.push({ price: s.target1, color: "#00C878", title: "MT1" });
    if (s.target2) out.push({ price: s.target2, color: "#00C878", title: "MT2", dashed: true });
    return out;
  }, [items, sel]);

  if (q.isLoading) return <Loading rows={8} />;
  if (q.error) return <ErrorBox error={q.error} />;
  if (items.length === 0) return <Empty text="Chưa có tín hiệu nào cho mã này" />;

  const closed = items.filter((s) => s.result_pct !== null);
  const wins = closed.filter((s) => (s.result_pct ?? 0) > 0).length;
  const avg = closed.length ? closed.reduce((a, s) => a + (s.result_pct ?? 0), 0) / closed.length : null;
  const open = items.filter((s) => s.status === "open" || s.status === "target1").length;
  const buys = items.filter((s) => BUY_TYPES.has(s.signal_type)).length;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
        <StatTile label="Tổng tín hiệu" value={items.length} sub={`${buys} tín hiệu mua`} />
        <StatTile label="Đang mở" value={open} />
        <StatTile label="Đã có kết quả" value={closed.length} />
        <StatTile label="Tỷ lệ thắng" value={closed.length ? `${fmt((wins / closed.length) * 100, 0)}%` : "–"} sub={closed.length ? `${wins}/${closed.length}` : "Chưa đủ dữ liệu"} valueClass={closed.length && wins / closed.length >= 0.5 ? "t-up" : undefined} />
        <StatTile label="Lợi nhuận TB / tín hiệu" value={avg === null ? "–" : fmtPct(avg, 2)} valueClass={avg === null ? undefined : avg >= 0 ? "t-up" : "t-down"} />
      </div>

      <Card title="Tín hiệu trên biểu đồ (khung ngày, 250 phiên)" subtitle="Mũi tên lên: tín hiệu mua · mũi tên xuống: cảnh báo/bán · bấm một dòng trong bảng để hiện vùng mua, dừng lỗ, mục tiêu" padded={false}>
        {candles.isLoading && <div className="skeleton h-[320px]" />}
        {candles.error && <div className="p-4"><ErrorBox error={candles.error} /></div>}
        {candleRows.length > 0 && <CandleChart candles={candleRows} markers={markers} priceLines={priceLines} height={320} />}
        {candleRows.length > 0 && markers.length < items.length && <p className="text-[11px] text-muted px-4 py-2">{items.length - markers.length} tín hiệu cũ hơn khoảng hiển thị nên không có điểm đánh dấu.</p>}
      </Card>

      <Card
        title="Lịch sử tín hiệu"
        subtitle="Mới nhất ở trên; trạng thái và kết quả được cập nhật mỗi phiên"
        right={
          <div className="flex gap-0.5 rounded-lg bg-card-2 p-0.5">
            {(["table", "cards"] as const).map((k) => (
              <button key={k} onClick={() => setView(k)} className={clsx("px-2 py-1 rounded-md text-xs", view === k ? "bg-brand/20 text-brand font-semibold" : "text-muted hover:text-text")}>{k === "table" ? "Bảng" : "Chi tiết"}</button>
            ))}
          </div>
        }
        padded={view === "cards"}
      >
        {view === "cards" && (
          <div className="space-y-3">
            {items.map((s) => <div key={s.id} onClick={() => setSel(s.id === sel ? null : s.id)} className={clsx("cursor-pointer rounded-xl", sel === s.id && "ring-1 ring-brand")}><SignalCard s={s} /></div>)}
          </div>
        )}
        {view === "table" && (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead><tr><th>Phiên</th><th>Tín hiệu</th><th>Chiến lược</th><th className="text-right">Giá</th><th className="text-right">Vùng mua</th><th className="text-right">Dừng lỗ</th><th className="text-right">MT1 / MT2</th><th className="text-right">R:R</th><th>Trạng thái</th><th className="text-right">Kết quả</th><th>Lý do</th></tr></thead>
              <tbody>
                {items.map((s) => (
                  <tr key={s.id} onClick={() => setSel(s.id === sel ? null : s.id)} className={clsx("cursor-pointer", sel === s.id && "!bg-brand/10")}>
                    <td className="num">{fmtDate(s.bar_date)}</td>
                    <td><span className="font-medium text-xs" style={{ color: SIGNAL_COLORS[s.signal_type] }}>{SIGNAL_LABELS[s.signal_type] ?? s.signal_name}</span></td>
                    <td className="text-xs text-muted max-w-40 truncate" title={s.strategy_name ?? undefined}>{s.strategy_name ?? s.strategy ?? "–"}</td>
                    <td className="text-right num">{fmt(s.price, 0)}</td>
                    <td className="text-right num text-xs">{s.buy_zone[0] && s.buy_zone[1] ? `${fmt(s.buy_zone[0], 0)}–${fmt(s.buy_zone[1], 0)}` : "–"}</td>
                    <td className="text-right num t-down">{fmt(s.stop_loss, 0)}</td>
                    <td className="text-right num t-up text-xs">{s.target1 ? `${fmt(s.target1, 0)} / ${fmt(s.target2, 0)}` : "–"}</td>
                    <td className="text-right num">{s.rr_ratio !== null ? fmt(s.rr_ratio, 2) : "–"}</td>
                    <td><Badge color={statusColor(s.status)}>{STATUS_LABELS[s.status] ?? s.status}</Badge></td>
                    <td className={clsx("text-right num", s.result_pct === null ? "text-muted" : s.result_pct >= 0 ? "t-up" : "t-down")}>{s.result_pct === null ? (s.status === "open" ? "đang mở" : "–") : fmtPct(s.result_pct, 2)}</td>
                    <td className="text-xs text-muted max-w-72 truncate" title={s.explanation?.reasons?.join("; ")}>{s.explanation?.reasons?.join("; ") ?? "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
