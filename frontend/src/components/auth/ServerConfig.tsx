"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Server } from "lucide-react";
import { customApiUrl, defaultApiUrl, normalizeApiUrl, probeServer, setApiUrl, useApiUrl } from "@/lib/config";
import { Notice } from "@/components/auth/fields";

/**
 * Ô nhập địa chỉ máy chủ API. Bản cài trên iPhone là trang tĩnh nên phải biết máy chủ ở đâu:
 * mặc định lấy từ lúc build (biến API_URL của kho GitHub), người dùng có thể đổi tại đây.
 */
export function ServerConfig({ onSaved, compact }: { onSaved?: () => void; compact?: boolean }) {
  const current = useApiUrl();
  const qc = useQueryClient();
  const [value, setValue] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const shown = value ?? current ?? "";
  const hasCustom = current !== undefined && !!customApiUrl();
  const fallback = current !== undefined ? defaultApiUrl() : "";

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = normalizeApiUrl(shown);
    if (!url) return setMsg({ kind: "error", text: "Địa chỉ không hợp lệ. Ví dụ: https://stockvision-api.onrender.com" });
    setBusy(true);
    setMsg(null);
    const r = await probeServer(url);
    setBusy(false);
    if (!r.ok) return setMsg({ kind: "error", text: r.reason });
    setApiUrl(url);
    setValue(null);
    qc.clear();
    setMsg({ kind: "ok", text: `Đã kết nối máy chủ (dữ liệu ${r.mode || "?"}${r.ready ? "" : ", đang khởi động phần phân tích"}).` });
    onSaved?.();
  };

  const reset = () => {
    setApiUrl(null);
    setValue(null);
    qc.clear();
    setMsg({ kind: "ok", text: fallback ? `Đã quay về máy chủ mặc định: ${fallback}` : "Đã xóa địa chỉ máy chủ." });
  };

  return (
    <form onSubmit={save} className="space-y-2 text-sm">
      {!compact && (
        <p className="text-xs text-muted">
          Ứng dụng cần một máy chủ StockVision AI để đăng nhập và lấy dữ liệu. Nhập địa chỉ máy chủ của bạn (bắt đầu bằng <code>https://</code>).
        </p>
      )}
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Server size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input className="input pl-8" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="https://ten-may-chu-cua-ban" value={shown} onChange={(e) => setValue(e.target.value)} aria-label="Địa chỉ máy chủ API" />
        </div>
        <button className="btn-primary shrink-0" disabled={busy || !shown.trim()}>{busy ? "Đang thử…" : "Kết nối"}</button>
      </div>
      {current && !msg && (
        <p className="flex items-center gap-1 text-[11px] text-muted">
          <CheckCircle2 size={12} className="t-up" /> Đang dùng: <span className="truncate">{current}</span>
          {hasCustom && <button type="button" className="ml-1 text-brand hover:underline" onClick={reset}>Dùng mặc định</button>}
        </p>
      )}
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
    </form>
  );
}
