"use client";

import { useRef, useState } from "react";
import clsx from "clsx";
import { BadgeCheck, Camera, Save, Trash2 } from "lucide-react";
import type { User } from "@/store/auth";
import { changeEmail, confirmChangeEmail, updateProfile, type OtpInfo } from "@/lib/auth-api";
import { Card, Modal } from "@/components/ui";
import { Avatar, fileToAvatar } from "@/components/account/Avatar";
import { Field, Notice, PasswordInput, errorText } from "@/components/auth/fields";
import { VerifyStep } from "@/components/auth/VerifyStep";

/** Máy chủ trả giờ UTC không kèm múi giờ -> thêm "Z" rồi hiển thị theo giờ thiết bị. */
export function fmtUtc(d: string | null | undefined): string {
  if (!d) return "—";
  const dt = new Date(/[zZ]|[+-]\d\d:\d\d$/.test(d) ? d : `${d}Z`);
  return Number.isNaN(dt.getTime()) ? "—" : dt.toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function ProfileCard({ user }: { user: User }) {
  const file = useRef<HTMLInputElement>(null);
  const [fullName, setFullName] = useState(user.full_name);
  const [phone, setPhone] = useState(user.phone ?? "");
  const [mode, setMode] = useState<"beginner" | "pro">(user.mode === "pro" ? "pro" : "beginner");
  const [riskPct, setRiskPct] = useState(+(user.risk_per_trade * 100).toFixed(2));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setMsg({ kind: "ok", text: ok });
    } catch (ex) {
      setMsg({ kind: "error", text: errorText(ex) });
    } finally {
      setBusy(false);
    }
  };

  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (f) void run(async () => updateProfile({ avatar: await fileToAvatar(f) }), "Đã cập nhật ảnh đại diện.");
  };

  return (
    <Card title="Hồ sơ" subtitle="Thông tin hiển thị và tham số rủi ro mặc định">
      <form className="space-y-3 text-sm" onSubmit={(e) => { e.preventDefault(); void run(() => updateProfile({ full_name: fullName, phone, mode, risk_per_trade: riskPct / 100 }), "Đã lưu hồ sơ."); }}>
        <div className="flex items-center gap-3">
          <Avatar user={user} size={64} />
          <div className="flex flex-wrap gap-2">
            <input ref={file} type="file" accept="image/*" className="hidden" onChange={pick} />
            <button type="button" className="btn-ghost text-xs" disabled={busy} onClick={() => file.current?.click()}><Camera size={14} /> Đổi ảnh</button>
            {user.avatar && <button type="button" className="btn-ghost text-xs" disabled={busy} onClick={() => void run(() => updateProfile({ avatar: "" }), "Đã xóa ảnh đại diện.")}><Trash2 size={14} /> Xóa ảnh</button>}
          </div>
        </div>
        <Field label="Họ và tên"><input className="input" value={fullName} maxLength={120} autoComplete="name" onChange={(e) => setFullName(e.target.value)} /></Field>
        <Field label="Số điện thoại" hint="Có thể dùng để đăng nhập thay cho email. Để trống nếu không muốn lưu.">
          <input className="input" type="tel" inputMode="tel" autoComplete="tel" placeholder="09xxxxxxxx" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </Field>
        <div>
          <div className="mb-1 text-xs text-muted">Chế độ sử dụng</div>
          <div className="flex gap-1">
            {([["beginner", "Người mới"], ["pro", "Chuyên nghiệp"]] as const).map(([k, l]) => (
              <button type="button" key={k} onClick={() => setMode(k)} className={clsx("flex-1 rounded-md px-3 py-2 text-xs", mode === k ? "bg-brand/20 font-semibold text-brand" : "bg-card-2 text-muted hover:text-text")}>{l}</button>
            ))}
          </div>
        </div>
        <Field label="Rủi ro tối đa mỗi lệnh (% tài khoản) · cho phép 0,1–5%" hint="Dùng để tính khối lượng vị thế ở trang Quản trị vốn.">
          <input type="number" className="input num" step={0.1} min={0.1} max={5} value={riskPct} onChange={(e) => setRiskPct(Number(e.target.value))} />
        </Field>
        {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
        <button className="btn-primary" disabled={busy || riskPct <= 0 || riskPct > 5}><Save size={14} /> {busy ? "Đang lưu…" : "Lưu thay đổi"}</button>
      </form>
    </Card>
  );
}

export function EmailCard({ user }: { user: User }) {
  const [open, setOpen] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [password, setPassword] = useState("");
  const [step, setStep] = useState<{ info: OtpInfo; sentAt: number; email: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const close = () => {
    setOpen(false);
    setStep(null);
    setNewEmail("");
    setPassword("");
    setErr(null);
  };

  const request = async () => {
    const r = await changeEmail(newEmail.trim(), password);
    if (r.need_verify) setStep({ info: r, sentAt: Math.floor(Date.now() / 1000), email: r.email });
    else {
      setDone(true);
      close();
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await request();
    } catch (ex) {
      setErr(errorText(ex));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Email đăng nhập" subtitle="Dùng để đăng nhập, nhận mã xác thực và thông báo bảo mật">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <div className="min-w-0">
          <div className="truncate font-medium" title={user.email}>{user.email}</div>
          <div className={clsx("mt-0.5 inline-flex items-center gap-1 text-xs", user.is_verified ? "t-up" : "text-ref")}>
            <BadgeCheck size={13} /> {user.is_verified ? "Đã xác thực" : "Chưa xác thực"}
          </div>
        </div>
        <button className="btn-ghost text-xs" onClick={() => setOpen(true)}>Đổi email</button>
      </div>
      {done && <div className="mt-2"><Notice kind="ok">Đã đổi email đăng nhập.</Notice></div>}
      <Modal open={open} onClose={close} title="Đổi email đăng nhập">
        {step ? (
          <VerifyStep
            email={step.email}
            info={step.info}
            sentAt={step.sentAt}
            submitLabel="Xác nhận email mới"
            onSubmit={async (code) => {
              await confirmChangeEmail(step.email, code);
              setDone(true);
              close();
            }}
            onResend={request}
            onBack={() => setStep(null)}
          />
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <Field label="Email mới"><input className="input" type="email" autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={newEmail} onChange={(e) => setNewEmail(e.target.value)} required autoFocus /></Field>
            {user.has_password && <Field label="Mật khẩu hiện tại"><PasswordInput autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></Field>}
            {user.google_linked && <Notice>Đổi email sẽ hủy liên kết đăng nhập Google hiện tại.</Notice>}
            {err && <Notice kind="error">{err}</Notice>}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-ghost" onClick={close}>Hủy</button>
              <button className="btn-primary" disabled={busy || !newEmail.trim()}>{busy ? "Đang gửi mã…" : "Tiếp tục"}</button>
            </div>
          </form>
        )}
      </Modal>
    </Card>
  );
}
