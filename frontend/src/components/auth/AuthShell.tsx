"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { ChevronDown, Server, Smartphone } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { getAuthConfig } from "@/lib/auth-api";
import { useApiUrl, withBase } from "@/lib/config";
import { ServerConfig } from "@/components/auth/ServerConfig";

/** Cấu hình đăng nhập của máy chủ (Google, xác thực email, tài khoản thử...). Tự gọi lại khi đổi máy chủ. */
export function useAuthConfig() {
  const api = useApiUrl();
  return useQuery({ queryKey: ["auth-config", api], queryFn: getAuthConfig, enabled: !!api, staleTime: 300_000, retry: 1 });
}

/** Khung chung cho các màn hình đăng nhập / đăng ký / quên mật khẩu: không có thanh điều hướng, hợp màn hình điện thoại. */
export function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  const api = useApiUrl();
  const cfg = useAuthConfig();
  const [openServer, setOpenServer] = useState(false);
  const noServer = api === "";
  const unreachable = !!api && cfg.isError;

  return (
    <div className="min-h-[100dvh] flex flex-col items-center justify-center px-4 py-6 safe-top safe-bottom">
      <div className="w-full max-w-md">
        <Link href="/" className="mb-5 flex items-center justify-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={withBase("/icons/icon-192.png")} alt="" width={44} height={44} className="rounded-xl" />
          <div className="leading-tight">
            <div className="text-lg font-bold">StockVision AI</div>
            <div className="text-[11px] text-muted">Nhìn thấy cơ hội – Nhận diện rủi ro – Làm chủ quyết định</div>
          </div>
        </Link>

        <div className="card p-5 sm:p-6">
          <h1 className="text-xl font-bold">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
          <div className="mt-4">
            {noServer ? (
              <div className="space-y-3">
                <p className="text-sm">Chưa có địa chỉ máy chủ. Nhập địa chỉ máy chủ StockVision AI của bạn để tiếp tục.</p>
                <ServerConfig />
                <p className="text-xs text-muted">Chưa có máy chủ? Xem <Link href="/install" className="text-brand hover:underline">hướng dẫn cài đặt</Link>.</p>
              </div>
            ) : (
              <>
                {unreachable && (
                  <div className="mb-3 rounded-lg border border-ref/40 bg-ref/10 px-3 py-2 text-xs">
                    Chưa kết nối được máy chủ <b className="break-all">{api}</b>. Máy chủ miễn phí cần khoảng 1 phút để thức dậy –{" "}
                    <button type="button" className="text-brand hover:underline" onClick={() => cfg.refetch()}>thử lại</button> hoặc đổi địa chỉ ở mục Máy chủ bên dưới.
                  </div>
                )}
                {children}
              </>
            )}
          </div>
        </div>

        {footer && <div className="mt-4 text-center text-sm text-muted">{footer}</div>}

        {!noServer && (
          <div className="mt-4">
            <button type="button" onClick={() => setOpenServer((o) => !o)} className="mx-auto flex items-center gap-1 text-xs text-muted hover:text-text" aria-expanded={openServer}>
              <Server size={12} /> Máy chủ <ChevronDown size={12} className={openServer ? "rotate-180" : ""} />
            </button>
            {openServer && <div className="card mt-2 p-3"><ServerConfig compact /></div>}
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] text-muted">
          <Link href="/terms" className="hover:text-text">Điều khoản sử dụng</Link>
          <Link href="/privacy" className="hover:text-text">Chính sách bảo mật</Link>
          <Link href="/install" className="inline-flex items-center gap-1 hover:text-text"><Smartphone size={11} /> Cài lên iPhone</Link>
        </div>
        <p className="mt-2 text-center text-[10px] text-muted">Công cụ hỗ trợ phân tích, không phải khuyến nghị đầu tư.</p>
      </div>
    </div>
  );
}
