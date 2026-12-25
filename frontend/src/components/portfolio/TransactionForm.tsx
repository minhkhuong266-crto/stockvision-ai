"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiPost } from "@/lib/api";
import { fmt, fmtPct } from "@/lib/format";
import { ErrorBox } from "@/components/ui";
import { TX_SIDE_LABELS, type FeesInfo, type TxSide } from "./types";

const SIDES = Object.keys(TX_SIDE_LABELS) as TxSide[];
const today = () => new Date().toISOString().slice(0, 10);

/**
 * Form thêm giao dịch → POST /api/portfolios/{pid}/transactions (schema TxIn: ticker, side, quantity, price, trade_date, fee, tax, note).
 * Quy ước backend (analysis/portfolio.py::build_positions):
 *  - deposit/withdraw: tiền = quantity × price → gửi quantity=1, price=số tiền; ticker tự = CASH.
 *  - dividend_cash: quantity = số cổ phiếu, price = tiền/cp.
 *  - dividend_stock: quantity = số cổ phiếu nhận thêm.
 *  - split: price = tỷ lệ nhân số lượng (vd 1.1 = thưởng 10%).
 *  - fee/tax = 0 → backend tự tính theo fee_rate / sell_tax_rate.
 */
export function TransactionForm({ pid, fees, onDone }: { pid: number; fees?: FeesInfo; onDone?: () => void }) {
  const qc = useQueryClient();
  const [side, setSide] = useState<TxSide>("buy");
  const [ticker, setTicker] = useState("");
  const [qty, setQty] = useState("");
  const [price, setPrice] = useState("");
  const [amount, setAmount] = useState("");
  const [ratio, setRatio] = useState("1.1");
  const [fee, setFee] = useState("");
  const [tax, setTax] = useState("");
  const [date, setDate] = useState(today());
  const [note, setNote] = useState("");
  const [ok, setOk] = useState<string | null>(null);

  const isCash = side === "deposit" || side === "withdraw";
  const isTrade = side === "buy" || side === "sell";

  const mut = useMutation({
    mutationFn: () => {
      const body = {
        ticker: isCash ? "CASH" : ticker.trim().toUpperCase(),
        side,
        quantity: isCash ? 1 : side === "split" ? 1 : Number(qty),
        price: isCash ? Number(amount) : side === "split" ? Number(ratio) : side === "dividend_stock" ? 0 : Number(price),
        trade_date: date,
        fee: isTrade && fee ? Number(fee) : 0,
        tax: side === "sell" && tax ? Number(tax) : 0,
        note,
      };
      return apiPost<{ ok: boolean }>(`/api/portfolios/${pid}/transactions`, body);
    },
    onSuccess: () => {
      setOk(`Đã thêm giao dịch ${TX_SIDE_LABELS[side].toLowerCase()}${isCash ? "" : ` ${ticker.toUpperCase()}`}.`);
      setQty(""); setPrice(""); setAmount(""); setFee(""); setTax(""); setNote("");
      qc.invalidateQueries({ queryKey: ["portfolio", pid] });
      qc.invalidateQueries({ queryKey: ["portfolios"] });
      onDone?.();
    },
  });

  const gross = isTrade && qty && price ? Number(qty) * Number(price) : null;
  const autoFee = gross !== null && fees ? gross * fees.fee_rate : null;
  const autoTax = gross !== null && fees && side === "sell" ? gross * fees.sell_tax_rate : null;

  const valid = isCash ? Number(amount) > 0 : side === "split" ? ticker && Number(ratio) > 0 : side === "dividend_stock" ? ticker && Number(qty) > 0 : ticker && Number(qty) > 0 && Number(price) >= 0;

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => { e.preventDefault(); setOk(null); mut.mutate(); }}
    >
      <div className="flex flex-wrap gap-1">
        {SIDES.map((s) => (
          <button type="button" key={s} onClick={() => { setSide(s); setOk(null); }} className={`px-2.5 py-1 rounded-md text-xs ${side === s ? "bg-brand/20 text-brand font-semibold" : "text-muted hover:bg-card-2"}`}>{TX_SIDE_LABELS[s]}</button>
        ))}
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        {!isCash && (
          <label className="text-xs text-muted">Mã cổ phiếu
            <input className="input mt-1 uppercase" value={ticker} onChange={(e) => setTicker(e.target.value.toUpperCase())} placeholder="FPT" required />
          </label>
        )}
        {isCash && (
          <label className="text-xs text-muted">Số tiền (đồng)
            <input className="input mt-1" type="number" min={0} step={1000} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="100000000" required />
          </label>
        )}
        {(isTrade || side === "dividend_cash" || side === "dividend_stock") && (
          <label className="text-xs text-muted">{side === "dividend_stock" ? "Số cp nhận thêm" : side === "dividend_cash" ? "Số cp hưởng quyền" : "Khối lượng"}
            <input className="input mt-1" type="number" min={0} step={fees?.lot_size ?? 100} value={qty} onChange={(e) => setQty(e.target.value)} placeholder={String(fees?.lot_size ?? 100)} required />
          </label>
        )}
        {(isTrade || side === "dividend_cash") && (
          <label className="text-xs text-muted">{side === "dividend_cash" ? "Tiền/cp (đồng)" : "Giá (đồng)"}
            <input className="input mt-1" type="number" min={0} step={side === "dividend_cash" ? 100 : 50} value={price} onChange={(e) => setPrice(e.target.value)} placeholder={side === "dividend_cash" ? "1500" : "25000"} required />
          </label>
        )}
        {side === "split" && (
          <label className="text-xs text-muted">Tỷ lệ nhân số lượng
            <input className="input mt-1" type="number" min={0} step={0.01} value={ratio} onChange={(e) => setRatio(e.target.value)} required />
            <span className="block text-[11px] mt-0.5">Vd 1,1 = thưởng 10%; 2 = tách 1:2</span>
          </label>
        )}
        <label className="text-xs text-muted">Ngày giao dịch
          <input className="input mt-1" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </label>
        {isTrade && (
          <label className="text-xs text-muted">Phí (đồng) – trống = tự tính
            <input className="input mt-1" type="number" min={0} value={fee} onChange={(e) => setFee(e.target.value)} placeholder={autoFee !== null ? fmt(autoFee) : fees ? `${fmtPct(fees.fee_rate * 100, 2, false)}` : "tự tính"} />
          </label>
        )}
        {side === "sell" && (
          <label className="text-xs text-muted">Thuế bán (đồng) – trống = tự tính
            <input className="input mt-1" type="number" min={0} value={tax} onChange={(e) => setTax(e.target.value)} placeholder={autoTax !== null ? fmt(autoTax) : fees ? `${fmtPct(fees.sell_tax_rate * 100, 2, false)}` : "tự tính"} />
          </label>
        )}
        <label className="text-xs text-muted col-span-2">Ghi chú
          <input className="input mt-1" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Lý do mua/bán, chiến lược…" />
        </label>
      </div>
      {gross !== null && fees && (
        <div className="text-xs text-muted num">
          Giá trị {fmt(gross)} đ · Phí {fee ? fmt(Number(fee)) : `${fmt(autoFee)} (${fmtPct(fees.fee_rate * 100, 2, false)})`} đ
          {side === "sell" && <> · Thuế {tax ? fmt(Number(tax)) : `${fmt(autoTax)} (${fmtPct(fees.sell_tax_rate * 100, 2, false)})`} đ</>}
        </div>
      )}
      {mut.error && <ErrorBox error={mut.error} />}
      {ok && <div className="text-xs t-up">{ok}</div>}
      <button className="btn-primary" disabled={!valid || mut.isPending}>{mut.isPending ? "Đang lưu…" : "Thêm giao dịch"}</button>
    </form>
  );
}
