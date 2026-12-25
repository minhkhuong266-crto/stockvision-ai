"use client";

import Link from "next/link";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import { ApiError } from "@/lib/api";
import { isTokens, loginGoogle, loginPassword, loginTwoFactor, resendCode, verifyEmail, type LoginResult, type OtpInfo } from "@/lib/auth-api";
import { AuthShell, useAuthConfig } from "@/components/auth/AuthShell";
import { Field, Notice, PasswordInput, errorText } from "@/components/auth/fields";
import { GoogleButton, OrDivider } from "@/components/auth/GoogleButton";
import { VerifyStep } from "@/components/auth/VerifyStep";

type Step = { name: "form" } | { name: "2fa"; challenge: string } | { name: "verify"; email: string; info: OtpInfo; sentAt: number };

/** Chỉ cho quay về đường dẫn nội bộ (chặn chuyển hướng ra trang ngoài qua tham số ?next=). */
const safeNext = (v: string | null) => (v && v.startsWith("/") && !v.startsWith("//") && !v.includes("\\") ? v : "/");
const nowSec = () => Math.floor(Date.now() / 1000);

function LoginForm() {
  const router = useRouter();
  const qc = useQueryClient();
  const next = safeNext(useSearchParams().get("next"));
  const cfg = useAuthConfig();
  const [step, setStep] = useState<Step>({ name: "form" });
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const finish = (r: LoginResult) => {
    if (isTokens(r)) {
      qc.clear();
      router.replace(next);
    } else {
      setCode("");
      setErr(null);
      setBusy(false);
      setStep({ name: "2fa", challenge: r.challenge });
    }
  };

  const fail = (ex: unknown) => {
    if (ex instanceof ApiError && ex.code === "need_verify" && ex.data) {
      setErr(null);
      setStep({ name: "verify", email: String(ex.data.email ?? identifier), info: ex.data as unknown as OtpInfo, sentAt: nowSec() });
    } else setErr(errorText(ex, "Đăng nhập thất bại"));
    setBusy(false);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    loginPassword(identifier.trim(), password, remember).then(finish, fail);
  };

  const submit2fa = (e: React.FormEvent) => {
    e.preventDefault();
    if (step.name !== "2fa") return;
    setBusy(true);
    setErr(null);
    loginTwoFactor(step.challenge, code.trim()).then(finish, fail);
  };

  const fillDemo = (email: string, pw: string) => {
    setIdentifier(email);
    setPassword(pw);
    setErr(null);
  };

  if (step.name === "verify") {
    return (
      <AuthShell title="Xác thực email" subtitle="Tài khoản cần xác thực email trước khi đăng nhập.">
        <VerifyStep
          email={step.email}
          info={step.info}
          sentAt={step.sentAt}
          submitLabel="Xác thực và đăng nhập"
          onSubmit={async (c) => finish(await verifyEmail(step.email, c, remember))}
          onResend={async () => {
            const info = await resendCode(step.email, "verify_email");
            setStep({ name: "verify", email: step.email, info, sentAt: nowSec() });
          }}
          onBack={() => setStep({ name: "form" })}
        />
      </AuthShell>
    );
  }

  if (step.name === "2fa") {
    return (
      <AuthShell title="Xác thực hai lớp" subtitle="Nhập mã 6 số trong ứng dụng xác thực (Google Authenticator, Microsoft Authenticator...).">
        <form onSubmit={submit2fa} className="space-y-3">
          <div className="flex items-center gap-2 rounded-lg bg-card-2 px-3 py-2.5 text-sm"><ShieldCheck size={18} className="text-brand" /> Tài khoản này đã bật bảo vệ hai lớp.</div>
          <input className="input num text-center !text-xl tracking-[0.3em] font-semibold" autoFocus autoComplete="one-time-code" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="••••••" maxLength={12} value={code} onChange={(e) => setCode(e.target.value)} aria-label="Mã xác thực hai lớp hoặc mã dự phòng" />
          <p className="text-[11px] text-muted">Mất điện thoại? Nhập một <b>mã dự phòng</b> (dạng <code>abcde-fghij</code>) thay cho mã 6 số.</p>
          {err && <Notice kind="error">{err}</Notice>}
          <button className="btn-primary w-full !py-2.5" disabled={busy || code.trim().length < 6}>{busy ? "Đang kiểm tra…" : "Xác nhận"}</button>
          <button type="button" className="w-full text-sm text-muted hover:text-text" onClick={() => { setStep({ name: "form" }); setErr(null); }}>Quay lại đăng nhập</button>
        </form>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Đăng nhập"
      subtitle="Chào mừng bạn quay lại."
      footer={cfg.data?.registration_open === false
        ? <>Máy chủ này đang đóng đăng ký tài khoản mới.</>
        : <>Chưa có tài khoản? <Link href="/register" className="font-medium text-brand hover:underline">Đăng ký tại đây</Link></>}
    >
      <form onSubmit={submit} className="space-y-3">
        <Field label="Email hoặc số điện thoại">
          <input className="input" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode="email" placeholder="ban@email.com hoặc 09xxxxxxxx" value={identifier} onChange={(e) => setIdentifier(e.target.value)} required />
        </Field>
        <Field label="Mật khẩu">
          <PasswordInput autoComplete="current-password" placeholder="Mật khẩu" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </Field>
        <div className="flex items-center justify-between text-sm">
          <label className="flex cursor-pointer items-center gap-2 select-none">
            <input type="checkbox" className="h-4 w-4 accent-[var(--brand)]" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Ghi nhớ đăng nhập
          </label>
          <Link href="/forgot-password" className="text-brand hover:underline">Quên mật khẩu?</Link>
        </div>
        {err && <Notice kind="error">{err}</Notice>}
        <button className="btn-primary w-full !py-2.5" disabled={busy || !identifier.trim() || !password}>{busy ? "Đang đăng nhập…" : "Đăng nhập"}</button>
      </form>

      {cfg.data?.google_client_id && (
        <>
          <OrDivider />
          <GoogleButton clientId={cfg.data.google_client_id} onCredential={(cred) => { setBusy(true); setErr(null); loginGoogle(cred, remember).then(finish, fail); }} />
        </>
      )}

      {cfg.data?.test_accounts && (
        <div className="mt-4 rounded-lg border border-dashed border-border px-3 py-2 text-xs text-muted">
          <div className="font-medium text-text">Máy chủ thử nghiệm – tài khoản có sẵn</div>
          <div className="mt-1 flex flex-wrap gap-2">
            <button type="button" className="btn-ghost !py-1 text-xs" onClick={() => fillDemo("demo@stockvision.local", "Demo123!")}>Điền tài khoản nhà đầu tư</button>
            <button type="button" className="btn-ghost !py-1 text-xs" onClick={() => fillDemo("admin@stockvision.local", "Admin123!")}>Điền tài khoản quản trị</button>
          </div>
        </div>
      )}
    </AuthShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
