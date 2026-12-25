/**
 * Đường dẫn trang phân tích cổ phiếu. Dùng tham số truy vấn (/stock?t=FPT) thay cho đoạn động (/stock/FPT)
 * vì bản xuất tĩnh (GitHub Pages) không phục vụ được đường dẫn động cho mã bất kỳ.
 */
export const stockHref = (ticker: string, tab?: string) => `/stock?t=${encodeURIComponent(ticker.toUpperCase())}${tab ? `&tab=${encodeURIComponent(tab)}` : ""}`;

/** Bỏ dấu / cuối (bản xuất tĩnh bật trailingSlash) để so khớp đường dẫn ổn định. */
export const cleanPath = (pathname: string | null) => (pathname || "/").replace(/\/+$/, "") || "/";

/** Các trang hiển thị toàn màn hình, không có thanh điều hướng. */
export const BARE_ROUTES = ["/login", "/register", "/forgot-password", "/terms", "/privacy", "/install"];
