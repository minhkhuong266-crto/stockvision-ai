"use client";

import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { getData, postData } from "@/lib/api";
import { fmt, fmtMoney, fmtPct } from "@/lib/format";
import { Card, Empty, ErrorBox, Loading, StatTile } from "@/components/ui";
import { useUI } from "@/store/ui";
import type { Assumptions, Num, Valuation } from "./types";

type ScenKey = keyof Valuation["scenarios"];
const SCEN_ORDER: ScenKey[] = ["than_trong", "co_so", "tich_cuc"];
const SCEN_COLORS: Record<ScenKey, string> = { than_trong: "var(--down)", co_so: "var(--blue)", tich_cuc: "var(--up)" };

export const METHOD_EXPLAIN: Record<string, string> = {
  pe: "Lấy EPS dự phóng nhân với P/E mục tiêu (thường là P/E trung vị ngành). Phù hợp doanh nghiệp có lợi nhuận ổn định.",
  pb: "Giá trị sổ sách mỗi cổ phiếu nhân với P/B mục tiêu. Hợp với ngân hàng, bảo hiểm, doanh nghiệp nhiều tài sản.",
  peg: "Giả định PEG = 1: P/E hợp lý bằng tốc độ tăng trưởng lợi nhuận (%). Nhạy với giả định tăng trưởng.",
  dcf_fcff: "Chiết khấu dòng tiền tự do của toàn doanh nghiệp (FCFF) 5 năm cộng giá trị cuối kỳ theo WACC, trừ nợ ròng rồi chia số cổ phiếu.",
  dcf_fcfe: "Chiết khấu dòng tiền tự do cho cổ đông (FCFE) theo chi phí vốn chủ sở hữu (Ke).",
  ev_ebitda: "Giá trị doanh nghiệp = EBITDA × bội số EV/EBITDA mục tiêu; trừ nợ ròng rồi chia số cổ phiếu.",
  residual_income: "Mô hình thu nhập thặng dư cho ngân hàng: giá trị sổ sách cộng phần giá trị tạo ra khi ROE vượt chi phí vốn (Ke).",
  ddm: "Mô hình Gordon: cổ tức năm tới chia (Ke − g). Chỉ có ý nghĩa với doanh nghiệp trả cổ tức tiền mặt đều.",
  peers: "Áp P/E và P/B trung vị của các doanh nghiệp cùng ngành lên EPS và BVPS của mã này.",
};

const ASSUMPTION_FIELDS: { key: keyof Assumptions; label: string; pct: boolean; step: number; hint: string }[] = [
  { key: "growth_5y", label: "Tăng trưởng 5 năm", pct: true, step: 0.5, hint: "Tốc độ tăng trưởng lợi nhuận/dòng tiền bình quân 5 năm tới" },
  { key: "terminal_growth", label: "Tăng trưởng dài hạn (g)", pct: true, step: 0.25, hint: "Tăng trưởng vĩnh viễn sau năm 5, thường 2–4%" },
  { key: "discount_rate", label: "Tỷ lệ chiết khấu (WACC)", pct: true, step: 0.5, hint: "Chi phí vốn bình quân, dùng cho DCF FCFF" },
  { key: "cost_of_equity", label: "Chi phí vốn chủ (Ke)", pct: true, step: 0.5, hint: "Dùng cho DCF FCFE, DDM, thu nhập thặng dư" },
  { key: "target_pe", label: "P/E mục tiêu", pct: false, step: 0.5, hint: "Mặc định là P/E trung vị ngành" },
  { key: "target_pb", label: "P/B mục tiêu", pct: false, step: 0.1, hint: "Mặc định là P/B trung vị ngành" },
  { key: "ev_ebitda_multiple", label: "Bội số EV/EBITDA", pct: false, step: 0.5, hint: "Bội số mục tiêu cho phương pháp EV/EBITDA" },
  { key: "payout_ratio", label: "Tỷ lệ chi trả cổ tức", pct: true, step: 5, hint: "Phần lợi nhuận dùng trả cổ tức" },
  { key: "fcf_margin_adj", label: "Hệ số điều chỉnh FCF", pct: false, step: 0.05, hint: "Nhân với FCF năm gốc (1,0 = giữ nguyên)" },
];

/** Định dạng đầu vào của từng phương pháp theo tên trường (tỷ lệ → %, bội số → 2 số lẻ, tiền → tỷ). */
function fmtInput(k: string, v: Num): string {
  if (v === null) return "–";
  if (/WACC|Ke|^g$|Tăng trưởng|ROE/.test(k) && Math.abs(v) < 1) return fmtPct(v * 100, 1, false);
  if (/P\/E|P\/B|Bội số/.test(k)) return fmt(v, 2);
  if (/Số doanh nghiệp/.test(k)) return fmt(v, 0);
  if (Math.abs(v) >= 1e6) return fmtMoney(v);
  return fmt(v, Math.abs(v) < 100 ? 2 : 0);
}

