"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

export type User = {
  id: number;
  email: string;
  phone: string | null;
  full_name: string;
  role: string;
  mode: string;
  risk_per_trade: number;
  is_verified: boolean;
  avatar: string | null;
  plan: string;
  plan_expires_at: string | null;
  totp_enabled: boolean;
  has_password: boolean;
  google_linked: boolean;
  created_at: string | null;
  last_login_at: string | null;
};

/** Phản hồi của máy chủ khi đăng nhập / làm mới phiên thành công. */
export type Tokens = { access_token: string; refresh_token: string; expires_in: number; session_id: string; user: User };

type AuthState = {
  /** Access token (JWT ngắn hạn) gửi kèm mọi yêu cầu. */
  token: string | null;
  /** Refresh token dài hạn, xoay vòng mỗi lần làm mới. */
  refreshToken: string | null;
  sessionId: string | null;
  user: User | null;
  setAuth: (t: Tokens) => void;
  setUser: (user: User) => void;
  /** Chỉ xóa phiên trên thiết bị này. Muốn thu hồi cả phía máy chủ dùng `signOut()` trong lib/auth-api. */
  logout: () => void;
};

export const useAuth = create<AuthState>()(
  persist(
    (set) => ({
      token: null,
      refreshToken: null,
      sessionId: null,
      user: null,
      setAuth: (t) => set({ token: t.access_token, refreshToken: t.refresh_token, sessionId: t.session_id, user: t.user }),
      setUser: (user) => set({ user }),
      logout: () => set({ token: null, refreshToken: null, sessionId: null, user: null }),
    }),
    {
      name: "sv-auth",
      version: 2,
      // Bản 1 chỉ lưu token 7 ngày không gắn phiên – máy chủ mới không chấp nhận nữa nên bỏ, người dùng đăng nhập lại.
      migrate: (state, version) => (version < 2 ? { token: null, refreshToken: null, sessionId: null, user: null } : (state as AuthState)),
    },
  ),
);

// Đồng bộ giữa các tab: tab khác đăng nhập/đăng xuất/làm mới token thì tab này cập nhật theo.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === "sv-auth") void useAuth.persist.rehydrate();
  });
}
