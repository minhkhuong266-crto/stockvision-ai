"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useMounted } from "@/lib/useMounted";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { Database, KeyRound, Moon, RefreshCw, RotateCcw, Save, Shield, Sun, UserCog, Palette, Info, ScrollText, Cpu } from "lucide-react";
import { apiGet, apiPatch, apiPost, apiPut, getData, type Envelope, type Meta } from "@/lib/api";
import { useAuth } from "@/store/auth";
import { Avatar } from "@/components/account/Avatar";
import { fmtUtc } from "@/components/account/ProfileCards";
import { useUI } from "@/store/ui";
import { fmt, fmtDateTime, fmtPct } from "@/lib/format";
import { Card, Badge, DemoBadge, Loading, ErrorBox, PageHeader, Empty, Tabs, Modal, StatTile, DataTable, type Column } from "@/components/ui";
import { LoginPrompt } from "@/components/misc/LoginPrompt";

type LlmStatus = { provider: string; configured: boolean; model: string | null; base_url: string | null; note: string };
type Weights = { market_health: Record<string, number>; rating: Record<string, number> };
type SystemInfo = { app: string; version: string; algo_version: string; data: Meta; freshness: { last_bar_date: string | null; expected_latest: string | null; lag_days: number | null; stale: boolean }; llm: LlmStatus; weights: Weights; default_weights: Weights; fees: { fee_rate: number; sell_tax_rate: number; lot_size: number } };
type AdminUser = { id: number; email: string; phone: string | null; full_name: string; role: string; mode: string; created_at: string; is_active: boolean; is_verified: boolean; plan: string; totp_enabled: boolean; last_login_at: string | null; [k: string]: unknown };
type TempPassword = { temp_password: string; email: string; note: string };
type AuditRow = { id: number; user_id: number | null; action: string; detail: Record<string, unknown> | null; created_at: string; [k: string]: unknown };
type AdminOverview = { users: AdminUser[]; counts: { signals: number; bars: number; news: number; alerts: number }; audit: AuditRow[]; data_source: { provider?: string; mode?: string; seed?: number; synced_at?: string; as_of?: string; description?: string }; llm: LlmStatus; api_cost_note: string };
type RecomputeOut = { seconds: number; stocks: number; sectors: number; as_of: string };
type SyncOut = { sync: Record<string, unknown>; compute: RecomputeOut };

type TabKey = "account" | "ui" | "system" | "admin" | "audit";

const MH_LABELS: Record<string, string> = { trend: "Xu hướng chỉ số", breadth: "Độ rộng thị trường", money_flow: "Dòng tiền", liquidity: "Thanh khoản", sector: "Sức mạnh ngành", risk: "Rủi ro / biến động" };
const RT_LABELS: Record<string, string> = { quality: "Chất lượng doanh nghiệp", growth: "Tăng trưởng", valuation: "Định giá", technical: "Xu hướng kỹ thuật", money_flow: "Sức mạnh dòng tiền", relative_strength: "Sức mạnh tương đối", sector: "Sức mạnh ngành", safety: "An toàn tài chính" };
const ACTION_LABELS: Record<string, string> = {
  login: "Đăng nhập", register: "Đăng ký", set_weights: "Đổi trọng số", admin_user: "Quản trị người dùng", delete_account: "Xóa tài khoản",
  logout: "Đăng xuất", logout_all: "Đăng xuất mọi thiết bị", revoke_session: "Đăng xuất thiết bị", login_locked: "Khóa do nhập sai", refresh_reuse: "Nghi lộ phiên",
  verify_email: "Xác thực email", forgot_password: "Quên mật khẩu", reset_password: "Đặt lại mật khẩu", change_password: "Đổi mật khẩu", change_email: "Đổi email",
  "2fa_enable": "Bật 2FA", "2fa_disable": "Tắt 2FA", "2fa_backup_codes": "Tạo mã dự phòng", google_link: "Liên kết Google", google_unlink: "Hủy liên kết Google",
  admin_reset_password: "Cấp mật khẩu tạm",
};

function sum(o: Record<string, number>) {
  return Object.values(o).reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0);
}

