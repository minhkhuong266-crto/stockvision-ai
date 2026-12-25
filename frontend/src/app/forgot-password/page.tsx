"use client";

import Link from "next/link";
import { useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { forgotPassword, resetPassword, type OtpInfo } from "@/lib/auth-api";
import { AuthShell, useAuthConfig } from "@/components/auth/AuthShell";
import { Field, Notice, PasswordInput, StrengthMeter, errorText } from "@/components/auth/fields";
import { VerifyStep } from "@/components/auth/VerifyStep";

type Step = { name: "email" } | { name: "reset"; email: string; info: OtpInfo; sentAt: number } | { name: "done" };
const nowSec = () => Math.floor(Date.now() / 1000);

export default function ForgotPasswordPage() {
  const cfg = useAuthConfig();
  const [step, setStep] = useState<Step>({ name: "email" });
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const addr = email.trim().toLowerCase();
      const info = await forgotPassword(addr);
      setStep({ name: "reset", email: addr, info, sentAt: nowSec() });
    } catch (ex) {
      setErr(errorText(ex));
    } finally {
      setBusy(false);
    }
  };

  if (step.name === "done") {
    return (
      <AuthShell title="Đã đặt lại mật khẩu">
        <div className="space-y-4 text-center">
          <CheckCircle2 size={44} className="mx-auto t-up" />
          <p className="text-sm">Mật khẩu mới đã có hiệu lực. Mọi thiết bị đang đăng nhập đã bị đăng xuất để bảo vệ tài khoản.</p>
          <Link href="/login" className="btn-primary w-full !py-2.5">Đăng nhập</Link>
        </div>
      </AuthShell>
    );
  }

  if (step.name === "reset") {
    return (
      <AuthShell title="Đặt lại mật khẩu" subtitle="Nhập mã đã gửi tới email và mật khẩu mới.">
        <VerifyStep
          email={step.email}
          info={step.info}
          sentAt={step.sentAt}
          submitLabel="Đặt lại mật khẩu"
          onSubmit={async (code) => {
            if (password.length < 8) throw new Error("Mật khẩu mới tối thiểu 8 ký tự, có cả chữ và số");
            await resetPassword(step.email, code, password);
            setStep({ name: "done" });
          }}
          onResend={async () => {
            const info = await forgotPassword(step.email);
            setStep({ name: "reset", email: step.email, info, sentAt: nowSec() });
          }}
          onBack={() => setStep({ name: "email" })}
        >
          <Field label="Mật khẩu mới">
            <PasswordInput autoComplete="new-password" placeholder="Tối thiểu 8 ký tự, có chữ và số" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} />
            <StrengthMeter password={password} />
          </Field>
        </VerifyStep>
      </AuthShell>
    );
  }

  const unavailable = cfg.data && !cfg.data.password_reset;
  return (
    <AuthShell title="Quên mật khẩu" subtitle="Nhập email đã đăng ký, chúng tôi sẽ gửi mã để đặt lại mật khẩu." footer={<Link href="/login" className="text-brand hover:underline">Quay lại đăng nhập</Link>}>
      {unavailable ? (
        <Notice>
          Máy chủ này chưa cấu hình gửi email nên chưa thể tự đặt lại mật khẩu. Hãy liên hệ quản trị viên để được cấp mật khẩu tạm (Cài đặt → Quản trị → Người dùng).
        </Notice>
      ) : (
        <form onSubmit={send} className="space-y-3">
          <Field label="Email">
            <input className="input" type="email" autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="ban@email.com" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
          </Field>
          {err && <Notice kind="error">{err}</Notice>}
          <button className="btn-primary w-full !py-2.5" disabled={busy || !email.trim()}>{busy ? "Đang gửi…" : "Gửi mã đặt lại"}</button>
        </form>
      )}
    </AuthShell>
  );
}
