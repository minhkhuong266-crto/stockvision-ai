"use client";

import { useAuth, type Tokens } from "@/store/auth";
import { getApiUrl } from "@/lib/config";

export type Meta = {
  source: string;
  mode: "DEMO" | "REAL";
  description: string;
  as_of: string | null;
  loaded_at: string | null;
  is_demo: boolean;
  /** Lỗi nguồn dữ liệu gần nhất (thiếu khóa, mất mạng...) – null khi bình thường */
  error?: string | null;
  /** Kho dữ liệu rỗng (chưa đồng bộ được phiên nào) */
  empty?: boolean;
};

export type Envelope<T> = { meta: Meta; data: T };

export class ApiError extends Error {
  /** Mã HTTP; 0 = không tới được máy chủ (mất mạng, sai địa chỉ, chưa cấu hình). */
  status: number;
  /** `detail` dạng đối tượng do máy chủ trả (ví dụ {code: "need_verify", email, ...}). */
  data?: Record<string, unknown>;
  constructor(status: number, message: string, data?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.data = data;
  }
  get code(): string | undefined {
    return typeof this.data?.code === "string" ? this.data.code : undefined;
  }
}

type Init = { method?: string; body?: unknown; form?: FormData | URLSearchParams; auth?: boolean };

function describe(detail: unknown, fallback: string): { message: string; data?: Record<string, unknown> } {
  if (typeof detail === "string") return { message: detail };
  if (Array.isArray(detail)) {
    // Lỗi kiểm tra dữ liệu của FastAPI: [{loc, msg, type}]
    const msgs = detail.map((d) => String((d as { msg?: unknown })?.msg ?? "").replace(/^Value error, /, "")).filter(Boolean);
    return { message: msgs.join("; ") || fallback };
  }
  if (detail && typeof detail === "object") {
    const d = detail as Record<string, unknown>;
    return { message: typeof d.message === "string" ? d.message : JSON.stringify(d), data: d };
  }
  return { message: fallback };
}

async function send(path: string, init: Init, token: string | null): Promise<Response> {
  const base = getApiUrl();
  if (!base) throw new ApiError(0, "Chưa cấu hình địa chỉ máy chủ. Mở mục Máy chủ ở màn hình đăng nhập để nhập.");
  const headers: Record<string, string> = {};
  if (token && init.auth !== false) headers.Authorization = `Bearer ${token}`;
  let body: BodyInit | undefined;
  if (init.form) body = init.form;
  else if (init.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(init.body);
  }
  try {
    return await fetch(`${base}${path}`, { method: init.method ?? "GET", headers, body, cache: "no-store" });
  } catch {
    throw new ApiError(0, "Không kết nối được máy chủ. Kiểm tra mạng hoặc địa chỉ máy chủ.");
  }
}

async function parse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let detail: unknown = res.statusText;
    try {
      const j = await res.json();
      detail = j?.detail ?? j;
    } catch {
      /* phản hồi không phải JSON */
    }
    const { message, data } = describe(detail, res.statusText || `Lỗi ${res.status}`);
    throw new ApiError(res.status, message, data);
  }
  return (await res.json()) as T;
}

let refreshing: Promise<boolean> | null = null;

async function doRefresh(staleToken: string): Promise<boolean> {
  // Tab khác (hoặc lần gọi trước) có thể đã làm mới: đọc lại bộ nhớ dùng chung trước khi gọi máy chủ.
  await useAuth.persist.rehydrate();
  const st = useAuth.getState();
  if (st.token && st.token !== staleToken) return true;
  if (!st.refreshToken) return false;
  let res: Response;
  try {
    res = await send("/api/auth/refresh", { method: "POST", body: { refresh_token: st.refreshToken }, auth: false }, null);
  } catch {
    return false; // mất mạng: giữ phiên, lần sau thử lại
  }
  if (res.ok) {
    useAuth.getState().setAuth((await res.json()) as Tokens);
    return true;
  }
  if (res.status === 401) useAuth.getState().logout();
  return false;
}

/** Làm mới access token; nhiều yêu cầu cùng lúc (và nhiều tab) chỉ gọi máy chủ một lần. */
function refreshTokens(staleToken: string): Promise<boolean> {
  if (!refreshing) {
    const run = () => doRefresh(staleToken).catch(() => false);
    // Web Locks chỉ có ở ngữ cảnh an toàn (https/localhost); không có thì chạy thẳng.
    const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
    const task: Promise<boolean> = locks ? locks.request("sv-auth-refresh", run).then((ok) => Boolean(ok)) : run();
    refreshing = task.finally(() => {
      refreshing = null;
    });
  }
  return refreshing;
}

async function request<T>(path: string, init: Init = {}): Promise<T> {
  const token = init.auth === false ? null : useAuth.getState().token;
  let res = await send(path, init, token);
  if (res.status === 401 && token) {
    // Access token hết hạn (hoặc phiên bị thu hồi): thử làm mới một lần rồi gửi lại.
    if (await refreshTokens(token)) res = await send(path, init, useAuth.getState().token);
    else if (useAuth.getState().token === token && !useAuth.getState().refreshToken) useAuth.getState().logout();
  }
  return parse<T>(res);
}

export const apiGet = <T>(path: string) => request<T>(path);
export const apiPost = <T>(path: string, body?: unknown) => request<T>(path, { method: "POST", body });
export const apiPut = <T>(path: string, body?: unknown) => request<T>(path, { method: "PUT", body: body ?? {} });
export const apiPatch = <T>(path: string, body?: unknown) => request<T>(path, { method: "PATCH", body: body ?? {} });
export const apiDelete = <T>(path: string) => request<T>(path, { method: "DELETE" });
/** Gọi API không kèm token (đăng nhập, đăng ký, quên mật khẩu...). */
export const apiPublic = <T>(path: string, body?: unknown, method = "POST") => request<T>(path, { method, body, auth: false });

export async function apiUpload<T>(path: string, file: File): Promise<T> {
  const fd = new FormData();
  fd.append("file", file);
  return request<T>(path, { method: "POST", form: fd });
}

/** Tiện ích: lấy `data` của phong bì {meta, data} */
export async function getData<T>(path: string): Promise<T> {
  const env = await apiGet<Envelope<T>>(path);
  return env.data;
}

export async function postData<T>(path: string, body?: unknown): Promise<T> {
  const env = await apiPost<Envelope<T>>(path, body);
  return env.data;
}
