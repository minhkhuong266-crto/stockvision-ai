"use client";

import { useState } from "react";
import QRCode from "qrcode";
import { Copy, Download, KeyRound, ShieldCheck, ShieldOff } from "lucide-react";
import type { User } from "@/store/auth";
import { changePassword, disable2fa, enable2fa, linkGoogle, newBackupCodes, setup2fa, unlinkGoogle } from "@/lib/auth-api";
import { Card, Modal } from "@/components/ui";
import { CodeInput, Field, Notice, PasswordInput, StrengthMeter, errorText } from "@/components/auth/fields";
import { GoogleButton } from "@/components/auth/GoogleButton";
import { fmtUtc } from "@/components/account/ProfileCards";

/* ------------------------------------------------------------------ mật khẩu */
export function PasswordCard({ user }: { user: User }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const mismatch = confirm.length > 0 && confirm !== next;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (next !== confirm) return setMsg({ kind: "error", text: "Mật khẩu xác nhận không khớp" });
    setBusy(true);
    setMsg(null);
    try {
      const r = await changePassword(current, next);
      setCurrent("");
      setNext("");
      setConfirm("");
      setMsg({ kind: "ok", text: r.revoked ? `Đã đổi mật khẩu và đăng xuất ${r.revoked} thiết bị khác.` : "Đã đổi mật khẩu." });
    } catch (ex) {
      setMsg({ kind: "error", text: errorText(ex) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title={user.has_password ? "Đổi mật khẩu" : "Đặt mật khẩu"} subtitle={user.has_password ? "Sau khi đổi, các thiết bị khác sẽ bị đăng xuất" : "Tài khoản đang chỉ đăng nhập bằng Google – đặt mật khẩu để đăng nhập được cả bằng email"}>
      <form onSubmit={submit} className="space-y-3 text-sm">
        {user.has_password && <Field label="Mật khẩu hiện tại"><PasswordInput autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required /></Field>}
        <Field label="Mật khẩu mới">
          <PasswordInput autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required minLength={8} />
          <StrengthMeter password={next} />
        </Field>
        <Field label="Nhập lại mật khẩu mới" hint={mismatch ? <span className="text-down">Mật khẩu xác nhận không khớp</span> : undefined}>
          <PasswordInput autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
        </Field>
        {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
        <button className="btn-primary" disabled={busy || mismatch || !next}><KeyRound size={14} /> {busy ? "Đang lưu…" : user.has_password ? "Đổi mật khẩu" : "Đặt mật khẩu"}</button>
      </form>
    </Card>
  );
}

/* ------------------------------------------------------------------ xác thực hai lớp */
function BackupCodes({ codes, email }: { codes: string[]; email: string }) {
  const [copied, setCopied] = useState(false);
  const text = `Mã dự phòng StockVision AI – ${email}\nMỗi mã chỉ dùng được một lần.\n\n${codes.join("\n")}\n`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "stockvision-ma-du-phong.txt";
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="space-y-2">
      <Notice>Lưu các mã này ở nơi an toàn. Khi mất điện thoại, mỗi mã cho phép đăng nhập <b>một lần</b>. Mã chỉ hiển thị lúc này.</Notice>
      <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-card-2 p-3 font-mono text-sm">
        {codes.map((c) => <div key={c} className="select-all text-center">{c}</div>)}
      </div>
      <div className="flex gap-2">
        <button type="button" className="btn-ghost flex-1 text-xs" onClick={copy}><Copy size={14} /> {copied ? "Đã sao chép" : "Sao chép"}</button>
        <button type="button" className="btn-ghost flex-1 text-xs" onClick={download}><Download size={14} /> Tải tệp .txt</button>
      </div>
    </div>
  );
}

type Setup = { secret: string; uri: string; qr: string };

export function TwoFactorCard({ user }: { user: User }) {
  const [setup, setSetup] = useState<Setup | null>(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [dialog, setDialog] = useState<"setup" | "disable" | "regen" | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const close = () => {
    setDialog(null);
    setSetup(null);
    setCodes(null);
    setCode("");
    setPassword("");
    setErr(null);
  };

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErr(null);
    try {
      await fn();
    } catch (ex) {
      setErr(errorText(ex));
    } finally {
      setBusy(false);
    }
  };

  const start = () =>
    run(async () => {
      const s = await setup2fa();
      const qr = await QRCode.toDataURL(s.otpauth_uri, { margin: 1, width: 220, errorCorrectionLevel: "M" });
      setSetup({ secret: s.secret, uri: s.otpauth_uri, qr });
      setDialog("setup");
    });

  return (
    <Card title="Xác thực hai lớp (2FA)" subtitle="Thêm mã 6 số từ ứng dụng xác thực mỗi lần đăng nhập">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <div className={user.totp_enabled ? "inline-flex items-center gap-1.5 t-up" : "inline-flex items-center gap-1.5 text-muted"}>
          {user.totp_enabled ? <ShieldCheck size={16} /> : <ShieldOff size={16} />} {user.totp_enabled ? "Đang bật" : "Chưa bật"}
        </div>
        {user.totp_enabled ? (
          <div className="flex gap-2">
            <button className="btn-ghost text-xs" onClick={() => setDialog("regen")}>Tạo lại mã dự phòng</button>
            <button className="btn-ghost text-xs text-down" onClick={() => setDialog("disable")}>Tắt</button>
          </div>
        ) : (
          <button className="btn-primary text-xs" disabled={busy} onClick={start}>{busy ? "Đang chuẩn bị…" : "Bật xác thực hai lớp"}</button>
        )}
      </div>
      {err && !dialog && <div className="mt-2"><Notice kind="error">{err}</Notice></div>}
      <p className="mt-2 text-[11px] text-muted">Dùng Google Authenticator, Microsoft Authenticator, 1Password hoặc ứng dụng Mật khẩu của iPhone.</p>

      <Modal open={dialog === "setup"} onClose={close} title={codes ? "Mã dự phòng" : "Bật xác thực hai lớp"}>
        {codes ? (
          <div className="space-y-3">
            <BackupCodes codes={codes} email={user.email} />
            <button className="btn-primary w-full" onClick={close}>Tôi đã lưu mã</button>
          </div>
        ) : setup && (
          <form className="space-y-3 text-sm" onSubmit={(e) => { e.preventDefault(); void run(async () => setCodes((await enable2fa(code)).backup_codes)); }}>
            <p><b>Bước 1.</b> Quét mã QR bằng ứng dụng xác thực, hoặc nhập khóa bên dưới.</p>
            <div className="flex flex-col items-center gap-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={setup.qr} alt="Mã QR thiết lập xác thực hai lớp" width={200} height={200} className="rounded-lg bg-white p-2" />
              <code className="max-w-full select-all break-all rounded bg-card-2 px-2 py-1 text-xs">{setup.secret.replace(/(.{4})/g, "$1 ").trim()}</code>
              <a href={setup.uri} className="text-xs text-brand hover:underline">Đang dùng điện thoại này? Mở ứng dụng xác thực</a>
            </div>
            <p><b>Bước 2.</b> Nhập mã 6 số ứng dụng đang hiển thị.</p>
            <CodeInput value={code} onChange={setCode} />
            {err && <Notice kind="error">{err}</Notice>}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-ghost" onClick={close}>Hủy</button>
              <button className="btn-primary" disabled={busy || code.length !== 6}>{busy ? "Đang bật…" : "Bật"}</button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={dialog === "disable"} onClose={close} title="Tắt xác thực hai lớp">
        <form className="space-y-3 text-sm" onSubmit={(e) => { e.preventDefault(); void run(async () => { await disable2fa(password, code); close(); }); }}>
          <Notice>Sau khi tắt, tài khoản chỉ còn được bảo vệ bằng mật khẩu.</Notice>
          {user.has_password && <Field label="Mật khẩu"><PasswordInput autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></Field>}
          <Field label="Mã 6 số hoặc mã dự phòng">
            <input className="input num" autoComplete="one-time-code" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={12} value={code} onChange={(e) => setCode(e.target.value)} required />
          </Field>
          {err && <Notice kind="error">{err}</Notice>}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost" onClick={close}>Hủy</button>
            <button className="btn-primary !bg-down !text-white" disabled={busy || code.trim().length < 6}>{busy ? "Đang tắt…" : "Tắt 2FA"}</button>
          </div>
        </form>
      </Modal>

      <Modal open={dialog === "regen"} onClose={close} title="Tạo lại mã dự phòng">
        {codes ? (
          <div className="space-y-3">
            <BackupCodes codes={codes} email={user.email} />
            <button className="btn-primary w-full" onClick={close}>Tôi đã lưu mã</button>
          </div>
        ) : (
          <form className="space-y-3 text-sm" onSubmit={(e) => { e.preventDefault(); void run(async () => setCodes((await newBackupCodes(code)).backup_codes)); }}>
            <p>Bộ mã cũ sẽ hết hiệu lực. Nhập mã 6 số hiện tại trong ứng dụng xác thực để tiếp tục.</p>
            <CodeInput value={code} onChange={setCode} autoFocus />
            {err && <Notice kind="error">{err}</Notice>}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-ghost" onClick={close}>Hủy</button>
              <button className="btn-primary" disabled={busy || code.length !== 6}>{busy ? "Đang tạo…" : "Tạo mã mới"}</button>
            </div>
          </form>
        )}
      </Modal>
    </Card>
  );
}

/* ------------------------------------------------------------------ Google */
export function GoogleCard({ user, clientId }: { user: User; clientId: string | null }) {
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
  return (
    <Card title="Đăng nhập với Google" subtitle="Liên kết tài khoản Google để đăng nhập không cần mật khẩu">
      <div className="space-y-2 text-sm">
        {!clientId ? (
          <Notice>Máy chủ này chưa bật đăng nhập Google (thiếu <code>GOOGLE_CLIENT_ID</code>). Xem hướng dẫn trong <code>docs/tai-khoan.md</code>.</Notice>
        ) : user.google_linked ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="t-up">Đã liên kết</span>
            <button className="btn-ghost text-xs" disabled={busy} onClick={() => void run(unlinkGoogle, "Đã hủy liên kết Google.")}>Hủy liên kết</button>
          </div>
        ) : (
          <GoogleButton clientId={clientId} text="continue_with" onCredential={(c) => void run(() => linkGoogle(c), "Đã liên kết tài khoản Google.")} />
        )}
        {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      </div>
    </Card>
  );
}

export function SecuritySummary({ user }: { user: User }) {
  return (
    <div className="grid grid-cols-2 gap-2 text-xs">
      <div className="rounded-lg bg-card-2 px-3 py-2"><div className="text-muted">Đăng nhập gần nhất</div><div className="font-medium">{fmtUtc(user.last_login_at)}</div></div>
      <div className="rounded-lg bg-card-2 px-3 py-2"><div className="text-muted">Tạo tài khoản</div><div className="font-medium">{fmtUtc(user.created_at)}</div></div>
    </div>
  );
}
