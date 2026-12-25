"use client";

import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { getData } from "@/lib/api";
import { fmt, fmtDate, fmtMoney, fmtVol, scoreColor } from "@/lib/format";
import { Card, Empty, ErrorBox, Explain, Loading, ScoreBar, StatTile } from "@/components/ui";
import { EChart, axisStyle } from "@/components/charts/EChart";
import { useUI } from "@/store/ui";
import type { Flow } from "./types";

export function FlowTab({ ticker }: { ticker: string }) {
  const theme = useUI((s) => s.theme);
  const q = useQuery({ queryKey: ["flow", ticker], queryFn: () => getData<Flow>(`/api/stocks/${encodeURIComponent(ticker)}/flow`) });
  if (q.isLoading) return <Loading rows={8} />;
  if (q.error) return <ErrorBox error={q.error} />;
  const d = q.data;
  if (!d || d.series.length === 0) return <Empty />;
  const ax = axisStyle(theme);
  const legend = { top: 0, textStyle: { fontSize: 10, color: theme === "dark" ? "#94A3B8" : "#64748B" } };
  const s20 = d.series.slice(-20);
  const last = d.series[d.series.length - 1];
  const abnormal = d.series.filter((r) => r.abnormal);
  const avgVol = d.series.slice(-20).reduce((a, r) => a + r.volume, 0) / Math.max(1, Math.min(20, d.series.length));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-2">
        <StatTile label={<Explain term="Smart Money">Smart Money</Explain>} value={fmt(d.smart_money.score, 0)} sub={d.smart_money.state} color={scoreColor(d.smart_money.score)} />
        <StatTile label="Khối ngoại ròng 5 phiên" value={fmtMoney(d.published.foreign_net_5d)} valueClass={d.published.foreign_net_5d >= 0 ? "t-up" : "t-down"} />
        <StatTile label="Khối ngoại ròng 20 phiên" value={fmtMoney(d.published.foreign_net_20d)} valueClass={d.published.foreign_net_20d >= 0 ? "t-up" : "t-down"} />
        <StatTile label="KL phiên / TB20" value={last.vol_ratio !== null ? `${fmt(last.vol_ratio, 2)}x` : "–"} sub={`${fmtVol(last.volume)} vs TB ${fmtVol(avgVol)}`} valueClass={last.vol_ratio !== null && last.vol_ratio > 1.5 ? "t-up" : undefined} />
        <StatTile label="Áp lực mua 10 phiên" value={d.inferred.buy_pressure_10d !== null ? fmt(d.inferred.buy_pressure_10d * 100, 0) + "%" : "–"} sub="Vị trí đóng cửa trong nến (0–100%)" valueClass={d.inferred.buy_pressure_10d !== null ? (d.inferred.buy_pressure_10d > 0.6 ? "t-up" : d.inferred.buy_pressure_10d < 0.4 ? "t-down" : "t-ref") : undefined} />
        <StatTile label="Tự doanh" value={d.published.proprietary === null ? "Chưa có nguồn" : fmtMoney(d.published.proprietary)} sub="Cần kết nối dữ liệu tự doanh" valueClass={d.published.proprietary === null ? "text-muted !text-sm" : undefined} />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <Card title="Khối ngoại mua/bán ròng 20 phiên" subtitle={d.published.note} padded={false}>
          <EChart
            height={240}
            option={{
              grid: { left: 60, right: 16, top: 24, bottom: 24 },
              tooltip: { trigger: "axis", valueFormatter: (v) => fmtMoney(v as number) },
              xAxis: { type: "category", data: s20.map((r) => r.date.slice(5)), ...ax, axisLabel: { ...ax.axisLabel, fontSize: 10 } },
              yAxis: { type: "value", ...ax, axisLabel: { ...ax.axisLabel, formatter: (v: number) => fmtMoney(v) } },
              series: [{ name: "Khối ngoại ròng", type: "bar", data: s20.map((r) => ({ value: r.foreign_net, itemStyle: { color: r.foreign_net >= 0 ? "rgba(0,200,120,0.8)" : "rgba(255,69,96,0.8)" } })) }],
            }}
          />
        </Card>
        <Card title="Khối lượng và tỷ lệ so với trung bình 20 phiên" subtitle="Cột cam là phiên đột biến (KL > 2× TB20)" padded={false}>
          <EChart
            height={240}
            option={{
              grid: { left: 56, right: 48, top: 24, bottom: 24 },
              tooltip: { trigger: "axis" },
              legend,
              xAxis: { type: "category", data: d.series.map((r) => r.date.slice(5)), ...ax, axisLabel: { ...ax.axisLabel, fontSize: 10 } },
              yAxis: [{ type: "value", ...ax, axisLabel: { ...ax.axisLabel, formatter: (v: number) => fmtVol(v) } }, { type: "value", ...ax, splitLine: { show: false }, axisLabel: { ...ax.axisLabel, formatter: (v: number) => `${v}x` } }],
              series: [
                { name: "Khối lượng", type: "bar", data: d.series.map((r) => ({ value: r.volume, itemStyle: { color: r.abnormal ? "#FF8C42" : "rgba(56,139,255,0.55)" } })), tooltip: { valueFormatter: (v) => fmtVol(v as number) } },
                { name: "KL/TB20", type: "line", yAxisIndex: 1, data: d.series.map((r) => r.vol_ratio), showSymbol: false, lineStyle: { color: "#F5C542" }, tooltip: { valueFormatter: (v) => `${fmt(v as number, 2)}x` } },
              ],
            }}
          />
        </Card>
        <Card title={<span><Explain term="CMF">CMF</Explain> và MFI</span>} subtitle="CMF > 0: tiền vào · MFI > 80 quá mua, < 20 quá bán" padded={false}>
          <EChart
            height={240}
            option={{
              grid: { left: 48, right: 48, top: 24, bottom: 24 },
              tooltip: { trigger: "axis" },
              legend,
              xAxis: { type: "category", data: d.series.map((r) => r.date.slice(5)), ...ax, axisLabel: { ...ax.axisLabel, fontSize: 10 } },
              yAxis: [{ type: "value", ...ax, name: "CMF", nameTextStyle: { fontSize: 10 } }, { type: "value", min: 0, max: 100, ...ax, splitLine: { show: false }, name: "MFI", nameTextStyle: { fontSize: 10 } }],
              series: [
                { name: "CMF", type: "line", data: d.series.map((r) => r.cmf), showSymbol: false, lineStyle: { color: "#7FDDB0" }, areaStyle: { color: "rgba(127,221,176,0.15)" }, markLine: { silent: true, symbol: "none", lineStyle: { color: "#64748B", type: "dashed" }, data: [{ yAxis: 0 }] } },
                { name: "MFI", type: "line", yAxisIndex: 1, data: d.series.map((r) => r.mfi), showSymbol: false, lineStyle: { color: "#00D8FF" } },
              ],
            }}
          />
        </Card>
        <Card title="OBV và giá đóng cửa" subtitle="OBV tăng cùng giá xác nhận xu hướng; phân kỳ là cảnh báo" padded={false}>
          <EChart
            height={240}
            option={{
              grid: { left: 56, right: 56, top: 24, bottom: 24 },
              tooltip: { trigger: "axis" },
              legend,
              xAxis: { type: "category", data: d.series.map((r) => r.date.slice(5)), ...ax, axisLabel: { ...ax.axisLabel, fontSize: 10 } },
              yAxis: [{ type: "value", ...ax, scale: true, axisLabel: { ...ax.axisLabel, formatter: (v: number) => fmtVol(v) } }, { type: "value", ...ax, scale: true, splitLine: { show: false }, axisLabel: { ...ax.axisLabel, formatter: (v: number) => fmt(v, 0) } }],
              series: [
                { name: "OBV", type: "line", data: d.series.map((r) => r.obv), showSymbol: false, lineStyle: { color: "#00D4AA", width: 2 }, tooltip: { valueFormatter: (v) => fmtVol(v as number) } },
                { name: "Giá đóng cửa", type: "line", yAxisIndex: 1, data: d.series.map((r) => r.close), showSymbol: false, lineStyle: { color: "#94A3B8", width: 1, type: "dashed" }, tooltip: { valueFormatter: (v) => fmt(v as number, 0) } },
              ],
            }}
          />
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card title="Thành phần Smart Money" subtitle={d.smart_money.note}>
          <div className="space-y-1.5">
            {d.smart_money.components.map((c) => (
              <div key={c.key} className="flex items-center gap-2 text-xs"><span className="w-44 truncate text-muted">{c.name}</span><ScoreBar value={c.points} max={Math.max(15, ...d.smart_money.components.map((x) => x.points))} color="var(--brand)" /><span className="w-8 text-right num">{fmt(c.points, 1)}</span></div>
            ))}
          </div>
          <p className="text-[11px] text-muted mt-2">{d.inferred.note}</p>
        </Card>
        <Card title="Phiên có khối lượng đột biến" subtitle="KL vượt 2 lần trung bình 20 phiên trong 60 phiên gần nhất">
          {abnormal.length === 0 && <Empty text="Không có phiên đột biến" />}
          {abnormal.length > 0 && (
            <table className="table-base [&_td]:py-1 [&_th]:py-1">
              <thead><tr><th>Phiên</th><th className="text-right">Giá</th><th className="text-right">KL</th><th className="text-right">KL/TB20</th><th className="text-right">Khối ngoại</th></tr></thead>
              <tbody>
                {abnormal.slice(-8).reverse().map((r) => (
                  <tr key={r.date}><td>{fmtDate(r.date)}</td><td className="text-right num">{fmt(r.close, 0)}</td><td className="text-right num">{fmtVol(r.volume)}</td><td className="text-right num t-ref">{fmt(r.vol_ratio, 2)}x</td><td className={clsx("text-right num", r.foreign_net >= 0 ? "t-up" : "t-down")}>{fmtMoney(r.foreign_net)}</td></tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
        <Card title="Cổ đông lớn / nội bộ" subtitle="Từ tin công bố thông tin">
          {d.published.insider_and_major_holders.length === 0 && <Empty text="Chưa có giao dịch cổ đông lớn/nội bộ được ghi nhận" />}
          <div className="space-y-2">
            {d.published.insider_and_major_holders.map((n, i) => (
              <div key={i} className="text-xs"><div className="font-medium">{n.title}</div><div className="text-muted">{n.source} · {fmtDate(n.date)}</div></div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
