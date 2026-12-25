"use client";

import Link from "next/link";
import { useSyncExternalStore, type ReactNode } from "react";
import { LogIn } from "lucide-react";
import { useAuth } from "@/store/auth";
import { Loading } from "@/components/ui";
import { useLoginHref } from "@/components/misc/LoginPrompt";

const noop = () => () => {};
/** true sau khi hydrate ở client, false khi render phía server */
const useMounted = () => useSyncExternalStore(noop, () => true, () => false);

/**
 * Bọc nội dung cần đăng nhập: khi chưa có token hiển thị thẻ "Đăng nhập để sử dụng" (link /login).
 * Chờ store zustand hydrate (persist) để tránh lệch SSR/CSR.
 */
export function RequireLogin({ children, feature }: { children: ReactNode; feature?: string }) {
  const token = useAuth((s) => s.token);
  const mounted = useMounted();
  const loginHref = useLoginHref();

  if (!mounted) return <Loading rows={5} />;
  if (!token) {
    return (
      <div className="card max-w-xl mx-auto p-6 text-center space-y-3">
        <div className="h-12 w-12 mx-auto rounded-xl bg-brand/20 text-brand grid place-items-center">
          <LogIn size={22} />
        </div>
        <h2 className="font-semibold text-lg">Đăng nhập để sử dụng</h2>
        <p className="text-sm text-muted">{feature ? `Tính năng "${feature}" lưu dữ liệu theo tài khoản của bạn.` : "Tính năng này lưu dữ liệu theo tài khoản của bạn."} Vui lòng đăng nhập để tiếp tục.</p>
        <div className="flex flex-wrap justify-center gap-2">
          <Link href={loginHref} className="btn-primary inline-flex">Đăng nhập</Link>
          <Link href="/register" className="btn-ghost inline-flex">Tạo tài khoản</Link>
        </div>
      </div>
    );
  }
  return <>{children}</>;
}
