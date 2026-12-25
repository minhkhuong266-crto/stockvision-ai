"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { MonitorSmartphone, Server, ShieldCheck, Smartphone, UserRound, Wallet } from "lucide-react";
import { fetchMe } from "@/lib/auth-api";
import { useAuth } from "@/store/auth";
import { useMounted } from "@/lib/useMounted";
import { Card, ErrorBox, Loading, PageHeader, Tabs } from "@/components/ui";
import { LoginPrompt } from "@/components/misc/LoginPrompt";
import { useAuthConfig } from "@/components/auth/AuthShell";
import { ServerConfig } from "@/components/auth/ServerConfig";
import { Avatar } from "@/components/account/Avatar";
import { EmailCard, ProfileCard } from "@/components/account/ProfileCards";
import { GoogleCard, PasswordCard, SecuritySummary, TwoFactorCard } from "@/components/account/SecurityCards";
import { DangerCard, PlanCard, SessionsCard, SignOutCard } from "@/components/account/SessionCards";

type TabKey = "profile" | "security" | "devices" | "plan";

export default function AccountPage() {
  const token = useAuth((s) => s.token);
  // Hồ sơ lấy từ kho trạng thái: mọi thao tác (lưu hồ sơ, bật 2FA, đổi email...) đều cập nhật vào đây nên giao diện đổi ngay.
  const user = useAuth((s) => s.user);
  const mounted = useMounted();
  const cfg = useAuthConfig();
  const [tab, setTab] = useState<TabKey>("profile");
  // Làm mới từ máy chủ mỗi lần mở trang (xác thực email, 2FA có thể vừa đổi ở thiết bị khác)
  const me = useQuery({ queryKey: ["me", token], queryFn: fetchMe, enabled: mounted && !!token });

  if (!mounted) return <Loading rows={5} />;
  if (!token) return <div className="mx-auto max-w-xl"><LoginPrompt text="Đăng nhập để quản lý hồ sơ, bảo mật và thiết bị của tài khoản." /></div>;
  if (!user) return me.error ? <ErrorBox error={me.error} /> : <Loading rows={5} />;

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <PageHeader title="Tài khoản" desc="Hồ sơ, bảo mật, thiết bị đăng nhập và gói dịch vụ" />
      <div className="card flex items-center gap-3 p-4">
        <Avatar user={user} size={56} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-base font-semibold">{user.full_name || "Chưa đặt tên"}</div>
          <div className="truncate text-xs text-muted">{user.email}{user.phone ? ` · ${user.phone}` : ""}</div>
          <div className="mt-1 flex flex-wrap gap-1.5 text-[11px]">
            <span className="pill bg-card-2 text-muted">{user.role === "admin" ? "Quản trị viên" : "Nhà đầu tư"}</span>
            <span className="pill bg-brand/15 text-brand">{user.plan === "pro" ? "Gói Pro" : "Gói Miễn phí"}</span>
            {user.totp_enabled && <span className="pill bg-up/15 t-up"><ShieldCheck size={11} /> 2FA</span>}
            {!user.is_verified && <span className="pill bg-ref/15 text-ref">Email chưa xác thực</span>}
          </div>
        </div>
      </div>

      <Tabs<TabKey>
        value={tab}
        onChange={setTab}
        tabs={[
          { key: "profile", label: <span className="inline-flex items-center gap-1.5"><UserRound size={14} /> Hồ sơ</span> },
          { key: "security", label: <span className="inline-flex items-center gap-1.5"><ShieldCheck size={14} /> Bảo mật</span> },
          { key: "devices", label: <span className="inline-flex items-center gap-1.5"><MonitorSmartphone size={14} /> Thiết bị</span> },
          { key: "plan", label: <span className="inline-flex items-center gap-1.5"><Wallet size={14} /> Gói & ứng dụng</span> },
        ]}
      />

      {tab === "profile" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <ProfileCard key={user.id} user={user} />
          <div className="space-y-4">
            <EmailCard user={user} />
            <Card title="Hoạt động"><SecuritySummary user={user} /></Card>
          </div>
        </div>
      )}

      {tab === "security" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <PasswordCard user={user} />
          <div className="space-y-4">
            <TwoFactorCard user={user} />
            <GoogleCard user={user} clientId={cfg.data?.google_client_id ?? null} />
          </div>
        </div>
      )}

      {tab === "devices" && (
        <div className="space-y-4">
          <SessionsCard />
          <SignOutCard />
        </div>
      )}

      {tab === "plan" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="space-y-4">
            <PlanCard user={user} />
            <Card title="Cài ứng dụng lên điện thoại" subtitle="Dùng như một ứng dụng thật: toàn màn hình, có biểu tượng trên màn hình chính">
              <Link href="/install" className="btn-ghost"><Smartphone size={14} /> Xem hướng dẫn cài đặt</Link>
            </Card>
          </div>
          <div className="space-y-4">
            <Card title={<span className="inline-flex items-center gap-1.5"><Server size={14} /> Máy chủ</span>} subtitle="Nơi lưu tài khoản và cung cấp dữ liệu cho ứng dụng">
              <ServerConfig compact />
              <p className="mt-2 text-[11px] text-muted">Đổi máy chủ sẽ cần đăng nhập lại bằng tài khoản của máy chủ đó.</p>
            </Card>
            <DangerCard user={user} />
          </div>
        </div>
      )}
    </div>
  );
}
