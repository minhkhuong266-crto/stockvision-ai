/**
 * Cấu hình chạy phía trình duyệt.
 *
 * Bản cài trên iPhone là trang tĩnh (GitHub Pages) nên KHÔNG tự có máy chủ API đi kèm. Địa chỉ API lấy theo thứ tự:
 *   1. người dùng tự nhập (lưu ở localStorage `sv-api-url`, mục "Máy chủ" trên màn hình đăng nhập / Tài khoản) –
 *      tự bị bỏ khi địa chỉ ở mục 2 đổi sau lúc nhập;
 *   2. giá trị lúc build `NEXT_PUBLIC_API_URL` (biến `API_URL` của kho GitHub);
 *   3. khi mở từ máy tính trong mạng nội bộ qua http: cùng máy chủ, cổng 8000.
 */
import { useSyncExternalStore } from "react";

/** Tiền tố đường dẫn khi triển khai dưới thư mục con (GitHub Pages: /ten-kho). Next tự thêm cho <Link> và router. */
export const BASE_PATH = (process.env.NEXT_PUBLIC_BASE_PATH || "").replace(/\/+$/, "");
/** Dùng cho tệp tĩnh tự viết đường dẫn (ảnh, sw.js, manifest) – những chỗ Next không tự thêm basePath. */
export const withBase = (path: string) => `${BASE_PATH}${path}`;

const KEY = "sv-api-url";
/** Địa chỉ mặc định của bản build tại thời điểm người dùng tự nhập địa chỉ (xem `dropStaleCustomUrl`). */
const KEY_BASE = "sv-api-url-base";
const EVENT = "sv-api-url";
const BUILD_API = (process.env.NEXT_PUBLIC_API_URL || "").trim().replace(/\/+$/, "");

/**
 * Địa chỉ mặc định của ứng dụng đổi sau khi người dùng đã nhập tay (máy chủ chuyển chỗ – ví dụ đường hầm Cloudflare
 * được mở lại và bản build mới mang địa chỉ mới) thì địa chỉ nhập tay cũ đã chết: bỏ nó để dùng địa chỉ mặc định mới.
 * Người dùng vẫn nhập lại được địa chỉ riêng; lần này nó được giữ cho tới khi địa chỉ mặc định đổi lần nữa.
 */
function dropStaleCustomUrl() {
  if (!BUILD_API || typeof window === "undefined") return;
  try {
    const ls = window.localStorage;
    if (ls.getItem(KEY) && (ls.getItem(KEY_BASE) ?? "") !== BUILD_API) {
      ls.removeItem(KEY);
      ls.removeItem(KEY_BASE);
    }
  } catch {
    /* chế độ riêng tư có thể chặn localStorage */
  }
}
dropStaleCustomUrl();

function isLocalHost(h: string) {
  return h === "localhost" || h === "127.0.0.1" || h === "[::1]" || h.endsWith(".local") || /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h);
}

export function defaultApiUrl(): string {
  if (BUILD_API) return BUILD_API;
  if (typeof window === "undefined") return "";
  const { protocol, hostname } = window.location;
  return protocol === "http:" && isLocalHost(hostname) ? `http://${hostname}:8000` : "";
}

export function customApiUrl(): string | null {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** Địa chỉ máy chủ API đang dùng; chuỗi rỗng = chưa cấu hình. */
export function getApiUrl(): string {
  if (typeof window === "undefined") return BUILD_API;
  return customApiUrl() || defaultApiUrl();
}

export function getWsUrl(): string {
  return getApiUrl().replace(/^http/, "ws");
}

/** Chuẩn hóa địa chỉ người dùng gõ: thêm https://, bỏ dấu / cuối và đuôi /api, /docs. Trả null nếu không hợp lệ. */
export function normalizeApiUrl(input: string): string | null {
  let v = input.trim();
  if (!v) return null;
  if (!/^https?:\/\//i.test(v)) v = (/^(localhost|127\.|192\.168\.|10\.)/.test(v) ? "http://" : "https://") + v;
  try {
    const u = new URL(v);
    if (!u.hostname.includes(".") && u.hostname !== "localhost") return null;
    const path = u.pathname.replace(/\/+$/, "").replace(/\/(api|docs)$/i, "");
    return `${u.protocol}//${u.host}${path}`;
  } catch {
    return null;
  }
}

export function setApiUrl(url: string | null) {
  try {
    if (url) {
      window.localStorage.setItem(KEY, url);
      window.localStorage.setItem(KEY_BASE, BUILD_API);
    } else {
      window.localStorage.removeItem(KEY);
      window.localStorage.removeItem(KEY_BASE);
    }
  } catch {
    /* chế độ riêng tư có thể chặn localStorage */
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

/** Địa chỉ API dạng phản ứng. Trong lúc dựng tĩnh/hydrate trả `undefined` (chưa biết) để không nháy màn hình "chưa cấu hình". */
export function useApiUrl(): string | undefined {
  return useSyncExternalStore(subscribe, getApiUrl, () => undefined);
}

export type ServerProbe = { ok: true; mode: string; ready: boolean } | { ok: false; reason: string };

/** Thử gọi /api/health để xác nhận địa chỉ đúng là máy chủ StockVision. */
export async function probeServer(url: string, timeoutMs = 12_000): Promise<ServerProbe> {
  if (typeof window !== "undefined" && window.location.protocol === "https:" && url.startsWith("http://") && !/^http:\/\/(localhost|127\.0\.0\.1)/.test(url)) {
    return { ok: false, reason: "Ứng dụng chạy trên HTTPS nên máy chủ cũng phải có địa chỉ https:// (trình duyệt chặn http://)." };
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${url}/api/health`, { signal: ctrl.signal, cache: "no-store" });
    if (!res.ok) return { ok: false, reason: `Máy chủ trả lỗi ${res.status}.` };
    const j = await res.json();
    if (j?.status !== "ok" || !j?.data) return { ok: false, reason: "Địa chỉ này không phải máy chủ StockVision AI." };
    return { ok: true, mode: String(j.data.mode ?? ""), ready: !!j.ready };
  } catch (e) {
    const aborted = e instanceof DOMException && e.name === "AbortError";
    return { ok: false, reason: aborted ? "Máy chủ không phản hồi (máy chủ miễn phí có thể mất khoảng 1 phút để thức dậy – thử lại)." : "Không kết nối được. Kiểm tra địa chỉ, mạng, và máy chủ đã cho phép nguồn này (CORS_ORIGINS)." };
  } finally {
    clearTimeout(timer);
  }
}

/** Ứng dụng đang chạy ở dạng đã cài lên màn hình chính (không có thanh địa chỉ)? */
export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function isIOS(): boolean {
  if (typeof navigator === "undefined") return false;
  // iPadOS 13+ tự nhận là Macintosh nhưng có màn cảm ứng
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);
}
