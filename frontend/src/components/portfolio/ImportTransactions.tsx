"use client";

import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Upload } from "lucide-react";
import { apiUpload } from "@/lib/api";
import { ErrorBox } from "@/components/ui";

const TEMPLATE_COLUMNS = ["ticker", "side", "quantity", "price", "trade_date", "fee", "tax", "note"];
const TEMPLATE_CSV = `${TEMPLATE_COLUMNS.join(",")}\nFPT,buy,100,87400,2026-12-01,0,0,Giao dịch mẫu\nHPG,sell,200,20600,2026-12-10,0,0,\n`;

/** Nhập giao dịch từ CSV/Excel → POST /api/portfolios/{pid}/import (multipart "file"). */
export function ImportTransactions({ pid }: { pid: number }) {
  const qc = useQueryClient();
  const ref = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const mut = useMutation({
    mutationFn: (f: File) => apiUpload<{ imported: number }>(`/api/portfolios/${pid}/import`, f),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["portfolio", pid] });
      qc.invalidateQueries({ queryKey: ["portfolios"] });
      setFile(null);
      if (ref.current) ref.current.value = "";
    },
  });

  const downloadTemplate = () => {
    const blob = new Blob(["\ufeff" + TEMPLATE_CSV], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "mau-giao-dich.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-3">
      <div className="text-xs text-muted">
        Cột bắt buộc: <code>ticker, side, quantity, price, trade_date</code>; tùy chọn: <code>fee, tax, note</code>. <code>side</code> nhận <code>buy/sell</code> (hoặc mua/bán); <code>trade_date</code> dạng YYYY-MM-DD. Dòng lỗi sẽ bị bỏ qua.
      </div>
      <div className="flex flex-wrap gap-1">
        {TEMPLATE_COLUMNS.map((c) => <span key={c} className="pill bg-card-2 font-mono">{c}</span>)}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input ref={ref} type="file" accept=".csv,.xlsx,.xls" className="text-xs" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <button className="btn-primary" disabled={!file || mut.isPending} onClick={() => file && mut.mutate(file)}>
          <Upload size={14} /> {mut.isPending ? "Đang nhập…" : "Nhập giao dịch"}
        </button>
        <button type="button" className="btn-ghost text-xs" onClick={downloadTemplate}>Tải file mẫu CSV</button>
      </div>
      {mut.error && <ErrorBox error={mut.error} />}
      {mut.data && <div className="text-xs t-up">Đã nhập {mut.data.imported} giao dịch.</div>}
    </div>
  );
}
