"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogIn, UserPlus } from "lucide-react";

/** Đường dẫn đăng nhập kèm trang hiện tại để quay lại sau khi đăng nhập xong. */
export function useLoginHref() {
  const pathname = usePathname();
  return pathname && pathname !== "/" && pathname !== "/login" ? `/login?next=${encodeURIComponent(pathname)}` : "/login";
}

/** Lời nhắc đăng nhập dùng chung cho các trang/khối cần token. */
export function LoginPrompt({ text = "Đăng nhập để sử dụng tính năng này." }: { text?: string }) {
  const href = useLoginHref();
  return (
    <div className="card px-4 py-6 text-center text-sm text-muted">
      <p>{text}</p>
      <div className="mt-3 flex flex-wrap justify-center gap-2">
        <Link href={href} className="btn-primary">
          <LogIn size={14} /> Đăng nhập
        </Link>
        <Link href="/register" className="btn-ghost">
          <UserPlus size={14} /> Tạo tài khoản
        </Link>
      </div>
    </div>
  );
}
