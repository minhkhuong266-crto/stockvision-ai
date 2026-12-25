"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { getData } from "@/lib/api";
import { fmt, fmtDate, fmtMoney, fmtPct, scoreColor } from "@/lib/format";
import { Card, DataTable, Empty, ErrorBox, Explain, Loading, StatTile, TickerLink, type Column } from "@/components/ui";
import { EChart, axisStyle } from "@/components/charts/EChart";
import { useUI } from "@/store/ui";
import type { Fundamentals, Num, PeerRow, Quarter } from "./types";

/** Tỷ lệ dạng phân số (0.23) → "23,0%" */
const pctF = (v: Num | undefined, digits = 1, sign = false) => (v === null || v === undefined ? "–" : fmtPct(v * 100, digits, sign));
const KIND_LABELS: Record<Fundamentals["kind"], string> = { bank: "Ngân hàng", securities: "Chứng khoán", insurance: "Bảo hiểm", general: "Doanh nghiệp phi tài chính" };
const SH_LABELS: Record<string, string> = { nha_nuoc: "Nhà nước", khoi_ngoai: "Khối ngoại", noi_bo: "Nội bộ / cổ đông lớn", khac: "Khác" };

export function useFundamentals(ticker: string) {
  return useQuery({ queryKey: ["fundamentals", ticker], queryFn: () => getData<Fundamentals>(`/api/stocks/${encodeURIComponent(ticker)}/fundamentals`), enabled: !!ticker });
}

