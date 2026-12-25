"use client";

import { useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { ArrowRight, Info } from "lucide-react";
import { apiGet, getData, type Envelope } from "@/lib/api";
import { changeClass, fmt, fmtMoney, fmtPct, scoreColor, SIGNAL_COLORS, SIGNAL_LABELS } from "@/lib/format";
import { Badge, Card, DataTable, DemoBadge, Empty, ErrorBox, Explain, Loading, PageHeader, ScoreBar, ScorePill, StatTile, TickerLink, type Column } from "@/components/ui";
import { EChart, axisStyle, type EChartsOption } from "@/components/charts/EChart";
import { useUI } from "@/store/ui";

/* ------------------------------------------------------------------ kiểu dữ liệu (backend/app/routers/sectors.py, stocks.py) */
type Sector = {
  sector: string; n: number; ret5: number; ret20: number; ret60: number; rs20: number; rs60: number; above_ma20: number; above_ma50: number;
  val_change: number; value_share: number; share_change: number; foreign_net_10d: number; trend_up: boolean; ma20_slope: number; breakout_count: number;
  consolidating: number; avg_rsi: number; score: number; flow: string; trend: string; phase: string; rank: number;
};
type Stock = {
  ticker: string; name: string; sector: string; exchange: string; close: number; change_pct: number; volume: number; value: number; market_cap: number;
  ai_score: number; grade: string; radar_score: number; smart_money_score: number; smart_money_state: string; signal_type: string | null; signal_age: number | null;
  rs20: number; vol_ratio: number; foreign_net_5d: number; sector_score: number; above_ma20: boolean; above_ma50: boolean; rsi: number;
};

const FLOW_COLORS: Record<string, string> = { "Tăng mạnh": "#00835A", Tăng: "var(--up)", "Trung bình": "var(--ref)", "Phục hồi": "var(--blue)", Giảm: "var(--down)" };
const TREND_COLORS: Record<string, string> = { Tăng: "var(--up)", "Tích cực": "#7FDDB0", "Đi ngang": "var(--ref)", Giảm: "var(--down)" };
const PHASE_COLORS: Record<string, string> = { "Tăng tốc": "#00835A", "Dẫn dắt": "var(--up)", "Vượt nền": "var(--brand)", "Khởi động": "var(--blue)", "Tích lũy": "var(--ref)", "Đi ngang": "var(--muted)", "Suy yếu": "var(--down)" };
const SMART_STATE_COLORS: Record<string, string> = {
  "Dòng tiền tăng tốc": "var(--up)", "Có dấu hiệu tích lũy": "var(--brand)", "Có dấu hiệu hấp thụ lực bán": "var(--blue)", "Trung tính": "var(--muted)", "Có dấu hiệu phân phối": "var(--ref)", "Dòng tiền suy yếu": "var(--down)",
};

export default function FlowPage() {
  const theme = useUI((s) => s.theme);
  const router = useRouter();
  const sectors = useQuery({ queryKey: ["sectors"], queryFn: () => apiGet<Envelope<Sector[]>>("/api/sectors") });
  const smart = useQuery({ queryKey: ["stocks", "smart_money"], queryFn: () => getData<Stock[]>("/api/stocks?sort=smart_money_score&desc=true&limit=20") });
  const meta = sectors.data?.meta;
  const rows = useMemo(() => sectors.data?.data ?? [], [sectors.data]);
  const axis = useMemo(() => axisStyle(theme), [theme]);

  const inflow = rows.filter((s) => s.flow === "Tăng mạnh" || s.flow === "Tăng");
  const outflow = rows.filter((s) => s.flow === "Giảm");
  const foreignTotal = rows.reduce((a, s) => a + (s.foreign_net_10d ?? 0), 0);
  const topShare = [...rows].sort((a, b) => b.value_share - a.value_share)[0];

  const foreignOption = useMemo<EChartsOption>(() => {
    const sorted = [...rows].sort((a, b) => a.foreign_net_10d - b.foreign_net_10d);
    return {
      grid: { left: 140, right: 60, top: 8, bottom: 24 },
      xAxis: { type: "value", ...axis, axisLabel: { ...axis.axisLabel, formatter: (v: number) => fmtMoney(v) } },
      yAxis: { type: "category", data: sorted.map((s) => s.sector), ...axis, axisLabel: { ...axis.axisLabel, fontSize: 10 } },
      series: [{ type: "bar", data: sorted.map((s) => ({ value: s.foreign_net_10d, itemStyle: { color: s.foreign_net_10d >= 0 ? "#00C878" : "#FF4560", borderRadius: 3 } })), barWidth: 12 }],
      tooltip: { trigger: "axis", valueFormatter: (v) => `${fmtMoney(v as number)} đ` },
    };
  }, [rows, axis]);

  const shareOption = useMemo<EChartsOption>(() => {
    const sorted = [...rows].sort((a, b) => b.value_share - a.value_share).slice(0, 12);
    return {
      grid: { left: 40, right: 16, top: 24, bottom: 60 },
      legend: { top: 0, textStyle: { color: "#94A3B8", fontSize: 11 } },
      xAxis: { type: "category", data: sorted.map((s) => s.sector), ...axis, axisLabel: { ...axis.axisLabel, fontSize: 10, rotate: 30 } },
      yAxis: [{ type: "value", ...axis, axisLabel: { ...axis.axisLabel, formatter: "{value}%" } }, { type: "value", ...axis, splitLine: { show: false }, axisLabel: { ...axis.axisLabel, formatter: "{value}%" } }],
      series: [
        { type: "bar", name: "Tỷ trọng GTGD 20 phiên", data: sorted.map((s) => s.value_share), itemStyle: { color: "#388BFF", borderRadius: [3, 3, 0, 0] } },
        { type: "line", name: "Thay đổi GTGD vs 20 phiên trước", yAxisIndex: 1, data: sorted.map((s) => s.val_change), symbolSize: 6, lineStyle: { color: "#F5C542" }, itemStyle: { color: "#F5C542" } },
      ],
      tooltip: { trigger: "axis", valueFormatter: (v) => `${fmt(v as number, 1)}%` },
    };
  }, [rows, axis]);

  const sectorCols: Column<Sector>[] = [
    { key: "rank", label: "#", align: "right", render: (r) => <span className="text-muted num">{r.rank}</span> },
    { key: "sector", label: "Ngành", render: (r) => <Link href={`/sectors?sector=${encodeURIComponent(r.sector)}`} className="font-semibold text-brand hover:underline" onClick={(e) => e.stopPropagation()}>{r.sector}<span className="text-muted font-normal text-xs ml-1">({r.n})</span></Link> },
    { key: "score", label: <Explain term="RRG">Điểm</Explain>, align: "right", render: (r) => <ScorePill score={r.score} /> },
    { key: "flow", label: "Dòng tiền", render: (r) => <Badge color={FLOW_COLORS[r.flow] ?? "var(--muted)"}>{r.flow}</Badge> },
    { key: "trend", label: "Xu hướng", render: (r) => <span style={{ color: TREND_COLORS[r.trend] ?? "var(--muted)" }}>{r.trend}</span> },
    { key: "phase", label: "Giai đoạn", render: (r) => <Badge color={PHASE_COLORS[r.phase] ?? "var(--muted)"}>{r.phase}</Badge> },
    { key: "ret5", label: "1 tuần", align: "right", render: (r) => <span className={changeClass(r.ret5)}>{fmtPct(r.ret5)}</span> },
    { key: "ret20", label: "1 tháng", align: "right", render: (r) => <span className={changeClass(r.ret20)}>{fmtPct(r.ret20)}</span> },
    { key: "ret60", label: "3 tháng", align: "right", render: (r) => <span className={changeClass(r.ret60)}>{fmtPct(r.ret60)}</span> },
    { key: "rs20", label: "RS 20p", align: "right", render: (r) => <span className={changeClass(r.rs20)}>{fmtPct(r.rs20)}</span> },
    { key: "foreign_net_10d", label: "Khối ngoại 10p", align: "right", render: (r) => <span className={changeClass(r.foreign_net_10d)}>{fmtMoney(r.foreign_net_10d)}</span> },
    { key: "val_change", label: "GTGD vs 20p trước", align: "right", render: (r) => <span className={changeClass(r.val_change)}>{fmtPct(r.val_change, 1)}</span> },
    { key: "value_share", label: "Tỷ trọng GTGD", align: "right", render: (r) => <span>{fmt(r.value_share, 1)}%<span className={clsx("text-[10px] ml-1", changeClass(r.share_change))}>({fmtPct(r.share_change, 2)})</span></span> },
    { key: "above_ma20", label: "% trên MA20", align: "right", render: (r) => <span className={r.above_ma20 >= 60 ? "t-up" : r.above_ma20 < 40 ? "t-down" : "t-ref"}>{fmt(r.above_ma20, 0)}%</span> },
  ];

  const stockCols: Column<Stock>[] = [
    { key: "ticker", label: "Mã", render: (r) => <div><TickerLink ticker={r.ticker} /><div className="text-[10px] text-muted truncate max-w-36">{r.name} · {r.sector}</div></div> },
    { key: "close", label: "Giá", align: "right", render: (r) => <span className={changeClass(r.change_pct)}>{fmt(r.close)}</span> },
    { key: "change_pct", label: "%", align: "right", render: (r) => <span className={changeClass(r.change_pct)}>{fmtPct(r.change_pct)}</span> },
    { key: "smart_money_score", label: <Explain term="Smart Money">Smart Money</Explain>, align: "right", render: (r) => <div className="flex items-center gap-2 justify-end"><div className="w-16"><ScoreBar value={r.smart_money_score} /></div><span className="num font-semibold w-8" style={{ color: scoreColor(r.smart_money_score) }}>{fmt(r.smart_money_score, 0)}</span></div> },
    { key: "smart_money_state", label: "Trạng thái", render: (r) => <span className="text-xs" style={{ color: SMART_STATE_COLORS[r.smart_money_state] ?? "var(--muted)" }}>{r.smart_money_state}</span> },
    { key: "vol_ratio", label: "KL / TB20", align: "right", render: (r) => <span className={r.vol_ratio >= 1.5 ? "t-up font-semibold" : ""}>{fmt(r.vol_ratio, 2)}x</span> },
    { key: "foreign_net_5d", label: "Khối ngoại 5p", align: "right", render: (r) => <span className={changeClass(r.foreign_net_5d)}>{fmtMoney(r.foreign_net_5d)}</span> },
    { key: "rs20", label: "RS 20p", align: "right", render: (r) => <span className={changeClass(r.rs20)}>{fmtPct(r.rs20)}</span> },
    { key: "ai_score", label: "Điểm AI", align: "right", render: (r) => <ScorePill score={r.ai_score} /> },
    { key: "signal_type", label: "Tín hiệu", render: (r) => r.signal_type ? <span className="text-xs" style={{ color: SIGNAL_COLORS[r.signal_type] }}>{SIGNAL_LABELS[r.signal_type] ?? r.signal_type}</span> : <span className="text-xs text-muted">–</span> },
  ];

  return (
    <div className="space-y-4">
      <PageHeader title="Dòng tiền" desc="Tiền đang chảy vào đâu? Luân chuyển dòng tiền theo ngành, cổ phiếu được dòng tiền lớn chú ý và khối ngoại ròng." right={<DemoBadge isDemo={meta?.is_demo} asOf={meta?.as_of} />} />

      {sectors.error && <ErrorBox error={sectors.error} />}

      {sectors.data && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          <StatTile label="Ngành có tiền vào" value={fmt(inflow.length)} sub={inflow.slice(0, 3).map((s) => s.sector).join(", ") || "–"} valueClass="t-up" />
          <StatTile label="Ngành tiền rút" value={fmt(outflow.length)} sub={outflow.slice(0, 3).map((s) => s.sector).join(", ") || "–"} valueClass="t-down" />
          <StatTile label="Khối ngoại ròng 10 phiên (tổng các ngành)" value={fmtMoney(foreignTotal)} valueClass={changeClass(foreignTotal)} sub="đồng" />
          <StatTile label="Ngành chiếm GTGD lớn nhất" value={topShare ? `${fmt(topShare.value_share, 1)}%` : "–"} sub={topShare?.sector} />
        </div>
      )}

      <Card title="Luân chuyển dòng tiền theo ngành" subtitle="Bấm tiêu đề cột để sắp xếp · bấm tên ngành hoặc dòng để xem chi tiết sóng ngành" right={<Link href="/sectors" className="btn-ghost !py-1 text-xs">Sóng ngành <ArrowRight size={12} /></Link>}>
        {sectors.isLoading && <Loading rows={8} />}
        {sectors.data && rows.length === 0 && <Empty />}
        {rows.length > 0 && <DataTable rows={rows} columns={sectorCols} rowKey={(r) => r.sector} defaultSort="score" compact onRowClick={(r) => router.push(`/sectors?sector=${encodeURIComponent(r.sector)}`)} />}
      </Card>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Card title="Khối ngoại ròng 10 phiên theo ngành" subtitle="Giá trị mua ròng (xanh) / bán ròng (đỏ) của nhà đầu tư nước ngoài – dữ liệu công bố">
          {sectors.isLoading && <div className="skeleton h-[420px]" />}
          {rows.length > 0 && <EChart option={foreignOption} height={Math.max(300, rows.length * 18 + 40)} />}
        </Card>
        <Card title="Tỷ trọng giá trị giao dịch" subtitle="12 ngành chiếm tỷ trọng GTGD 20 phiên lớn nhất và mức thay đổi GTGD so với 20 phiên trước">
          {sectors.isLoading && <div className="skeleton h-[420px]" />}
          {rows.length > 0 && <EChart option={shareOption} height={320} />}
          <div className="rounded-lg border border-border bg-card-2/50 text-xs px-3 py-2 mt-2 flex gap-2 items-start">
            <Info size={14} className="text-blue mt-0.5 shrink-0" />
            <span>Nhãn dòng tiền ngành: <b>Tăng mạnh</b> khi GTGD tăng &gt;25% và RS20 &gt;2%; <b>Tăng</b> khi GTGD tăng &gt;8% hoặc RS20 &gt;3%; <b>Trung bình</b> khi GTGD giảm dưới 10%; <b>Phục hồi</b> khi GTGD giảm nhưng giá tuần tăng; còn lại là <b>Giảm</b>.</span>
          </div>
        </Card>
      </div>

      <Card title={<Explain term="Smart Money">Cổ phiếu đang hút dòng tiền lớn</Explain>} subtitle="Top 20 theo Smart Money Score – suy luận từ vị trí đóng cửa, OBV, MFI, CMF, VWAP, khối ngoại và tỷ lệ nến tăng" right={<Link href="/radar" className="btn-ghost !py-1 text-xs">Radar AI <ArrowRight size={12} /></Link>}>
        {smart.isLoading && <Loading rows={8} />}
        {smart.error && <ErrorBox error={smart.error} />}
        {smart.data && smart.data.length === 0 && <Empty />}
        {smart.data && smart.data.length > 0 && <DataTable rows={smart.data} columns={stockCols} rowKey={(r) => r.ticker} defaultSort="smart_money_score" compact pageSize={20} />}
      </Card>

      <Card title="Dòng tiền được suy luận như thế nào?" subtitle="Minh bạch phương pháp: hệ thống không có dữ liệu lệnh chi tiết của từng nhà đầu tư">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-sm">
          <div className="rounded-lg bg-card-2 p-3">
            <div className="font-semibold mb-1">1. Dữ liệu công bố</div>
            <p className="text-muted text-xs leading-relaxed">Giao dịch ròng của khối ngoại theo mã và theo ngành (tổng 5–10 phiên). Đây là số liệu công bố, không suy luận. Tự doanh và giao dịch nội bộ chưa có nguồn dữ liệu.</p>
          </div>
          <div className="rounded-lg bg-card-2 p-3">
            <div className="font-semibold mb-1">2. Suy luận từ giá và khối lượng</div>
            <p className="text-muted text-xs leading-relaxed">Smart Money Score 0–100 gồm 7 thành phần: vị trí đóng cửa trong nến (20đ), OBV (20đ), MFI (15đ), CMF (15đ), giá so với VWAP20 (10đ), khối ngoại ròng 10 phiên (10đ), tỷ lệ nến tăng (10đ). Trạng thái: tăng tốc, tích lũy, hấp thụ lực bán, trung tính, phân phối, suy yếu.</p>
          </div>
          <div className="rounded-lg bg-card-2 p-3">
            <div className="font-semibold mb-1">3. Cấp độ ngành</div>
            <p className="text-muted text-xs leading-relaxed">Điểm ngành xếp hạng phần trăm theo RS20 (25%), RS60 (15%), % mã trên MA20/50 (15%), thay đổi GTGD (20%), thay đổi tỷ trọng GTGD (10%), độ dốc MA20 (10%), khối ngoại (5%). Chỉ hiển thị dấu hiệu quan sát được; không kết luận hành vi thao túng.</p>
          </div>
        </div>
        <div className="text-[11px] text-muted mt-2">Lưu ý: mọi số liệu ở chế độ DEMO là mô phỏng; nhãn và điểm số là kết quả thống kê, không phải khuyến nghị đầu tư.</div>
      </Card>
    </div>
  );
}
