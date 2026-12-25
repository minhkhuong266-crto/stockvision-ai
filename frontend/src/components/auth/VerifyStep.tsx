"use client";

import { useState } from "react";
import { MailCheck } from "lucide-react";
import type { OtpInfo } from "@/lib/auth-api";
import { CodeInput, Notice, ResendButton, errorText } from "@/components/auth/fields";

/**
 * Bước nhập mã 6 số gửi qua email (đăng ký, đăng nhập khi chưa xác thực, đặt lại mật khẩu, đổi email).
 * `info.dev_code` chỉ có trên máy chủ phát triển chưa cấu hình gửi email – hiển thị rõ để thử luồng.
 */
export function VerifyStep({ email, info, sentAt, onSubmit, onResend, onBack, submitLabel = "Xác nhận", children }: {
  email: string;
  info: OtpInfo;
  /** Thời điểm (epoch giây) mã được gửi – tính lúc người dùng bấm nút, dùng cho đếm ngược gửi lại. */
  sentAt: number;
  onSubmit: (code: string) => Promise<void>;
  onResend: () => Promise<void>;
  onBack?: () => void;
  submitLabel?: string;
  /** Trường bổ sung (ví dụ mật khẩu mới) hiển thị giữa ô mã và nút xác nhận. */
  children?: React.ReactNode;
}) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [resent, setResent] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (code.length !== 6) return setErr("Nhập đủ 6 chữ số của mã");
    setBusy(true);
    setErr(null);
    try {
      await onSubmit(code);
    } catch (ex) {
      setErr(errorText(ex));
      setBusy(false);
    }
  };

  const resend = async () => {
    setResending(true);
    setErr(null);
    setResent(false);
    try {
      await onResend();
      setCode("");
      setResent(true);
    } catch (ex) {
      setErr(errorText(ex));
    } finally {
      setResending(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="flex items-start gap-3 rounded-lg bg-card-2 px-3 py-2.5 text-sm">
        <MailCheck size={18} className="mt-0.5 shrink-0 text-brand" />
        <div className="min-w-0">
          {info.email_sent ? "Chúng tôi đã gửi mã 6 số tới" : "Nhập mã 6 số của"} <b className="break-all">{email}</b>.
          <span className="text-muted"> Mã có hiệu lực {Math.round(info.expires_in / 60)} phút.</span>
        </div>
      </div>
      {info.dev_code && (
        <Notice>
          Máy chủ thử nghiệm chưa cấu hình gửi email nên mã được hiển thị tại đây: <b className="num tracking-widest text-text">{info.dev_code}</b>{" "}
          <button type="button" className="text-brand hover:underline" onClick={() => setCode(info.dev_code!)}>Điền mã</button>
        </Notice>
      )}
      {!info.dev_code && !info.email_sent && <Notice>Nếu email này có tài khoản, mã đã được gửi (kiểm tra cả hộp thư rác). Mã vừa gửi trước đó vẫn dùng được.</Notice>}
      <CodeInput value={code} onChange={setCode} autoFocus />
      {children}
      {err && <Notice kind="error">{err}</Notice>}
      {resent && !err && <Notice kind="ok">Đã gửi lại mã mới.</Notice>}
      <button className="btn-primary w-full !py-2.5" disabled={busy || code.length !== 6}>{busy ? "Đang kiểm tra…" : submitLabel}</button>
      <div className="flex items-center justify-between">
        <ResendButton availableAt={sentAt + info.resend_after} onResend={resend} busy={resending} />
        {onBack && <button type="button" className="text-sm text-muted hover:text-text" onClick={onBack}>Quay lại</button>}
      </div>
    </form>
  );
}
