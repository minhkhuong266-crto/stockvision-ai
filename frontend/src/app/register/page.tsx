"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { isTokens, loginGoogle, register, resendCode, verifyEmail, type LoginResult, type OtpInfo } from "@/lib/auth-api";
import { AuthShell, useAuthConfig } from "@/components/auth/AuthShell";
import { Field, Notice, PasswordInput, StrengthMeter, errorText } from "@/components/auth/fields";
import { GoogleButton, OrDivider } from "@/components/auth/GoogleButton";
import { VerifyStep } from "@/components/auth/VerifyStep";

type Step = { name: "form" } | { name: "verify"; email: string; info: OtpInfo; sentAt: number };
const nowSec = () => Math.floor(Date.now() / 1000);

export default function RegisterPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const cfg = useAuthConfig();
  const [step, setStep] = useState<Step>({ name: "form" });
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const done = (r: LoginResult) => {
    if (isTokens(r)) {
      qc.clear();
      router.replace("/");
    } else router.replace("/login"); // tài khoản bật 2FA (hiếm khi xảy ra ở bước đăng ký): quay về đăng nhập
  };

  const mismatch = confirm.length > 0 && confirm !== password;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirm) return setErr("Mật khẩu xác nhận không khớp");
    if (!agree) return setErr("Bạn cần đồng ý với Điều khoản sử dụng và Chính sách bảo mật");
    setBusy(true);
    setErr(null);
    try {
      const r = await register({ email: email.trim(), password, full_name: fullName.trim(), phone: phone.trim() || undefined, accept_terms: true });
      if (r.need_verify) setStep({ name: "verify", email: r.email, info: r, sentAt: nowSec() });
      else done(r);
    } catch (ex) {
      setErr(errorText(ex, "Đăng ký thất bại"));
    } finally {
      setBusy(false);
    }
  };

  if (step.name === "verify") {
    return (
      <AuthShell title="Xác thực email" subtitle="Bước cuối để kích hoạt tài khoản.">
        <VerifyStep
          email={step.email}
          info={step.info}
          sentAt={step.sentAt}
          submitLabel="Kích hoạt tài khoản"
          onSubmit={async (c) => done(await verifyEmail(step.email, c))}
          onResend={async () => {
            const info = await resendCode(step.email, "verify_email");
            setStep({ name: "verify", email: step.email, info, sentAt: nowSec() });
          }}
          onBack={() => setStep({ name: "form" })}
        />
      </AuthShell>
    );
  }

  if (cfg.data?.registration_open === false) {
    return (
      <AuthShell title="Đăng ký đang đóng" subtitle="Máy chủ này hiện không nhận tài khoản mới." footer={<>Đã có tài khoản? <Link href="/login" className="font-medium text-brand hover:underline">Đăng nhập</Link></>}>
        <Notice kind="info">Chủ máy chủ đã tắt việc tạo tài khoản mới. Tài khoản đã có vẫn đăng nhập và dùng bình thường.</Notice>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Tạo tài khoản" subtitle="Miễn phí. Chỉ mất một phút." footer={<>Đã có tài khoản? <Link href="/login" className="font-medium text-brand hover:underline">Đăng nhập</Link></>}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Họ và tên">
          <input className="input" autoComplete="name" placeholder="Nguyễn Văn A" maxLength={120} value={fullName} onChange={(e) => setFullName(e.target.value)} required />
        </Field>
        <Field label="Email">
          <input className="input" type="email" autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="ban@email.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </Field>
        <Field label="Số điện thoại (không bắt buộc)" hint="Dùng để đăng nhập thay cho email. Chưa hỗ trợ gửi mã qua SMS.">
          <input className="input" type="tel" inputMode="tel" autoComplete="tel" placeholder="09xxxxxxxx" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </Field>
        <Field label="Mật khẩu">
          <PasswordInput autoComplete="new-password" placeholder="Tối thiểu 8 ký tự, có chữ và số" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} />
          <StrengthMeter password={password} />
        </Field>
        <Field label="Xác nhận mật khẩu" hint={mismatch ? <span className="text-down">Mật khẩu xác nhận không khớp</span> : undefined}>
          <PasswordInput autoComplete="new-password" placeholder="Nhập lại mật khẩu" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
        </Field>
        <label className="flex cursor-pointer items-start gap-2 text-sm select-none">
          <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--brand)]" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
          <span>
            Tôi đồng ý với <Link href="/terms" target="_blank" className="text-brand hover:underline">Điều khoản sử dụng</Link> và{" "}
            <Link href="/privacy" target="_blank" className="text-brand hover:underline">Chính sách bảo mật</Link>.
          </span>
        </label>
        {err && <Notice kind="error">{err}</Notice>}
        <button className="btn-primary w-full !py-2.5" disabled={busy || !agree || mismatch || !email || !password}>{busy ? "Đang tạo tài khoản…" : "Tiếp tục"}</button>
      </form>

      {cfg.data?.google_client_id && (
        <>
          <OrDivider />
          <GoogleButton clientId={cfg.data.google_client_id} text="signup_with" onCredential={(cred) => { setBusy(true); setErr(null); loginGoogle(cred).then(done, (ex) => { setErr(errorText(ex)); setBusy(false); }); }} />
          <p className="mt-2 text-center text-[11px] text-muted">Đăng ký với Google đồng nghĩa bạn đồng ý với Điều khoản và Chính sách bảo mật.</p>
        </>
      )}
    </AuthShell>
  );
}
