"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, Briefcase, ChevronLeft, ChevronRight, GraduationCap, LogIn, LogOut, Menu, Moon, Search, Settings, Smartphone, Sun, UserRound, X } from "lucide-react";
import { NAV } from "@/lib/nav";
import { BARE_ROUTES, cleanPath, stockHref } from "@/lib/routes";
import { useApiUrl, withBase } from "@/lib/config";
import { useUI } from "@/store/ui";
import { useAuth } from "@/store/auth";
import { getData } from "@/lib/api";
import { signOut } from "@/lib/auth-api";
import { DemoBadge } from "@/components/ui";
import { useMounted } from "@/lib/useMounted";
import { Avatar } from "@/components/account/Avatar";
import { AuthShell } from "@/components/auth/AuthShell";
import { InstallBanner, OfflineBar, PwaRegister } from "@/components/pwa/InstallBanner";

type SysInfo = { app: string; version: string; data: { is_demo: boolean; as_of: string | null; mode: string }; freshness: { stale: boolean; lag_days: number | null } };

const isActive = (href: string, path: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));

export function AppShell({ children }: { children: React.ReactNode }) {
  const path = cleanPath(usePathname());
  const api = useApiUrl();
  const bare = BARE_ROUTES.includes(path);

  if (bare) {
    return (
      <>
        <PwaRegister />
        {children}
      </>
    );
  }
  // Bản tĩnh (GitHub Pages) chưa biết máy chủ ở đâu: hỏi địa chỉ trước khi vào ứng dụng.
  if (api === "") {
    return (
      <>
        <PwaRegister />
        <AuthShell title="Kết nối máy chủ">{null}</AuthShell>
      </>
    );
  }
  return <Shell path={path}>{children}</Shell>;
}