/* ------------------------------------------------------------------ Tài khoản */
function AccountTab() {
  const user = useAuth((s) => s.user);
  const mounted = useMounted();
  if (!mounted) return <Loading rows={3} />;
  if (!user) return <LoginPrompt text="Đăng nhập để xem và chỉnh sửa hồ sơ tài khoản." />;
  return (
    <Card title="Tài khoản" subtitle="Hồ sơ, mật khẩu, xác thực hai lớp, thiết bị đăng nhập, máy chủ và xóa tài khoản nằm ở trang Tài khoản">
      <div className="flex flex-wrap items-center gap-3">
        <Avatar user={user} size={48} />
        <div className="min-w-0 flex-1">
          <div className="font-medium truncate">{user.full_name || user.email}</div>
          <div className="text-xs text-muted truncate">{user.email} · {user.role === "admin" ? "Quản trị viên" : "Nhà đầu tư"} · {user.totp_enabled ? "đã bật 2FA" : "chưa bật 2FA"}</div>
        </div>
        <Link href="/account" className="btn-primary"><UserCog size={14} /> Mở trang Tài khoản</Link>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ Giao diện */
function UITab() {
  const { theme, toggleTheme, mode, setMode } = useUI();
  const mounted = useMounted();
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
      <Card title="Giao diện sáng / tối" subtitle="Mặc định tối; lưu trên trình duyệt này">
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm">Đang dùng: <b>{mounted ? (theme === "dark" ? "Tối" : "Sáng") : "…"}</b></span>
          <button className="btn-ghost" onClick={toggleTheme}>{mounted && theme === "dark" ? <Sun size={14} /> : <Moon size={14} />} Đổi sang {mounted && theme === "dark" ? "sáng" : "tối"}</button>
        </div>
      </Card>
      <Card title="Chế độ hiển thị" subtitle="Ảnh hưởng tới menu và nút giải thích thuật ngữ (?)">
        <div className="flex gap-1">
          {([["beginner", "Người mới"], ["pro", "Chuyên nghiệp"]] as const).map(([k, l]) => (
            <button key={k} onClick={() => setMode(k)} className={clsx("px-3 py-1.5 rounded-md text-xs flex-1", mounted && mode === k ? "bg-brand/20 text-brand font-semibold" : "bg-card-2 text-muted hover:text-text")}>{l}</button>
          ))}
        </div>
        <p className="text-[11px] text-muted mt-2">Thiết lập này lưu trên trình duyệt; để lưu theo tài khoản, chỉnh ở tab Tài khoản.</p>
      </Card>
      <Card title="Ngôn ngữ" subtitle="Toàn bộ giao diện và câu trả lời AI">
        <div className="text-sm">Tiếng Việt <Badge color="var(--up)">mặc định</Badge></div>
        <p className="text-[11px] text-muted mt-2">Chưa hỗ trợ ngôn ngữ khác – cần bổ sung tệp dịch (i18n) ở frontend.</p>
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ Hệ thống */
function SystemTab({ sys }: { sys: ReturnType<typeof useQuery<Envelope<SystemInfo>>> }) {
  const d = sys.data?.data;
  if (sys.isLoading) return <Card><Loading rows={6} /></Card>;
  if (sys.error) return <ErrorBox error={sys.error} />;
  if (!d) return <Empty />;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        <StatTile label="Ứng dụng" value={<span className="text-base">{d.app}</span>} sub={`Phiên bản ${d.version}`} />
        <StatTile label="Phiên bản thuật toán" value={<span className="text-base">{d.algo_version}</span>} sub="Dùng để kiểm chứng tín hiệu" />
        <StatTile label="Nguồn dữ liệu" value={<span className="text-base">{d.data.source} · {d.data.mode}</span>} sub={`Đến phiên ${d.data.as_of ?? "–"}`} />
        <StatTile label="Độ tươi dữ liệu" value={<span className={clsx("text-base", d.freshness.stale ? "t-down" : "t-up")}>{d.freshness.stale ? `Trễ ${d.freshness.lag_days ?? "?"} ngày` : "Cập nhật"}</span>} sub={`Phiên cuối ${d.freshness.last_bar_date ?? "–"} · kỳ vọng ${d.freshness.expected_latest ?? "–"}`} />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card title={<span className="inline-flex items-center gap-1.5"><Database size={14} className="text-blue" /> Dữ liệu</span>}>
          <p className="text-sm text-muted">{d.data.description}</p>
          <div className="text-xs text-muted mt-2">Nạp lúc: {fmtDateTime(d.data.loaded_at)}</div>
          {d.data.is_demo && <p className="text-xs mt-2">Để dùng dữ liệu thật: cấu hình nhà cung cấp trong <code>backend/.env</code> và xem <code>docs/ket-noi-du-lieu-thuc.md</code>.</p>}
          {d.data.error && <p className="text-xs mt-2 t-down"><b>Lỗi nguồn:</b> {d.data.error}</p>}
        </Card>
        <Card title={<span className="inline-flex items-center gap-1.5"><Cpu size={14} className="text-brand" /> Mô hình ngôn ngữ</span>}>
          <div className="text-sm space-y-1">
            <div className="flex justify-between"><span className="text-muted">Nhà cung cấp</span><span>{d.llm.provider === "none" ? "Chưa cấu hình" : d.llm.provider}</span></div>
            <div className="flex justify-between"><span className="text-muted">Mô hình</span><span>{d.llm.model ?? "–"}</span></div>
            <div className="flex justify-between"><span className="text-muted">Trạng thái</span><Badge color={d.llm.configured ? "var(--up)" : "var(--ref)"}>{d.llm.configured ? "Đã cấu hình" : "Dự phòng quy tắc"}</Badge></div>
          </div>
          <p className="text-xs text-muted mt-2">{d.llm.note}</p>
        </Card>
        <Card title="Phí & lô giao dịch mặc định">
          <div className="text-sm space-y-1">
            <div className="flex justify-between"><span className="text-muted">Phí giao dịch</span><span className="num">{fmtPct(d.fees.fee_rate * 100, 2, false)}</span></div>
            <div className="flex justify-between"><span className="text-muted">Thuế bán</span><span className="num">{fmtPct(d.fees.sell_tax_rate * 100, 2, false)}</span></div>
            <div className="flex justify-between"><span className="text-muted">Lô giao dịch</span><span className="num">{fmt(d.fees.lot_size)} cp</span></div>
          </div>
        </Card>
      </div>
      <Card title="Trọng số đang áp dụng" subtitle="Chỉ đọc – quản trị viên chỉnh ở tab Quản trị">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
          <div>
            <div className="text-xs text-muted mb-1">Market Health Score (tổng {sum(d.weights.market_health)})</div>
            {Object.entries(d.weights.market_health).map(([k, v]) => <div key={k} className="flex justify-between py-0.5 border-b border-border/50"><span>{MH_LABELS[k] ?? k}</span><span className="num">{v}%</span></div>)}
          </div>
          <div>
            <div className="text-xs text-muted mb-1">StockVision Rating (tổng {sum(d.weights.rating)})</div>
            {Object.entries(d.weights.rating).map(([k, v]) => <div key={k} className="flex justify-between py-0.5 border-b border-border/50"><span>{RT_LABELS[k] ?? k}</span><span className="num">{v} điểm</span></div>)}
          </div>
        </div>
      </Card>
      <Card title={<span className="inline-flex items-center gap-1.5"><Info size={14} className="text-muted" /> Tài liệu hướng dẫn</span>} subtitle="Các tệp trong thư mục docs/ của dự án">
        <ul className="text-sm space-y-1 list-disc pl-5">
          <li><code>docs/frontend-conventions.md</code> – quy ước giao diện</li>
          <li><code>docs/ket-noi-du-lieu-thuc.md</code> – kết nối nguồn dữ liệu thật</li>
          <li><code>docs/chi-phi-van-hanh.md</code> – chi phí vận hành, LLM</li>
          <li><code>docs/api-samples/INDEX.md</code> – mẫu phản hồi API</li>
          <li><code>PROGRESS.md</code> – tiến độ và tính năng chưa khả dụng</li>
        </ul>
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ Quản trị */
function WeightsEditor({ title, labels, value, defaults, unit, onChange }: { title: string; labels: Record<string, string>; value: Record<string, number>; defaults: Record<string, number>; unit: string; onChange: (v: Record<string, number>) => void }) {
  const total = sum(value);
  const ok = Math.abs(total - 100) < 0.01;
  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <div className="text-xs text-muted">{title}</div>
        <div className="flex items-center gap-2">
          <span className={clsx("text-xs num font-semibold", ok ? "t-up" : "t-down")}>Tổng {fmt(total, 1)}/100</span>
          <button type="button" className="btn-ghost !py-0.5 text-xs" onClick={() => onChange({ ...defaults })} title="Về mặc định"><RotateCcw size={12} /> Mặc định</button>
        </div>
      </div>
      <div className="space-y-1">
        {Object.keys(defaults).map((k) => (
          <label key={k} className="flex items-center gap-2 text-sm">
            <span className="w-44 text-muted truncate" title={labels[k] ?? k}>{labels[k] ?? k}</span>
            <input type="range" min={0} max={50} step={1} value={value[k] ?? 0} onChange={(e) => onChange({ ...value, [k]: Number(e.target.value) })} className="flex-1 accent-[var(--brand)]" />
            <input type="number" min={0} max={100} step={1} value={value[k] ?? 0} onChange={(e) => onChange({ ...value, [k]: Number(e.target.value) })} className="input !w-16 !py-0.5 num text-right" />
            <span className="text-xs text-muted w-8">{unit}</span>
          </label>
        ))}
      </div>
      {!ok && <div className="text-[11px] t-down mt-1">Tổng phải bằng 100 để lưu.</div>}
    </div>
  );
}

function AdminTab({ sys }: { sys: ReturnType<typeof useQuery<Envelope<SystemInfo>>> }) {
  const token = useAuth((s) => s.token);
  const qc = useQueryClient();
  const ov = useQuery({ queryKey: ["admin-overview", token], queryFn: () => getData<AdminOverview>("/api/admin/overview"), enabled: !!token });
  const [mh, setMh] = useState<Record<string, number> | null>(null);
  const [rt, setRt] = useState<Record<string, number> | null>(null);
  const [lastOp, setLastOp] = useState<string | null>(null);

  const d = sys.data?.data;
  if (d && mh === null) setMh({ ...d.weights.market_health });
  if (d && rt === null) setRt({ ...d.weights.rating });

  const invalidateAll = () => {
    qc.invalidateQueries({ queryKey: ["system"] });
    qc.invalidateQueries({ queryKey: ["system-full"] });
    qc.invalidateQueries({ queryKey: ["admin-overview"] });
    qc.invalidateQueries({ queryKey: ["health"] });
    qc.invalidateQueries({ queryKey: ["indices"] });
  };

  const saveW = useMutation({
    mutationFn: (w: Weights) => apiPut<Envelope<Weights>>("/api/admin/weights", w),
    onSuccess: (env) => {
      setMh({ ...env.data.market_health });
      setRt({ ...env.data.rating });
      setLastOp("Đã lưu trọng số và tính toán lại điểm số.");
      invalidateAll();
    },
  });
  const recompute = useMutation({
    mutationFn: () => apiPost<Envelope<RecomputeOut>>("/api/admin/recompute"),
    onSuccess: (env) => {
      setLastOp(`Tính toán lại xong trong ${fmt(env.data.seconds, 1)} giây: ${env.data.stocks} mã, ${env.data.sectors} ngành, đến phiên ${env.data.as_of}.`);
      invalidateAll();
    },
  });
  const sync = useMutation({
    mutationFn: (full: boolean) => apiPost<Envelope<SyncOut>>(`/api/admin/sync?full=${full}`),
    onSuccess: (env) => {
      const s = env.data.sync ?? {};
      const summary = Object.entries(s).map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`).join(" · ");
      setLastOp(`Đồng bộ xong${summary ? ` (${summary})` : ""}; tính toán lại ${fmt(env.data.compute?.seconds ?? null, 1)} giây.`);
      invalidateAll();
    },
  });
  const patchUser = useMutation({
    mutationFn: ({ uid, role, is_active, plan }: { uid: number; role?: string; is_active?: boolean; plan?: string }) => {
      const qs = new URLSearchParams();
      if (role) qs.set("role", role);
      if (plan) qs.set("plan", plan);
      if (is_active !== undefined) qs.set("is_active", String(is_active));
      return apiPatch<{ ok: boolean }>(`/api/admin/users/${uid}?${qs.toString()}`, {});
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin-overview"] }),
  });
  const [temp, setTemp] = useState<TempPassword | null>(null);
  const resetPw = useMutation({
    mutationFn: (uid: number) => apiPost<TempPassword>(`/api/admin/users/${uid}/reset-password`),
    onSuccess: (r) => {
      setTemp(r);
      qc.invalidateQueries({ queryKey: ["admin-overview"] });
    },
  });

  const busy = saveW.isPending || recompute.isPending || sync.isPending;
  const mhOk = mh ? Math.abs(sum(mh) - 100) < 0.01 : false;
  const rtOk = rt ? Math.abs(sum(rt) - 100) < 0.01 : false;

  const userCols: Column<AdminUser>[] = [
    { key: "id", label: "#", align: "right" },
    { key: "email", label: "Email", render: (u) => <span title={u.is_verified ? "Email đã xác thực" : "Email chưa xác thực"}>{u.email} {u.is_verified ? <span className="t-up">✓</span> : <span className="text-ref">(chưa xác thực)</span>}</span> },
    { key: "full_name", label: "Họ tên" },
    { key: "phone", label: "Điện thoại", render: (u) => u.phone ?? "–" },
    { key: "totp_enabled", label: "2FA", render: (u) => (u.totp_enabled ? "Bật" : "–"), sortValue: (u) => (u.totp_enabled ? 1 : 0) },
    { key: "last_login_at", label: "Đăng nhập gần nhất", render: (u) => (u.last_login_at ? fmtUtc(u.last_login_at) : "Chưa") },
    { key: "created_at", label: "Tạo lúc", render: (u) => fmtUtc(u.created_at) },
    {
      key: "plan", label: "Gói", render: (u) => (
        <select className="input !w-auto !py-0.5 text-xs" value={u.plan} disabled={patchUser.isPending} onChange={(e) => patchUser.mutate({ uid: u.id, plan: e.target.value })}>
          <option value="free">Miễn phí</option>
          <option value="pro">Pro</option>
        </select>
      ),
    },
    {
      key: "role", label: "Vai trò", render: (u) => (
        <select className="input !w-auto !py-0.5 text-xs" value={u.role} disabled={patchUser.isPending} onChange={(e) => patchUser.mutate({ uid: u.id, role: e.target.value })}>
          <option value="user">Nhà đầu tư</option>
          <option value="admin">Quản trị</option>
        </select>
      ),
    },
    {
      key: "is_active", label: "Trạng thái", render: (u) => (
        <button className={clsx("pill", u.is_active ? "bg-up/15 text-up" : "bg-down/15 text-down")} disabled={patchUser.isPending} onClick={() => patchUser.mutate({ uid: u.id, is_active: !u.is_active })} title="Bấm để đổi trạng thái">
          {u.is_active ? "Hoạt động" : "Đã khóa"}
        </button>
      ), sortValue: (u) => (u.is_active ? 1 : 0),
    },
    {
      key: "tools", label: "Mật khẩu", render: (u) => (
        <button className="btn-ghost !py-0.5 text-xs" disabled={resetPw.isPending} onClick={() => resetPw.mutate(u.id)} title="Tạo mật khẩu tạm và đăng xuất mọi thiết bị của người dùng này"><KeyRound size={12} /> Cấp tạm</button>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      {ov.isLoading && <Card><Loading rows={4} /></Card>}
      {ov.error && <ErrorBox error={ov.error} />}
      {ov.data && (
        <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-2">
          <StatTile label="Người dùng" value={fmt(ov.data.users.length)} />
          <StatTile label="Tín hiệu" value={fmt(ov.data.counts.signals)} />
          <StatTile label="Nến giá" value={fmt(ov.data.counts.bars)} />
          <StatTile label="Tin tức" value={fmt(ov.data.counts.news)} />
          <StatTile label="Sự kiện cảnh báo" value={fmt(ov.data.counts.alerts)} />
          <StatTile label="Nguồn dữ liệu" value={<span className="text-base">{ov.data.data_source.provider ?? "–"} · {ov.data.data_source.mode ?? "–"}</span>} sub={ov.data.data_source.synced_at ? `Đồng bộ ${fmtDateTime(ov.data.data_source.synced_at)}${ov.data.data_source.seed !== undefined ? ` · seed ${ov.data.data_source.seed}` : ""}` : undefined} />
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Card className="xl:col-span-2" title="Trọng số thuật toán" subtitle="Thay đổi sẽ ghi nhật ký kiểm toán và tính toán lại toàn bộ điểm số">
          {(!mh || !rt || !d) && <Loading rows={6} />}
          {mh && rt && d && (
            <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (mhOk && rtOk) saveW.mutate({ market_health: mh, rating: rt }); }}>
              <WeightsEditor title="Market Health Score – 6 thành phần (%)" labels={MH_LABELS} value={mh} defaults={d.default_weights.market_health} unit="%" onChange={setMh} />
              <WeightsEditor title="StockVision Rating – 8 tiêu chí (điểm tối đa)" labels={RT_LABELS} value={rt} defaults={d.default_weights.rating} unit="đ" onChange={setRt} />
              <div className="flex flex-wrap gap-2 items-center">
                <button type="submit" className="btn-primary" disabled={busy || !mhOk || !rtOk}><Save size={14} /> {saveW.isPending ? "Đang lưu…" : "Lưu & tính lại"}</button>
                <button type="button" className="btn-ghost" disabled={busy} onClick={() => { setMh({ ...d.default_weights.market_health }); setRt({ ...d.default_weights.rating }); saveW.mutate({ market_health: d.default_weights.market_health, rating: d.default_weights.rating }); }}><RotateCcw size={14} /> Khôi phục mặc định & lưu</button>
              </div>
              {saveW.error && <ErrorBox error={saveW.error} />}
            </form>
          )}
        </Card>

        <div className="space-y-4">
          <Card title="Tác vụ hệ thống" subtitle="Chạy trực tiếp trên máy chủ; có thể mất vài chục giây">
            <div className="space-y-2">
              <button className="btn-ghost w-full justify-start" disabled={busy} onClick={() => recompute.mutate()}><RefreshCw size={14} className={clsx(recompute.isPending && "animate-spin")} /> Tính toán lại toàn bộ điểm số & tín hiệu</button>
              <button className="btn-ghost w-full justify-start" disabled={busy} onClick={() => sync.mutate(false)}><Database size={14} className={clsx(sync.isPending && "animate-pulse")} /> Đồng bộ dữ liệu (tăng dần) rồi tính lại</button>
              <button className="btn-ghost w-full justify-start" disabled={busy} onClick={() => sync.mutate(true)}><Database size={14} /> Đồng bộ lại toàn bộ (full)</button>
            </div>
            {lastOp && <div className="mt-3 rounded-lg bg-up/10 border border-up/30 text-xs px-3 py-2">{lastOp}</div>}
            {recompute.error && <div className="mt-2"><ErrorBox error={recompute.error} /></div>}
            {sync.error && <div className="mt-2"><ErrorBox error={sync.error} /></div>}
          </Card>
          {ov.data && (
            <Card title="LLM & chi phí">
              <div className="text-sm flex justify-between"><span className="text-muted">Nhà cung cấp</span><span>{ov.data.llm.provider === "none" ? "Chưa cấu hình" : ov.data.llm.provider}{ov.data.llm.model ? ` · ${ov.data.llm.model}` : ""}</span></div>
              <p className="text-xs text-muted mt-2">{ov.data.api_cost_note}</p>
            </Card>
          )}
        </div>
      </div>

      {ov.data && (
        <Card title="Người dùng" subtitle="Đổi vai trò, gói, khóa/mở tài khoản hoặc cấp mật khẩu tạm – mọi thao tác được ghi nhật ký">
          <DataTable rows={ov.data.users} columns={userCols} rowKey={(u) => String(u.id)} defaultSort="id" defaultDesc={false} compact />
          {patchUser.error && <div className="mt-2"><ErrorBox error={patchUser.error} /></div>}
          {resetPw.error && <div className="mt-2"><ErrorBox error={resetPw.error} /></div>}
          <Modal open={!!temp} onClose={() => setTemp(null)} title="Mật khẩu tạm">
            {temp && (
              <div className="space-y-3 text-sm">
                <p>Mật khẩu tạm của <b className="break-all">{temp.email}</b> (chỉ hiển thị một lần):</p>
                <code className="block select-all rounded-lg bg-card-2 px-3 py-2 text-center text-base">{temp.temp_password}</code>
                <p className="text-xs text-muted">{temp.note} Mọi thiết bị của người dùng này đã bị đăng xuất.</p>
                <div className="flex justify-end"><button className="btn-primary" onClick={() => setTemp(null)}>Đã ghi lại</button></div>
              </div>
            )}
          </Modal>
        </Card>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ Nhật ký kiểm toán */
function AuditTab() {
  const token = useAuth((s) => s.token);
  const ov = useQuery({ queryKey: ["admin-overview", token], queryFn: () => getData<AdminOverview>("/api/admin/overview"), enabled: !!token });
  const userMap = useMemo(() => new Map((ov.data?.users ?? []).map((u) => [u.id, u.email])), [ov.data]);
  const cols: Column<AuditRow>[] = [
    { key: "id", label: "#", align: "right" },
    { key: "created_at", label: "Thời điểm", render: (r) => fmtDateTime(r.created_at) },
    { key: "user_id", label: "Người dùng", render: (r) => (r.user_id === null ? "–" : userMap.get(r.user_id) ?? `#${r.user_id}`) },
    { key: "action", label: "Hành động", render: (r) => <Badge color="var(--blue)">{ACTION_LABELS[r.action] ?? r.action}</Badge> },
    { key: "detail", label: "Chi tiết", render: (r) => <span className="text-xs text-muted font-mono break-all whitespace-normal">{r.detail && Object.keys(r.detail).length ? JSON.stringify(r.detail) : "–"}</span> },
  ];
  return (
    <Card title={<span className="inline-flex items-center gap-1.5"><ScrollText size={14} className="text-muted" /> Nhật ký kiểm toán</span>} subtitle="50 bản ghi gần nhất (đăng nhập, đổi trọng số, quản trị người dùng, xóa tài khoản) · lấy từ /api/admin/overview">
      {ov.isLoading && <Loading rows={6} />}
      {ov.error && <ErrorBox error={ov.error} />}
      {ov.data && (ov.data.audit.length === 0 ? <Empty text="Chưa có bản ghi" /> : <DataTable rows={ov.data.audit} columns={cols} rowKey={(r) => String(r.id)} defaultSort="id" compact pageSize={25} />)}
    </Card>
  );
}

/* ------------------------------------------------------------------ Trang */
export default function SettingsPage() {
  const user = useAuth((s) => s.user);
  const [rawTab, setTab] = useState<TabKey>("account");
  const mounted = useMounted();
  // Khóa riêng ("system-full") vì AppShell dùng ["system"] với hình dạng dữ liệu khác (chỉ `data`), tránh ghi đè cache.
  const sys = useQuery({ queryKey: ["system-full"], queryFn: () => apiGet<Envelope<SystemInfo>>("/api/system"), staleTime: 300_000 });
  const isAdmin = mounted && user?.role === "admin";
  const meta = sys.data?.meta;

  const tabs: { key: TabKey; label: React.ReactNode }[] = [
    { key: "account", label: <span className="inline-flex items-center gap-1.5"><UserCog size={14} /> Tài khoản</span> },
    { key: "ui", label: <span className="inline-flex items-center gap-1.5"><Palette size={14} /> Giao diện</span> },
    { key: "system", label: <span className="inline-flex items-center gap-1.5"><Info size={14} /> Hệ thống</span> },
    ...(isAdmin ? [{ key: "admin" as const, label: <span className="inline-flex items-center gap-1.5"><Shield size={14} /> Quản trị</span> }, { key: "audit" as const, label: <span className="inline-flex items-center gap-1.5"><ScrollText size={14} /> Nhật ký kiểm toán</span> }] : []),
  ];

  // Người không phải admin không thể ở tab quản trị: suy ra tab hiệu lực thay vì đặt lại state trong effect
  const tab: TabKey = !isAdmin && (rawTab === "admin" || rawTab === "audit") ? "account" : rawTab;

  return (
    <div className="space-y-4">
      <PageHeader title="Cài đặt" desc="Tài khoản, giao diện, thông tin hệ thống và quản trị thuật toán." right={<DemoBadge isDemo={meta?.is_demo} asOf={meta?.as_of} />} />
      <Tabs tabs={tabs} value={tab} onChange={setTab} />
      {tab === "account" && <AccountTab />}
      {tab === "ui" && <UITab />}
      {tab === "system" && <SystemTab sys={sys} />}
      {tab === "admin" && isAdmin && <AdminTab sys={sys} />}
      {tab === "audit" && isAdmin && <AuditTab />}
    </div>
  );
}
