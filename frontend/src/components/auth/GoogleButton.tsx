"use client";

import { useEffect, useRef, useState } from "react";

type GoogleId = {
  initialize: (o: { client_id: string; callback: (r: { credential?: string }) => void; ux_mode?: string; auto_select?: boolean; use_fedcm_for_prompt?: boolean }) => void;
  renderButton: (el: HTMLElement, o: Record<string, unknown>) => void;
};
declare global {
  interface Window {
    google?: { accounts?: { id?: GoogleId } };
  }
}

const SRC = "https://accounts.google.com/gsi/client";
let loader: Promise<void> | null = null;

function loadScript(): Promise<void> {
  if (window.google?.accounts?.id) return Promise.resolve();
  if (!loader) {
    loader = new Promise<void>((resolve, reject) => {
      const s = document.createElement("script");
      s.src = SRC;
      s.async = true;
      s.defer = true;
      s.onload = () => resolve();
      s.onerror = () => {
        loader = null;
        reject(new Error("Không tải được thư viện đăng nhập Google"));
      };
      document.head.appendChild(s);
    });
  }
  return loader;
}

/**
 * Nút "Đăng nhập với Google" (Google Identity Services). Chỉ hiển thị khi máy chủ có GOOGLE_CLIENT_ID.
 * Google trả ID token cho `onCredential`; máy chủ tự kiểm chữ ký – trình duyệt không giữ bí mật nào.
 */
export function GoogleButton({ clientId, onCredential, text = "signin_with" }: { clientId: string; onCredential: (credential: string) => void; text?: "signin_with" | "signup_with" | "continue_with" }) {
  const box = useRef<HTMLDivElement>(null);
  const cb = useRef(onCredential);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    cb.current = onCredential;
  }, [onCredential]);

  useEffect(() => {
    let alive = true;
    loadScript()
      .then(() => {
        const gid = window.google?.accounts?.id;
        if (!alive || !gid || !box.current) return;
        gid.initialize({ client_id: clientId, callback: (r) => r.credential && cb.current(r.credential), ux_mode: "popup", auto_select: false });
        const width = Math.min(400, Math.max(200, Math.floor(box.current.getBoundingClientRect().width)));
        gid.renderButton(box.current, { type: "standard", theme: "outline", size: "large", shape: "rectangular", text, logo_alignment: "center", locale: "vi", width });
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [clientId, text]);

  if (failed) return <p className="text-center text-xs text-muted">Không tải được đăng nhập Google (kiểm tra mạng hoặc trình chặn quảng cáo).</p>;
  return <div ref={box} className="flex min-h-[44px] w-full justify-center" />;
}

export function OrDivider({ label = "hoặc" }: { label?: string }) {
  return (
    <div className="my-4 flex items-center gap-3 text-xs text-muted">
      <div className="h-px flex-1 bg-border" />
      {label}
      <div className="h-px flex-1 bg-border" />
    </div>
  );
}