function Shell({ path, children }: { path: string; children: React.ReactNode }) {
  const { collapsed, toggleCollapsed, theme, toggleTheme, mode, setMode } = useUI();
  const { user, token } = useAuth();
  const mounted = useMounted();
  const [drawer, setDrawer] = useState(false);
  const sys = useQuery({ queryKey: ["system"], queryFn: () => getData<SysInfo>("/api/system"), staleTime: 300_000 });
  const alerts = useQuery({ queryKey: ["alerts-unread", token], queryFn: () => getData<{ unread: number }>("/api/alerts"), enabled: !!token, refetchInterval: 120_000 });
  const items = mode === "beginner" ? NAV.filter((n) => n.beginner) : NAV;
  const loginHref = path === "/" ? "/login" : `/login?next=${encodeURIComponent(path)}`;

  return (
    <div className="flex min-h-[100dvh]">
      <PwaRegister />
      {/* Sidebar (máy tính) */}
      <aside className={clsx("hidden md:flex flex-col bg-nav border-r border-border sticky top-0 h-screen transition-all", collapsed ? "w-16" : "w-60")}>
        <div className="flex items-center gap-2 px-3 h-14 border-b border-border">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={withBase("/icons/icon-192.png")} alt="" width={32} height={32} className="rounded-lg" />
          {!collapsed && (
            <div className="leading-tight">
              <div className="font-bold text-sm">StockVision AI</div>
              <div className="text-[10px] text-muted">Nhìn thấy cơ hội · Làm chủ quyết định</div>
            </div>
          )}
        </div>
        <nav className="flex-1 overflow-y-auto py-2">
          {items.map((n) => {
            const Icon = n.icon;
            return (
              <Link key={n.href} href={n.href} title={`${n.label} – ${n.desc}`} className={clsx("flex items-center gap-3 mx-2 px-2.5 py-2 rounded-lg text-sm mb-0.5 transition-colors", isActive(n.href, path) ? "bg-brand/15 text-brand font-semibold" : "text-muted hover:text-text hover:bg-card-2")}>
                <Icon size={18} className="shrink-0" />
                {!collapsed && <span className="truncate">{n.label}</span>}
              </Link>
            );
          })}
        </nav>
        <button onClick={toggleCollapsed} className="h-10 border-t border-border text-muted hover:text-text grid place-items-center" aria-label={collapsed ? "Mở rộng menu" : "Thu gọn menu"}>
          {collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
        </button>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Topbar: chừa phần tai thỏ / thanh trạng thái khi chạy toàn màn hình trên iPhone */}
        <header className="sticky top-0 z-40 bg-nav/90 backdrop-blur border-b border-border safe-top">
          <div className="h-14 flex items-center gap-2 px-3 md:px-4 safe-x">
            <Link href="/" className="md:hidden shrink-0" aria-label="Trang tổng quan">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={withBase("/icons/icon-192.png")} alt="" width={30} height={30} className="rounded-lg" />
            </Link>
            <TickerSearch className="min-w-0 flex-1" />
            <div className="ml-auto flex shrink-0 items-center gap-1.5 md:gap-2">
              {mounted && sys.data && <DemoBadge compact isDemo={sys.data.data.is_demo} asOf={sys.data.data.as_of} />}
              {mounted && sys.data?.freshness.stale && <span className="pill bg-down/15 text-down whitespace-nowrap max-md:!hidden">Dữ liệu trễ {sys.data.freshness.lag_days} ngày</span>}
              <button className="btn-ghost !px-2 max-sm:!hidden" title={mode === "beginner" ? "Đang ở chế độ Người mới (menu rút gọn, có giải thích thuật ngữ). Bấm để chuyển Chuyên nghiệp." : "Đang ở chế độ Chuyên nghiệp (đầy đủ 20 mục). Bấm để chuyển Người mới."} onClick={() => setMode(mode === "beginner" ? "pro" : "beginner")}>
                {mode === "beginner" ? <GraduationCap size={16} /> : <Briefcase size={16} />}
                <span className="hidden lg:inline text-xs">{mode === "beginner" ? "Người mới" : "Chuyên nghiệp"}</span>
              </button>
              <button className="btn-ghost !px-2 max-sm:!hidden" onClick={toggleTheme} title="Đổi giao diện sáng/tối">
                {mounted && theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
              </button>
              <Link href="/alerts" className="btn-ghost !px-2 relative" title="Cảnh báo" aria-label="Cảnh báo">
                <Bell size={16} />
                {mounted && !!alerts.data?.unread && <span className="absolute -top-1 -right-1 h-4 min-w-4 px-1 rounded-full bg-down text-white text-[10px] grid place-items-center">{alerts.data.unread}</span>}
              </Link>
              {mounted && user ? <UserMenu /> : <Link href={loginHref} className="btn-primary !px-2.5"><LogIn size={16} /><span className="hidden sm:inline">Đăng nhập</span></Link>}
            </div>
          </div>
          <OfflineBar />
        </header>

        <main className="flex-1 p-3 md:p-5 max-w-[1600px] w-full mx-auto pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-5 safe-x">{children}</main>

        {/* Thanh dưới (điện thoại): 4 mục chính + nút mở toàn bộ menu */}
        <div className="md:hidden fixed bottom-0 inset-x-0 z-40">
          <InstallBanner />
          <nav className="bg-nav border-t border-border grid grid-cols-5 safe-bottom" aria-label="Điều hướng chính">
            {NAV.filter((n) => n.mobile).slice(0, 4).map((n) => {
              const Icon = n.icon;
              return (
                <Link key={n.href} href={n.href} className={clsx("flex flex-col items-center justify-center gap-0.5 py-2 text-[11px]", isActive(n.href, path) ? "text-brand" : "text-muted")}>
                  <Icon size={20} />
                  {n.label}
                </Link>
              );
            })}
            <button onClick={() => setDrawer(true)} className={clsx("flex flex-col items-center justify-center gap-0.5 py-2 text-[11px]", drawer ? "text-brand" : "text-muted")} aria-haspopup="dialog" aria-expanded={drawer}>
              <Menu size={20} />
              Thêm
            </button>
          </nav>
        </div>
        <div className="hidden md:block fixed bottom-4 right-4 z-40 w-96 max-w-[calc(100vw-2rem)]"><InstallBanner /></div>
      </div>

      {drawer && <MobileDrawer path={path} onClose={() => setDrawer(false)} />}
    </div>
  );
}

/** Ngăn kéo toàn màn hình trên điện thoại: đủ 20 màn hình + tài khoản, giao diện, chế độ. */
function MobileDrawer({ path, onClose }: { path: string; onClose: () => void }) {
  const { theme, toggleTheme, mode, setMode } = useUI();
  const user = useAuth((s) => s.user);
  const qc = useQueryClient();
  const out = async () => {
    onClose();
    await signOut();
    qc.clear();
  };
  return (
    <div className="md:hidden fixed inset-0 z-50 flex flex-col bg-bg" role="dialog" aria-modal="true" aria-label="Tất cả tính năng">
      <div className="safe-top border-b border-border bg-nav">
        <div className="flex h-14 items-center justify-between px-4">
          <span className="font-semibold">Tất cả tính năng</span>
          <button onClick={onClose} className="btn-ghost !px-2" aria-label="Đóng menu"><X size={18} /></button>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-3 safe-bottom">
        {user ? (
          <Link href="/account" onClick={onClose} className="card mb-3 flex items-center gap-3 p-3">
            <Avatar user={user} size={44} />
            <div className="min-w-0 flex-1">
              <div className="truncate font-medium">{user.full_name || user.email}</div>
              <div className="truncate text-xs text-muted">{user.email}</div>
            </div>
            <ChevronRight size={16} className="text-muted" />
          </Link>
        ) : (
          <div className="card mb-3 flex items-center gap-2 p-3">
            <Link href="/login" onClick={onClose} className="btn-primary flex-1"><LogIn size={16} /> Đăng nhập</Link>
            <Link href="/register" onClick={onClose} className="btn-ghost flex-1">Tạo tài khoản</Link>
          </div>
        )}
        <div className="grid grid-cols-3 gap-2">
          {NAV.map((n) => {
            const Icon = n.icon;
            return (
              <Link key={n.href} href={n.href} onClick={onClose} className={clsx("card flex flex-col items-center gap-1.5 px-1 py-3 text-center text-xs", isActive(n.href, path) ? "border-brand/60 text-brand" : "text-text")}>
                <Icon size={22} className={isActive(n.href, path) ? "" : "text-muted"} />
                {n.label}
              </Link>
            );
          })}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
          <button className="btn-ghost !py-2.5" onClick={toggleTheme}>{theme === "dark" ? <Sun size={16} /> : <Moon size={16} />} Giao diện {theme === "dark" ? "sáng" : "tối"}</button>
          <button className="btn-ghost !py-2.5" onClick={() => setMode(mode === "beginner" ? "pro" : "beginner")}>{mode === "beginner" ? <Briefcase size={16} /> : <GraduationCap size={16} />} {mode === "beginner" ? "Chuyên nghiệp" : "Người mới"}</button>
          <Link href="/install" onClick={onClose} className="btn-ghost !py-2.5"><Smartphone size={16} /> Cài lên điện thoại</Link>
          {user && <button className="btn-ghost !py-2.5 text-down" onClick={out}><LogOut size={16} /> Đăng xuất</button>}
        </div>
      </div>
    </div>
  );
}

function UserMenu() {
  const user = useAuth((s) => s.user);
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", h);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", h);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  if (!user) return null;
  const out = async () => {
    setOpen(false);
    await signOut();
    qc.clear();
  };
  const item = "flex w-full items-center gap-2 px-3 py-2 text-sm hover:bg-card-2";
  return (
    <div ref={box} className="relative">
      <button onClick={() => setOpen((o) => !o)} className="flex items-center gap-2 rounded-full p-0.5 hover:bg-card-2" aria-haspopup="menu" aria-expanded={open} title={user.email}>
        <Avatar user={user} size={30} />
        <span className="hidden lg:block max-w-32 truncate pr-2 text-xs text-muted">{user.full_name || user.email}</span>
      </button>
      {open && (
        <div role="menu" className="card absolute right-0 top-full z-50 mt-2 w-60 overflow-hidden shadow-xl">
          <div className="border-b border-border px-3 py-2.5">
            <div className="truncate text-sm font-medium">{user.full_name || "Chưa đặt tên"}</div>
            <div className="truncate text-xs text-muted">{user.email}</div>
          </div>
          <Link role="menuitem" href="/account" className={item} onClick={() => setOpen(false)}><UserRound size={15} /> Tài khoản</Link>
          <Link role="menuitem" href="/settings" className={item} onClick={() => setOpen(false)}><Settings size={15} /> Cài đặt</Link>
          <Link role="menuitem" href="/install" className={item} onClick={() => setOpen(false)}><Smartphone size={15} /> Cài lên điện thoại</Link>
          <button role="menuitem" className={clsx(item, "border-t border-border text-down")} onClick={out}><LogOut size={15} /> Đăng xuất</button>
        </div>
      )}
    </div>
  );
}