export function FundamentalsPanel({ ticker, showPeers = true }: { ticker: string; showPeers?: boolean }) {
  const theme = useUI((s) => s.theme);
  const q = useFundamentals(ticker);
  const [view, setView] = useState<"quarter" | "annual">("quarter");

  if (q.isLoading) return <Loading rows={8} />;
  if (q.error) return <ErrorBox error={q.error} />;
  const d = q.data;
  if (!d) return <Empty />;
  const ttm = d.ttm;
  const lastQ = d.quarters[d.quarters.length - 1];
  const ax = axisStyle(theme);
  const isBank = d.kind === "bank";
  const ocfToNp = ttm.operating_cash_flow && ttm.net_profit ? ttm.operating_cash_flow / ttm.net_profit : null;

  // ---- biểu đồ quý
  const qs = d.quarters;
  const yoyMap = new Map(d.yoy.map((y) => [y.period, y]));
  const growthOpt = {
    grid: { left: 60, right: 60, top: 30, bottom: 24 },
    tooltip: { trigger: "axis" as const },
    legend: { top: 0, textStyle: { fontSize: 10, color: theme === "dark" ? "#94A3B8" : "#64748B" } },
    xAxis: { type: "category" as const, data: qs.map((x) => x.period), ...ax, axisLabel: { ...ax.axisLabel, fontSize: 10 } },
    yAxis: [
      { type: "value" as const, ...ax, axisLabel: { ...ax.axisLabel, formatter: (v: number) => fmtMoney(v) } },
      { type: "value" as const, ...ax, splitLine: { show: false }, axisLabel: { ...ax.axisLabel, formatter: (v: number) => `${v}%` } },
    ],
    series: [
      { name: isBank ? "Tổng thu nhập hoạt động" : "Doanh thu", type: "bar" as const, data: qs.map((x) => x.revenue), itemStyle: { color: "rgba(56,139,255,0.7)" }, tooltip: { valueFormatter: (v: unknown) => fmtMoney(v as number) } },
      { name: "Lợi nhuận sau thuế", type: "bar" as const, data: qs.map((x) => x.net_profit), itemStyle: { color: "rgba(0,212,170,0.85)" }, tooltip: { valueFormatter: (v: unknown) => fmtMoney(v as number) } },
      { name: "Tăng trưởng LN cùng kỳ (%)", type: "line" as const, yAxisIndex: 1, data: qs.map((x) => { const y = yoyMap.get(x.period); return y?.profit_yoy === null || y?.profit_yoy === undefined ? null : +(y.profit_yoy * 100).toFixed(1); }), showSymbol: true, lineStyle: { color: "#F5C542", width: 2 }, itemStyle: { color: "#F5C542" }, tooltip: { valueFormatter: (v: unknown) => fmtPct(v as number, 1) } },
      { name: "Tăng trưởng DT cùng kỳ (%)", type: "line" as const, yAxisIndex: 1, data: qs.map((x) => { const y = yoyMap.get(x.period); return y?.revenue_yoy === null || y?.revenue_yoy === undefined ? null : +(y.revenue_yoy * 100).toFixed(1); }), showSymbol: false, lineStyle: { color: "#FF8C42", width: 1.5, type: "dashed" as const }, itemStyle: { color: "#FF8C42" }, tooltip: { valueFormatter: (v: unknown) => fmtPct(v as number, 1) } },
    ],
  };
  const marginOpt = {
    grid: { left: 48, right: 16, top: 30, bottom: 24 },
    tooltip: { trigger: "axis" as const, valueFormatter: (v: unknown) => fmtPct(v as number, 1, false) },
    legend: { top: 0, textStyle: { fontSize: 10, color: theme === "dark" ? "#94A3B8" : "#64748B" } },
    xAxis: { type: "category" as const, data: qs.map((x) => x.period), ...ax, axisLabel: { ...ax.axisLabel, fontSize: 10 } },
    yAxis: { type: "value" as const, ...ax, axisLabel: { ...ax.axisLabel, formatter: (v: number) => `${v}%` } },
    series: [
      { name: "ROE", type: "line" as const, data: qs.map((x) => (x.roe === null ? null : +(x.roe * 100).toFixed(1))), showSymbol: false, lineStyle: { color: "#00D4AA", width: 2 } },
      { name: "ROA", type: "line" as const, data: qs.map((x) => (x.roa === null ? null : +(x.roa * 100).toFixed(1))), showSymbol: false, lineStyle: { color: "#388BFF" } },
      { name: "Biên ròng", type: "line" as const, data: qs.map((x) => (x.net_margin === null ? null : +(x.net_margin * 100).toFixed(1))), showSymbol: false, lineStyle: { color: "#F5C542" } },
      ...(isBank ? [
        { name: "NIM", type: "line" as const, data: qs.map((x) => (x.nim === null || x.nim === undefined ? null : +(x.nim * 100).toFixed(2))), showSymbol: false, lineStyle: { color: "#D946EF" } },
        { name: "Nợ xấu (NPL)", type: "line" as const, data: qs.map((x) => (x.npl_ratio === null || x.npl_ratio === undefined ? null : +(x.npl_ratio * 100).toFixed(2))), showSymbol: false, lineStyle: { color: "#FF4560" } },
      ] : [
        { name: "Biên gộp", type: "line" as const, data: qs.map((x) => (x.gross_margin === null ? null : +(x.gross_margin * 100).toFixed(1))), showSymbol: false, lineStyle: { color: "#A78BFA" } },
      ]),
    ],
  };

  // ---- bảng
  const qCols: Column<Quarter>[] = [
    { key: "period", label: "Kỳ", render: (r) => <span className="font-semibold">{r.period}</span> },
    { key: "revenue", label: isBank ? "Thu nhập HĐ" : "Doanh thu", align: "right", render: (r) => fmtMoney(r.revenue) },
    { key: "yoy_revenue_growth", label: "DT ±cùng kỳ", align: "right", render: (r) => <span className={r.yoy_revenue_growth && r.yoy_revenue_growth < 0 ? "t-down" : "t-up"}>{pctF(r.yoy_revenue_growth, 1, true)}</span> },
    { key: "net_profit", label: "LNST", align: "right", render: (r) => fmtMoney(r.net_profit) },
    { key: "yoy_profit_growth", label: "LN ±cùng kỳ", align: "right", render: (r) => <span className={r.yoy_profit_growth && r.yoy_profit_growth < 0 ? "t-down" : "t-up"}>{pctF(r.yoy_profit_growth, 1, true)}</span> },
    ...(isBank ? [] : [{ key: "gross_margin", label: "Biên gộp", align: "right" as const, render: (r: Quarter) => pctF(r.gross_margin) }]),
    { key: "net_margin", label: "Biên ròng", align: "right", render: (r) => pctF(r.net_margin) },
    { key: "eps", label: "EPS (đ)", align: "right", render: (r) => fmt(r.eps, 0) },
    { key: "roe", label: "ROE", align: "right", render: (r) => pctF(r.roe) },
    { key: "roa", label: "ROA", align: "right", render: (r) => pctF(r.roa) },
    ...(isBank
      ? [
          { key: "nim", label: "NIM", align: "right" as const, render: (r: Quarter) => pctF(r.nim, 2) },
          { key: "npl_ratio", label: "Nợ xấu", align: "right" as const, render: (r: Quarter) => pctF(r.npl_ratio, 2) },
          { key: "casa", label: "CASA", align: "right" as const, render: (r: Quarter) => pctF(r.casa) },
          { key: "credit_growth", label: "Tăng trưởng TD", align: "right" as const, render: (r: Quarter) => pctF(r.credit_growth) },
          { key: "llr_coverage", label: "Bao phủ nợ xấu", align: "right" as const, render: (r: Quarter) => (r.llr_coverage === null || r.llr_coverage === undefined ? "–" : `${fmt(r.llr_coverage * 100, 0)}%`) },
        ]
      : [
          { key: "debt_to_equity", label: "Nợ/VCSH", align: "right" as const, render: (r: Quarter) => fmt(r.debt_to_equity, 2) },
          { key: "current_ratio", label: "Thanh toán HH", align: "right" as const, render: (r: Quarter) => fmt(r.current_ratio, 2) },
        ]),
    { key: "operating_cash_flow", label: "Dòng tiền KD", align: "right", render: (r) => <span className={r.operating_cash_flow && r.operating_cash_flow < 0 ? "t-down" : ""}>{fmtMoney(r.operating_cash_flow)}</span> },
    { key: "free_cash_flow", label: "FCF", align: "right", render: (r) => <span className={r.free_cash_flow && r.free_cash_flow < 0 ? "t-down" : ""}>{fmtMoney(r.free_cash_flow)}</span> },
    { key: "dividend_per_share", label: "Cổ tức/cp", align: "right", render: (r) => fmt(r.dividend_per_share, 0) },
    { key: "published_at", label: "Công bố", render: (r) => <span className="text-muted text-xs">{fmtDate(r.published_at)}</span> },
  ];

  const peerCols: Column<PeerRow>[] = [
    { key: "ticker", label: "Mã", render: (r) => <span><TickerLink ticker={r.ticker} className={r.ticker === ticker ? "underline" : undefined} /><div className="text-[10px] text-muted truncate max-w-36">{r.name}</div></span> },
    { key: "market_cap", label: "Vốn hóa", align: "right", render: (r) => fmtMoney(r.market_cap) },
    { key: "pe", label: <Explain term="P/E">P/E</Explain>, align: "right", render: (r) => fmt(r.pe, 1) },
    { key: "pb", label: <Explain term="P/B">P/B</Explain>, align: "right", render: (r) => fmt(r.pb, 2) },
    { key: "roe", label: <Explain term="ROE">ROE %</Explain>, align: "right", render: (r) => fmt(r.roe, 1) },
    { key: "profit_growth", label: "Tăng trưởng LN %", align: "right", render: (r) => <span className={r.profit_growth !== null && r.profit_growth < 0 ? "t-down" : "t-up"}>{fmtPct(r.profit_growth, 1)}</span> },
    { key: "net_margin", label: "Biên ròng %", align: "right", render: (r) => fmt(r.net_margin, 1) },
    { key: "dividend_yield", label: "Cổ tức %", align: "right", render: (r) => fmt(r.dividend_yield, 2) },
    { key: "ai_score", label: <Explain term="Điểm AI">Điểm AI</Explain>, align: "right", render: (r) => <span className="pill num" style={{ background: `color-mix(in oklab, ${scoreColor(r.ai_score)} 20%, transparent)`, color: scoreColor(r.ai_score) }}>{fmt(r.ai_score, 0)}</span> },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <span className="pill bg-card-2">{KIND_LABELS[d.kind]}</span>
        <span>Số liệu TTM = 4 quý gần nhất · kỳ mới nhất {lastQ?.period ?? "–"} (công bố {fmtDate(lastQ?.published_at)})</span>
      </div>

      {/* TTM tiles */}
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-2">
        <StatTile label={isBank ? "Thu nhập HĐ TTM" : "Doanh thu TTM"} value={fmtMoney(ttm.revenue)} sub={`${pctF(ttm.yoy_revenue_growth, 1, true)} so với cùng kỳ`} />
        <StatTile label="LNST TTM" value={fmtMoney(ttm.net_profit)} sub={`${pctF(ttm.ttm_profit_growth ?? ttm.yoy_profit_growth, 1, true)} so với cùng kỳ`} valueClass={(ttm.ttm_profit_growth ?? 0) < 0 ? "t-down" : "t-up"} />
        <StatTile label="EPS TTM" value={`${fmt(ttm.eps, 0)} đ`} />
        <StatTile label={<Explain term="ROE">ROE</Explain>} value={pctF(ttm.roe)} />
        <StatTile label="ROA" value={pctF(ttm.roa)} />
        <StatTile label="Biên lợi nhuận ròng" value={pctF(ttm.net_margin)} sub={!isBank && ttm.gross_margin !== null ? `Biên gộp ${pctF(ttm.gross_margin)}` : undefined} />
        {isBank ? <StatTile label="NIM" value={pctF(ttm.nim, 2)} sub={`Nợ xấu ${pctF(ttm.npl_ratio, 2)}`} /> : <StatTile label="Nợ / Vốn chủ" value={fmt(ttm.debt_to_equity, 2)} sub={ttm.current_ratio !== null ? `Thanh toán hiện hành ${fmt(ttm.current_ratio, 2)}` : undefined} />}
        {isBank ? <StatTile label="CASA" value={pctF(ttm.casa)} sub={lastQ?.credit_growth !== undefined ? `Tăng trưởng tín dụng ${pctF(lastQ.credit_growth)}` : undefined} /> : <StatTile label="ROIC" value={pctF(ttm.roic)} />}
      </div>

      {/* Chất lượng lợi nhuận */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <Card title="Chất lượng lợi nhuận" subtitle="Dòng tiền kinh doanh có theo kịp lợi nhuận kế toán?">
          <div className="space-y-2 text-sm">
            <div className="flex justify-between"><span className="text-muted">Dòng tiền KD (TTM)</span><span className={clsx("num", (ttm.operating_cash_flow ?? 0) < 0 ? "t-down" : "t-up")}>{fmtMoney(ttm.operating_cash_flow)}</span></div>
            <div className="flex justify-between"><span className="text-muted">Dòng tiền tự do (TTM)</span><span className={clsx("num", (ttm.free_cash_flow ?? 0) < 0 ? "t-down" : "t-up")}>{fmtMoney(ttm.free_cash_flow)}</span></div>
            <div className="flex justify-between"><span className="text-muted">OCF / LNST</span><span className={clsx("num", ocfToNp === null ? "" : ocfToNp >= 0.8 ? "t-up" : ocfToNp >= 0.5 ? "t-ref" : "t-down")}>{ocfToNp === null ? "–" : `${fmt(ocfToNp, 2)}x`}</span></div>
            <p className="text-xs text-muted pt-1 border-t border-border">
              {ocfToNp === null ? "Chưa đủ dữ liệu để đánh giá." : ocfToNp >= 0.8 ? "Lợi nhuận được bảo chứng bằng tiền mặt thực thu – chất lượng tốt." : ocfToNp >= 0.5 ? "Dòng tiền thấp hơn lợi nhuận đáng kể – cần theo dõi khoản phải thu, tồn kho." : "Dòng tiền yếu so với lợi nhuận kế toán – rủi ro chất lượng lợi nhuận."}
              {!isBank && lastQ && (lastQ.receivables !== null || lastQ.inventory !== null) && ` Quý gần nhất: phải thu ${fmtMoney(lastQ.receivables)}, tồn kho ${fmtMoney(lastQ.inventory)}.`}
            </p>
          </div>
        </Card>
        <Card title="Cơ cấu cổ đông" subtitle="Tỷ lệ sở hữu theo nhóm">
          {d.shareholders ? (
            <EChart
              height={170}
              option={{
                tooltip: { trigger: "item", valueFormatter: (v) => `${fmt((v as number) * 100, 1)}%` },
                legend: { orient: "vertical", right: 0, top: "middle", textStyle: { fontSize: 10, color: theme === "dark" ? "#94A3B8" : "#64748B" } },
                series: [{ type: "pie", radius: ["45%", "75%"], center: ["32%", "50%"], label: { show: false }, data: Object.entries(d.shareholders).map(([k, v], i) => ({ name: SH_LABELS[k] ?? k, value: v, itemStyle: { color: ["#00D4AA", "#388BFF", "#F5C542", "#64748B"][i % 4] } })) }],
              }}
            />
          ) : <Empty text="Chưa có dữ liệu cơ cấu cổ đông" />}
        </Card>
        <Card title="Lịch sử cổ tức" subtitle="Tiền mặt trên mỗi cổ phiếu và tỷ lệ cổ phiếu thưởng">
          {d.dividend_history && d.dividend_history.length > 0 ? (
            <table className="table-base [&_td]:py-1 [&_th]:py-1">
              <thead><tr><th>Năm</th><th className="text-right">Tiền mặt (đ/cp)</th><th className="text-right">Cổ phiếu</th></tr></thead>
              <tbody>
                {d.dividend_history.map((h) => (
                  <tr key={h.year}><td>{h.year}</td><td className="text-right num">{fmt(h.cash_per_share, 0)}</td><td className="text-right num">{h.stock_pct ? `${fmt(h.stock_pct, 0)}%` : "–"}</td></tr>
                ))}
              </tbody>
            </table>
          ) : <Empty text="Chưa có lịch sử cổ tức" />}
        </Card>
      </div>

      {/* Biểu đồ */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
        <Card title="Doanh thu, lợi nhuận và tăng trưởng theo quý" subtitle="Cột: giá trị tuyệt đối · đường: % thay đổi so với cùng kỳ năm trước" padded={false}>
          <EChart option={growthOpt} height={280} />
        </Card>
        <Card title={isBank ? "Hiệu quả sinh lời và chất lượng tài sản" : "Biên lợi nhuận và hiệu quả sinh lời"} subtitle="Theo quý, đơn vị %" padded={false}>
          <EChart option={marginOpt} height={280} />
        </Card>
      </div>

      {/* Bảng quý / năm */}
      <Card
        title="Báo cáo tài chính"
        subtitle={view === "quarter" ? "Theo quý, mới nhất ở cuối" : "Cộng dồn theo năm từ các quý có dữ liệu"}
        right={
          <div className="flex gap-0.5 rounded-lg bg-card-2 p-0.5">
            {(["quarter", "annual"] as const).map((k) => (
              <button key={k} onClick={() => setView(k)} className={clsx("px-2 py-1 rounded-md text-xs", view === k ? "bg-brand/20 text-brand font-semibold" : "text-muted hover:text-text")}>{k === "quarter" ? "Theo quý" : "Theo năm"}</button>
            ))}
          </div>
        }
        padded={false}
      >
        {view === "quarter" ? (
          <DataTable rows={qs} columns={qCols} rowKey={(r) => r.period} defaultSort="period" defaultDesc={false} pageSize={20} compact />
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead><tr><th>Năm</th><th className="text-right">{isBank ? "Thu nhập HĐ" : "Doanh thu"}</th><th className="text-right">± năm trước</th><th className="text-right">LNST</th><th className="text-right">± năm trước</th><th className="text-right">Biên ròng</th><th>Số quý</th></tr></thead>
              <tbody>
                {d.annual.map((a, i) => {
                  const prev = d.annual[i - 1];
                  const full = a.quarters === 4 && prev?.quarters === 4;
                  const rg = full && prev.revenue ? (a.revenue / prev.revenue - 1) * 100 : null;
                  const pg = full && prev.net_profit ? (a.net_profit / prev.net_profit - 1) * 100 : null;
                  return (
                    <tr key={a.year}>
                      <td className="font-semibold">{a.year}</td>
                      <td className="text-right num">{fmtMoney(a.revenue)}</td>
                      <td className={clsx("text-right num", rg !== null && rg < 0 ? "t-down" : rg !== null ? "t-up" : "text-muted")}>{rg === null ? "–" : fmtPct(rg, 1)}</td>
                      <td className="text-right num">{fmtMoney(a.net_profit)}</td>
                      <td className={clsx("text-right num", pg !== null && pg < 0 ? "t-down" : pg !== null ? "t-up" : "text-muted")}>{pg === null ? "–" : fmtPct(pg, 1)}</td>
                      <td className="text-right num">{a.revenue ? fmtPct((a.net_profit / a.revenue) * 100, 1, false) : "–"}</td>
                      <td className="text-xs text-muted">{a.quarters}/4{a.quarters < 4 ? " (chưa đủ năm)" : ""}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="text-[11px] text-muted px-3 py-2">So sánh năm chỉ tính khi cả hai năm đủ 4 quý.</p>
          </div>
        )}
      </Card>

      {/* So sánh ngành */}
      {showPeers && (
        <Card title="So sánh cùng ngành" subtitle={`Trung vị ngành: P/E ${fmt(d.sector_median.pe, 1)} · P/B ${fmt(d.sector_median.pb, 2)} · ROE ${fmt(d.sector_median.roe, 1)}% · ${d.peers.length} doanh nghiệp`} padded={false}>
          <DataTable rows={d.peers} columns={peerCols} rowKey={(r) => r.ticker} defaultSort="market_cap" pageSize={15} compact />
        </Card>
      )}
    </div>
  );
}