function upsideClass(v: Num) {
  if (v === null) return "text-muted";
  return v > 0 ? "t-up" : v < 0 ? "t-down" : "t-ref";
}

export function useValuation(ticker: string) {
  return useQuery({ queryKey: ["valuation", ticker], queryFn: () => getData<Valuation>(`/api/stocks/${encodeURIComponent(ticker)}/valuation`), enabled: !!ticker });
}

/** Lưu ý: gắn `key={ticker}` khi dùng để trạng thái form/giả định tự đặt lại khi đổi mã. */
export function ValuationPanel({ ticker, explainMethods }: { ticker: string; explainMethods?: boolean }) {
  const mode = useUI((s) => s.mode);
  const q = useValuation(ticker);
  const [custom, setCustom] = useState<Valuation | null>(null);
  const [scen, setScen] = useState<ScenKey>("co_so");
  const [form, setForm] = useState<Partial<Record<keyof Assumptions, string>>>({});
  const mut = useMutation({
    mutationFn: (overrides: Partial<Assumptions>) => postData<Valuation>(`/api/stocks/${encodeURIComponent(ticker)}/valuation`, { overrides }),
    onSuccess: (d) => setCustom(d),
  });

  if (q.isLoading) return <Loading rows={8} />;
  if (q.error) return <ErrorBox error={q.error} />;
  const d = custom ?? q.data;
  if (!d) return <Empty />;
  const baseA = d.assumptions;
  const s = d.scenarios[scen];
  const price = s.price;
  const showExplain = explainMethods ?? mode === "beginner";

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const overrides: Partial<Assumptions> = {};
    for (const f of ASSUMPTION_FIELDS) {
      const raw = form[f.key];
      if (raw === undefined || raw === "") continue;
      const n = Number(raw.replace(",", "."));
      if (Number.isNaN(n)) continue;
      overrides[f.key] = f.pct ? n / 100 : n;
    }
    mut.mutate(overrides);
  };
  const reset = () => { setForm({}); setCustom(null); mut.reset(); };
  const maxUpside = Math.max(...d.sensitivity.rows.flatMap((r) => r.values.map((v) => (v === null ? 0 : Math.abs(v / price - 1)))), 0.01);

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-ref/40 bg-ref/10 text-xs px-3 py-2 flex gap-2 items-start">
        <AlertTriangle size={14} className="text-ref mt-0.5 shrink-0" />
        <span><b className="text-ref">Định giá là ước tính, không phải khuyến nghị.</b> {d.note}{custom && " Đang hiển thị kết quả với giả định bạn tự chỉnh."}</span>
      </div>

      {/* Chọn kịch bản + tổng hợp */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {SCEN_ORDER.map((k) => {
          const sc = d.scenarios[k];
          return (
            <button key={k} onClick={() => setScen(k)} className={clsx("card text-left px-4 py-3 transition-colors", scen === k ? "border-brand" : "hover:border-brand/40")}>
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold" style={{ color: SCEN_COLORS[k] }}>{sc.name}</span>
                {scen === k && <span className="pill bg-brand/15 text-brand">Đang xem</span>}
              </div>
              <div className="text-xl font-bold num mt-1">{fmt(sc.fair_value, 0)} <span className="text-xs text-muted font-normal">đ/cp</span></div>
              <div className={clsx("text-sm num", upsideClass(sc.upside_pct))}>{fmtPct(sc.upside_pct, 1)} so với giá {fmt(sc.price, 0)}</div>
              <div className="text-[11px] text-muted mt-1 num">g5 {fmtPct(sc.assumptions.growth_5y * 100, 1, false)} · WACC {fmtPct(sc.assumptions.discount_rate * 100, 1, false)} · P/E {fmt(sc.assumptions.target_pe, 1)} · EV/EBITDA {fmt(sc.assumptions.ev_ebitda_multiple, 1)}</div>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        <StatTile label="Giá hiện tại" value={`${fmt(price, 0)} đ`} />
        <StatTile label={`Giá hợp lý (${s.name})`} value={`${fmt(s.fair_value, 0)} đ`} sub="Trung vị các phương pháp áp dụng được" />
        <StatTile label="Tiềm năng tăng/giảm" value={fmtPct(s.upside_pct, 1)} valueClass={upsideClass(s.upside_pct)} />
        <StatTile label="Biên an toàn" value={fmtPct(s.margin_of_safety_pct, 1, false)} valueClass={upsideClass(s.margin_of_safety_pct)} sub="(1 − giá / giá hợp lý)" />
      </div>

      {/* Bảng phương pháp */}
      <Card title={`Các phương pháp định giá – kịch bản ${s.name}`} subtitle="Mỗi phương pháp cho một giá trị; giá hợp lý là trung vị để giảm ảnh hưởng của giá trị cực đoan" padded={false}>
        <div className="overflow-x-auto">
          <table className="table-base">
            <thead><tr><th>Phương pháp</th><th className="text-right">Giá trị (đ/cp)</th><th className="text-right">So với giá</th><th>Đầu vào chính</th></tr></thead>
            <tbody>
              {s.methods.map((m) => {
                const up = m.value ? (m.value / price - 1) * 100 : null;
                return (
                  <tr key={m.key}>
                    <td>
                      <div className="font-medium">{m.name}</div>
                      {showExplain && METHOD_EXPLAIN[m.key] && <div className="text-[11px] text-muted max-w-md whitespace-normal">{METHOD_EXPLAIN[m.key]}</div>}
                    </td>
                    <td className="text-right num font-semibold">{m.value ? fmt(m.value, 0) : <span className="text-muted font-normal">Không áp dụng</span>}</td>
                    <td className={clsx("text-right num", upsideClass(up))}>{up === null ? "–" : fmtPct(up, 1)}</td>
                    <td className="text-xs text-muted whitespace-normal">
                      {Object.entries(m.inputs).map(([k, v]) => `${k}: ${fmtInput(k, v)}`).join(" · ")}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-3">
        {/* Độ nhạy */}
        <Card title="Độ nhạy giá hợp lý" subtitle="Hàng: thay đổi tăng trưởng 5 năm · Cột: thay đổi tỷ lệ chiết khấu (WACC/Ke) · tính trên kịch bản cơ sở" className="xl:col-span-3" padded={false}>
          <div className="overflow-x-auto px-4 pb-4">
            <table className="table-base text-center [&_td]:text-center [&_th]:text-center">
              <thead>
                <tr>
                  <th>g5 ↓ / r →</th>
                  {d.sensitivity.discount_deltas.map((r) => <th key={r}>{r === 0 ? `${fmtPct(baseA.discount_rate * 100, 1, false)}` : `${r > 0 ? "+" : ""}${fmt(r * 100, 0)} đ%`}</th>)}
                </tr>
              </thead>
              <tbody>
                {d.sensitivity.rows.map((row) => (
                  <tr key={row.growth_delta}>
                    <td className="font-medium text-xs">{row.growth_delta === 0 ? fmtPct(baseA.growth_5y * 100, 1, false) : `${row.growth_delta > 0 ? "+" : ""}${fmt(row.growth_delta * 100, 0)} đ%`}</td>
                    {row.values.map((v, i) => {
                      const up = v === null ? null : v / price - 1;
                      const alpha = up === null ? 0 : Math.min(0.75, (Math.abs(up) / maxUpside) * 0.75 + 0.08);
                      const bg = up === null ? "transparent" : up >= 0 ? `rgba(0,200,120,${alpha})` : `rgba(255,69,96,${alpha})`;
                      const isBase = row.growth_delta === 0 && d.sensitivity.discount_deltas[i] === 0;
                      return (
                        <td key={i} className={clsx("num", isBase && "font-bold ring-1 ring-inset ring-brand")} style={{ background: bg }} title={up === null ? "" : `${fmtPct(up * 100, 1)} so với giá hiện tại`}>
                          {v === null ? "–" : fmt(v, 0)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-[11px] text-muted mt-2">Xanh: giá hợp lý cao hơn giá hiện tại; đỏ: thấp hơn. Ô viền là giả định cơ sở. “đ%” = điểm phần trăm.</p>
          </div>
        </Card>

        {/* Form chỉnh giả định */}
        <Card title="Tự chỉnh giả định" subtitle="Để trống = dùng mặc định của hệ thống. Kết quả tính lại trên máy chủ." className="xl:col-span-2" right={custom && <button className="btn-ghost !py-1 text-xs" onClick={reset}><RotateCcw size={12} /> Mặc định</button>}>
          <form onSubmit={submit} className="space-y-2">
            {ASSUMPTION_FIELDS.map((f) => {
              const cur = baseA[f.key];
              return (
                <label key={f.key} className="flex items-center gap-2 text-xs" title={f.hint}>
                  <span className="w-40 text-muted truncate">{f.label}</span>
                  <input type="number" step={f.step} className="input !py-1 !w-28 num" placeholder={f.pct ? fmt(cur * 100, 2) : fmt(cur, 2)} value={form[f.key] ?? ""} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
                  <span className="text-muted w-6">{f.pct ? "%" : "x"}</span>
                </label>
              );
            })}
            {mut.error && <ErrorBox error={mut.error} />}
            <div className="flex gap-2 pt-1">
              <button type="submit" className="btn-primary flex-1" disabled={mut.isPending}>{mut.isPending ? "Đang tính..." : "Tính lại định giá"}</button>
              <button type="button" className="btn-ghost" onClick={reset} disabled={!custom && Object.keys(form).length === 0}>Đặt lại</button>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
}