type SearchItem = { ticker: string; name: string; sector: string; is_index: boolean };

export function TickerSearch({ onPick, placeholder = "Tìm mã cổ phiếu (FPT, HPG...)", className }: { onPick?: (t: string) => void; placeholder?: string; className?: string }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  const res = useQuery({ queryKey: ["search", q], queryFn: () => getData<SearchItem[]>(`/api/stocks/search?q=${encodeURIComponent(q)}`), enabled: q.length >= 1 });
  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);
  const pick = (t: string) => {
    setOpen(false);
    setQ("");
    if (onPick) onPick(t);
    else router.push(stockHref(t));
  };
  return (
    <div ref={box} className={clsx("relative w-full max-w-xs", className)}>
      <div className="flex items-center gap-2 input !py-1.5">
        <Search size={14} className="text-muted" />
        <input value={q} onChange={(e) => { setQ(e.target.value.toUpperCase()); setOpen(true); }} onFocus={() => setOpen(true)} onKeyDown={(e) => { if (e.key === "Enter" && q) pick((res.data?.[0]?.ticker ?? q).toUpperCase()); }} placeholder={placeholder} autoCapitalize="characters" autoCorrect="off" spellCheck={false} enterKeyHint="search" className="bg-transparent outline-none w-full min-w-0 text-sm" />
      </div>
      {open && q && (res.data?.length ?? 0) > 0 && (
        <div className="absolute top-full mt-1 w-full card overflow-hidden shadow-xl z-50">
          {res.data!.slice(0, 8).map((it) => (
            <button key={it.ticker} onClick={() => pick(it.ticker)} className="w-full text-left px-3 py-2 text-sm hover:bg-card-2 flex justify-between gap-2">
              <span className="font-semibold">{it.ticker}</span>
              <span className="text-muted truncate">{it.name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
