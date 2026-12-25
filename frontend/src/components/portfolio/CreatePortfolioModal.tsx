"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiPost } from "@/lib/api";
import { ErrorBox, Modal } from "@/components/ui";

/** Tạo danh mục mới → POST /api/portfolios (PortfolioIn: name, kind, cash, margin_debt). */
export function CreatePortfolioModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: number) => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [kind, setKind] = useState("real");
  const [cash, setCash] = useState("");
  const [margin, setMargin] = useState("");
  const mut = useMutation({
    mutationFn: () => apiPost<{ id: number }>("/api/portfolios", { name: name.trim(), kind, cash: Number(cash) || 0, margin_debt: Number(margin) || 0 }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["portfolios"] });
      setName(""); setCash(""); setMargin("");
      onCreated(r.id);
      onClose();
    },
  });
  return (
    <Modal open={open} onClose={onClose} title="Tạo danh mục mới">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); mut.mutate(); }}>
        <label className="text-xs text-muted block">Tên danh mục
          <input className="input mt-1" value={name} onChange={(e) => setName(e.target.value)} placeholder="Danh mục dài hạn" required />
        </label>
        <label className="text-xs text-muted block">Loại
          <select className="input mt-1" value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="real">Thực tế</option>
            <option value="watch">Theo dõi / mô phỏng</option>
          </select>
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs text-muted block">Tiền nạp ban đầu (đồng)
            <input className="input mt-1" type="number" min={0} step={1000000} value={cash} onChange={(e) => setCash(e.target.value)} placeholder="0" />
          </label>
          <label className="text-xs text-muted block">Dư nợ margin (đồng)
            <input className="input mt-1" type="number" min={0} step={1000000} value={margin} onChange={(e) => setMargin(e.target.value)} placeholder="0" />
          </label>
        </div>
        {mut.error && <ErrorBox error={mut.error} />}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Hủy</button>
          <button className="btn-primary" disabled={!name.trim() || mut.isPending}>{mut.isPending ? "Đang tạo…" : "Tạo danh mục"}</button>
        </div>
      </form>
    </Modal>
  );
}
