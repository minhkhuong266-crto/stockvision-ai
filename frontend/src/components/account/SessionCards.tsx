"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Laptop, LogOut, Smartphone, Trash2 } from "lucide-react";
import type { User } from "@/store/auth";
import { deleteAccount, listSessions, logoutOthers, revokeSession, signOut, type SessionRow } from "@/lib/auth-api";
import { Card, ErrorBox, Loading, Modal } from "@/components/ui";
import { Field, Notice, PasswordInput, errorText } from "@/components/auth/fields";
import { fmtUtc } from "@/components/account/ProfileCards";

const METHOD: Record<string, string> = { password: "Mật khẩu", google: "Google", otp: "Mã email" };

function DeviceIcon({ s }: { s: SessionRow }) {
  return /iPhone|iPad|Android/.test(s.device) ? <Smartphone size={18} /> : <Laptop size={18} />;
}

/** Danh sách thiết bị đang đăng nhập, cho phép đăng xuất từ xa từng thiết bị. */
export function SessionsCard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["auth-sessions"], queryFn: listSessions });
  const refresh = () => qc.invalidateQueries({ queryKey: ["auth-sessions"] });
  const revoke = useMutation({ mutationFn: revokeSession, onSuccess: refresh });
  const others = useMutation({ mutationFn: logoutOthers, onSuccess: refresh });
  const rows = q.data?.sessions ?? [];

  return (
    <Card title="Thiết bị đang đăng nhập" subtitle="Thấy thiết bị lạ? Đăng xuất thiết bị đó rồi đổi mật khẩu ngay."
      right={rows.length > 1 ? <button className="btn-ghost text-xs" disabled={others.isPending} onClick={() => others.mutate()}>{others.isPending ? "Đang đăng xuất…" : "Đăng xuất thiết bị khác"}</button> : undefined}>
      {q.isLoading && <Loading rows={2} />}
      {q.error && <ErrorBox error={q.error} />}
      <ul className="divide-y divide-border/60">
        {rows.map((s) => (
          <li key={s.id} className="flex items-center gap-3 py-2.5 text-sm">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-card-2 text-muted"><DeviceIcon s={s} /></span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 font-medium">
                <span className="truncate">{s.device}</span>
                {s.current && <span className="pill bg-brand/15 text-brand">Thiết bị này</span>}
              </div>
              <div className="text-[11px] text-muted">{METHOD[s.method] ?? s.method} · IP {s.ip || "?"} · hoạt động {fmtUtc(s.last_used_at)} · đăng nhập {fmtUtc(s.created_at)}</div>
            </div>
            {!s.current && <button className="btn-ghost !px-2 text-xs" disabled={revoke.isPending} onClick={() => revoke.mutate(s.id)} title="Đăng xuất thiết bị này"><LogOut size={14} /> <span className="hidden sm:inline">Đăng xuất</span></button>}
          </li>
        ))}
      </ul>
      {(revoke.error || others.error) && <div className="mt-2"><ErrorBox error={revoke.error || others.error} /></div>}
      {others.data && <div className="mt-2"><Notice kind="ok">Đã đăng xuất {others.data.revoked} thiết bị khác.</Notice></div>}
    </Card>
  );
}

export function PlanCard({ user }: { user: User }) {
  const pro = user.plan === "pro";
  return (
    <Card title="Gói dịch vụ" subtitle="Quyền sử dụng tính năng theo tài khoản">
      <div className="flex items-center justify-between gap-3 text-sm">
        <div>
          <div className="text-lg font-bold">{pro ? "Pro" : "Miễn phí"}</div>
          <div className="text-xs text-muted">{pro ? `Hiệu lực đến ${user.plan_expires_at ? fmtUtc(user.plan_expires_at) : "khi quản trị viên thay đổi"}` : "Đang dùng đầy đủ tính năng hiện có của ứng dụng."}</div>
        </div>
        <span className="pill" style={{ background: "color-mix(in oklab, var(--brand) 15%, transparent)", color: "var(--brand)" }}>{pro ? "PRO" : "FREE"}</span>
      </div>
      <p className="mt-2 text-[11px] text-muted">Ứng dụng chưa có cổng thanh toán. Gói Pro hiện do quản trị viên gán thủ công (Cài đặt → Quản trị); việc giới hạn tính năng theo gói chưa được áp dụng.</p>
    </Card>
  );
}

export function SignOutCard() {
  const router = useRouter();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const out = async () => {
    setBusy(true);
    await signOut();
    qc.clear();
    router.replace("/login");
  };
  return (
    <Card title="Đăng xuất" subtitle="Thoát tài khoản trên thiết bị này">
      <button className="btn-ghost" disabled={busy} onClick={out}><LogOut size={14} /> {busy ? "Đang đăng xuất…" : "Đăng xuất"}</button>
    </Card>
  );
}

export function DangerCard({ user }: { user: User }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await deleteAccount(password, confirm);
      qc.clear();
      router.replace("/login");
    } catch (ex) {
      setErr(errorText(ex));
      setBusy(false);
    }
  };

  return (
    <Card title="Xóa tài khoản" subtitle="Xóa vĩnh viễn tài khoản cùng danh mục, nhật ký, cảnh báo, hội thoại và giao dịch ảo">
      <button className="btn-ghost border-down/50 text-down hover:bg-down/10" onClick={() => setOpen(true)}><Trash2 size={14} /> Xóa tài khoản</button>
      <Modal open={open} onClose={() => setOpen(false)} title="Xác nhận xóa tài khoản">
        <form onSubmit={submit} className="space-y-3 text-sm">
          <p>Tài khoản <b className="break-all">{user.email}</b> và mọi dữ liệu cá nhân sẽ bị xóa vĩnh viễn, <b>không thể hoàn tác</b>.</p>
          {user.has_password ? (
            <Field label="Nhập mật khẩu để xác nhận"><PasswordInput autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></Field>
          ) : (
            <Field label="Gõ XOA để xác nhận"><input className="input" autoCapitalize="characters" value={confirm} onChange={(e) => setConfirm(e.target.value)} required /></Field>
          )}
          {err && <Notice kind="error">{err}</Notice>}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost" onClick={() => setOpen(false)}>Hủy</button>
            <button className="btn-primary !bg-down !text-white" disabled={busy || (user.has_password ? !password : !confirm)}>{busy ? "Đang xóa…" : "Xóa vĩnh viễn"}</button>
          </div>
        </form>
      </Modal>
    </Card>
  );
}
