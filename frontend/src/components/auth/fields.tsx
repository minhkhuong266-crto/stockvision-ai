"use client";

import { useState, useSyncExternalStore, type InputHTMLAttributes, type ReactNode } from "react";
import clsx from "clsx";
import { AlertCircle, CheckCircle2, Eye, EyeOff, Info } from "lucide-react";
import { passwordStrength } from "@/lib/auth-api";

export function Field({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="text-xs text-muted">{label}</span>
      <div className="mt-1">{children}</div>
      {hint && <span className="mt-1 block text-[11px] text-muted">{hint}</span>}
    </label>
  );
}

/** Ô mật khẩu có nút Hiển thị/Ẩn. */
export function PasswordInput({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input {...props} type={show ? "text" : "password"} className={clsx("input pr-11", className)} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
      <button type="button" onClick={() => setShow((s) => !s)} className="absolute inset-y-0 right-0 grid w-11 place-items-center text-muted hover:text-text" aria-label={show ? "Ẩn mật khẩu" : "Hiển thị mật khẩu"} title={show ? "Ẩn mật khẩu" : "Hiển thị mật khẩu"}>
        {show ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
    </div>
  );
}

const STRENGTH_COLORS = ["var(--down)", "var(--down)", "var(--ref)", "var(--blue)", "var(--up)"];

export function StrengthMeter({ password }: { password: string }) {
  if (!password) return <p className="mt-1 text-[11px] text-muted">Tối thiểu 8 ký tự, có cả chữ và số.</p>;
  const s = passwordStrength(password);
  return (
    <div className="mt-1.5">
      <div className="flex gap-1" aria-hidden>
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-1 flex-1 rounded-full" style={{ background: i <= Math.max(s.score, 1) ? STRENGTH_COLORS[s.score] : "var(--border)" }} />
        ))}
      </div>
      <p className="mt-1 text-[11px] text-muted">
        Độ mạnh: <span style={{ color: STRENGTH_COLORS[s.score] }}>{s.label}</span>
        {s.hints.length > 0 && <> · Cần {s.hints.join(", ")}</>}
      </p>
    </div>
  );
}

/** Ô nhập mã 6 số: bàn phím số, iOS tự gợi ý mã từ tin nhắn/email (one-time-code). */
export function CodeInput({ value, onChange, autoFocus, length = 6, placeholder }: { value: string; onChange: (v: string) => void; autoFocus?: boolean; length?: number; placeholder?: string }) {
  return (
    <input
      className="input num text-center !text-xl tracking-[0.5em] font-semibold"
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="[0-9]*"
      maxLength={length}
      autoFocus={autoFocus}
      placeholder={placeholder ?? "•".repeat(length)}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, length))}
      aria-label={`Mã xác thực ${length} số`}
    />
  );
}

export function Notice({ kind = "info", children }: { kind?: "info" | "error" | "ok"; children: ReactNode }) {
  const Icon = kind === "error" ? AlertCircle : kind === "ok" ? CheckCircle2 : Info;
  return (
    <div role={kind === "error" ? "alert" : "status"} className={clsx("flex items-start gap-2 rounded-lg border px-3 py-2 text-sm", kind === "error" && "border-down/40 bg-down/10 text-down", kind === "ok" && "border-up/40 bg-up/10 t-up", kind === "info" && "border-border bg-card-2 text-muted")}>
      <Icon size={16} className="mt-0.5 shrink-0" />
      <div className="min-w-0 break-words">{children}</div>
    </div>
  );
}

export const errorText = (e: unknown, fallback = "Có lỗi xảy ra, vui lòng thử lại") => (e instanceof Error && e.message ? e.message : fallback);

const subscribeClock = (cb: () => void) => {
  const id = window.setInterval(cb, 1000);
  return () => window.clearInterval(id);
};
/** Giây hiện tại (epoch), cập nhật mỗi giây – dùng cho đếm ngược gửi lại mã. */
export const useNowSeconds = () => useSyncExternalStore(subscribeClock, () => Math.floor(Date.now() / 1000), () => 0);

/** Nút "Gửi lại mã" có đếm ngược. `availableAt` là thời điểm (epoch giây) được phép gửi lại. */
export function ResendButton({ availableAt, onResend, busy }: { availableAt: number; onResend: () => void; busy?: boolean }) {
  const now = useNowSeconds();
  const left = now ? Math.max(0, availableAt - now) : 0;
  return (
    <button type="button" className="text-sm text-brand disabled:text-muted disabled:no-underline hover:underline" disabled={busy || left > 0} onClick={onResend}>
      {left > 0 ? `Gửi lại mã sau ${left} giây` : busy ? "Đang gửi…" : "Gửi lại mã"}
    </button>
  );
}
