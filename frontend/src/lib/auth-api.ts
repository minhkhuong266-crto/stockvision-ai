"use client";

import { apiGet, apiPatch, apiPost, apiPublic } from "@/lib/api";
import { isStandalone } from "@/lib/config";
import { useAuth, type Tokens, type User } from "@/store/auth";

export type AuthConfig = {
  google_client_id: string | null;
  email_enabled: boolean;
  verification_required: boolean;
  password_reset: boolean;
  /** Máy chủ phát triển chưa có SMTP: mã OTP được trả kèm phản hồi để thử luồng. */
  dev_codes: boolean;
  /** Máy chủ có sẵn tài khoản thử nghiệm (chỉ ở môi trường phát triển). */
  test_accounts: boolean;
  /** false = máy chủ đã đóng đăng ký tài khoản mới (máy chủ bản cũ không gửi trường này -> coi như đang mở). */
  registration_open?: boolean;
  otp_resend_seconds: number;
  environment: string;
};

/** Thông tin đi kèm mỗi lần máy chủ gửi mã OTP. */
export type OtpInfo = { expires_in: number; resend_after: number; email_sent: boolean; dev_code?: string };
export type NeedVerify = { need_verify: true; email: string } & OtpInfo;
export type Need2fa = { need_2fa: true; challenge: string };
export type LoginResult = Tokens | Need2fa;
export type SessionRow = { id: string; device: string; client: string; method: string; ip: string; created_at: string; last_used_at: string; expires_at: string; current: boolean };

export const isTokens = (r: unknown): r is Tokens => !!r && typeof r === "object" && "access_token" in r;
const kind = () => (isStandalone() ? "pwa" : "web");

/** Lưu phiên nếu máy chủ trả token; trả lại nguyên kết quả để màn hình xử lý bước 2FA. */
function keep<T>(r: T): T {
  if (isTokens(r)) useAuth.getState().setAuth(r);
  return r;
}

export const getAuthConfig = () => apiPublic<AuthConfig>("/api/auth/config", undefined, "GET");

export const loginPassword = async (identifier: string, password: string, remember: boolean) =>
  keep(await apiPublic<LoginResult>("/api/auth/login", { identifier, password, remember, client: kind() }));

export const loginTwoFactor = async (challenge: string, code: string) => keep(await apiPublic<Tokens>("/api/auth/2fa/login", { challenge, code }));

export const loginGoogle = async (credential: string, remember = true) =>
  keep(await apiPublic<LoginResult>("/api/auth/google", { credential, remember, client: kind() }));

export const register = async (body: { email: string; password: string; full_name: string; phone?: string; accept_terms: boolean }) =>
  keep(await apiPublic<NeedVerify | ({ need_verify: false } & Tokens)>("/api/auth/register", { ...body, client: kind() }));

export const verifyEmail = async (email: string, code: string, remember = true) =>
  keep(await apiPublic<LoginResult>("/api/auth/verify-email", { email, code, remember, client: kind() }));

export const resendCode = (email: string, purpose: "verify_email" | "reset_password") =>
  apiPublic<{ sent: boolean } & OtpInfo>("/api/auth/resend-code", { email, purpose });

export const forgotPassword = (email: string) => apiPublic<{ sent: boolean } & OtpInfo>("/api/auth/forgot-password", { email });
export const resetPassword = (email: string, code: string, new_password: string) =>
  apiPublic<{ ok: boolean }>("/api/auth/reset-password", { email, code, new_password });

/** Đăng xuất: thu hồi phiên phía máy chủ (bỏ qua nếu mất mạng) rồi xóa trên thiết bị. */
export async function signOut() {
  const { refreshToken, token, logout } = useAuth.getState();
  logout();
  if (refreshToken || token) {
    try {
      await apiPublic("/api/auth/logout", { refresh_token: refreshToken });
    } catch {
      /* phiên trên thiết bị đã xóa; phiên máy chủ sẽ tự hết hạn */
    }
  }
}

export async function fetchMe(): Promise<User> {
  const u = await apiGet<User>("/api/auth/me");
  useAuth.getState().setUser(u);
  return u;
}

export async function updateProfile(body: Partial<{ full_name: string; phone: string; mode: string; risk_per_trade: number; avatar: string }>): Promise<User> {
  const u = await apiPatch<User>("/api/auth/me", body);
  useAuth.getState().setUser(u);
  return u;
}

type WithUser<T = object> = T & { user: User };
function keepUser<T extends { user: User }>(r: T): T {
  useAuth.getState().setUser(r.user);
  return r;
}

export const changePassword = async (current_password: string, new_password: string) =>
  keepUser(await apiPost<WithUser<{ ok: boolean; revoked: number }>>("/api/auth/change-password", { current_password, new_password }));

export const changeEmail = (new_email: string, password: string) =>
  apiPost<NeedVerify | { need_verify: false; user: User }>("/api/auth/change-email", { new_email, password });
export const confirmChangeEmail = async (new_email: string, code: string) =>
  keepUser(await apiPost<WithUser<{ ok: boolean }>>("/api/auth/change-email/confirm", { new_email, code }));

export const listSessions = () => apiGet<{ sessions: SessionRow[] }>("/api/auth/sessions");
export const revokeSession = (id: string) => apiPost<{ ok: boolean }>(`/api/auth/sessions/${id}/revoke`);
export const logoutOthers = () => apiPost<{ ok: boolean; revoked: number }>("/api/auth/logout-all", { keep_current: true });

export const setup2fa = () => apiPost<{ secret: string; otpauth_uri: string }>("/api/auth/2fa/setup");
export const enable2fa = async (code: string) => keepUser(await apiPost<WithUser<{ ok: boolean; backup_codes: string[] }>>("/api/auth/2fa/enable", { code }));
export const disable2fa = async (password: string, code: string) => keepUser(await apiPost<WithUser<{ ok: boolean }>>("/api/auth/2fa/disable", { password, code }));
export const newBackupCodes = (code: string) => apiPost<{ backup_codes: string[] }>("/api/auth/2fa/backup-codes", { code });

export const linkGoogle = async (credential: string) => keepUser(await apiPost<WithUser<{ ok: boolean }>>("/api/auth/google/link", { credential }));
export const unlinkGoogle = async () => keepUser(await apiPost<WithUser<{ ok: boolean }>>("/api/auth/google/unlink"));

export async function deleteAccount(password: string, confirm: string) {
  await apiPost<{ deleted: boolean }>("/api/auth/me/delete", { password, confirm });
  useAuth.getState().logout();
}

/** Chấm độ mạnh mật khẩu 0–4 cho thanh hiển thị (quy tắc bắt buộc do máy chủ kiểm tra). */
export function passwordStrength(pw: string): { score: number; label: string; hints: string[] } {
  const hints: string[] = [];
  if (pw.length < 8) hints.push("tối thiểu 8 ký tự");
  if (!/\p{L}/u.test(pw)) hints.push("có chữ cái");
  if (!/\d/.test(pw)) hints.push("có chữ số");
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  if (/\p{Ll}/u.test(pw) && /\p{Lu}/u.test(pw)) score++;
  if (/\d/.test(pw) && /[^\p{L}\d]/u.test(pw)) score++;
  if (hints.length) score = Math.min(score, 1);
  return { score, label: ["Rất yếu", "Yếu", "Trung bình", "Khá", "Mạnh"][score], hints };
}
