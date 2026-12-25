/** Định dạng số liệu kiểu Việt Nam */
const nf0 = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2, minimumFractionDigits: 2 });

export function fmt(n: number | null | undefined, digits = 0): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "–";
  return digits === 0 ? nf0.format(n) : digits === 1 ? nf1.format(n) : nf2.format(n);
}

/** Giá cổ phiếu (đồng) */
export const fmtPrice = (n: number | null | undefined) => fmt(n, 0);

/** Số lớn: tỷ / triệu */
export function fmtMoney(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "–";
  const a = Math.abs(n);
  if (a >= 1e12) return `${fmt(n / 1e12, 2)} nghìn tỷ`;
  if (a >= 1e9) return `${fmt(n / 1e9, 1)} tỷ`;
  if (a >= 1e6) return `${fmt(n / 1e6, 1)} triệu`;
  return fmt(n, 0);
}

export function fmtVol(n: number | null | undefined): string {
  if (n === null || n === undefined) return "–";
  const a = Math.abs(n);
  if (a >= 1e6) return `${fmt(n / 1e6, 2)}M`;
  if (a >= 1e3) return `${fmt(n / 1e3, 1)}K`;
  return fmt(n, 0);
}

export function fmtPct(n: number | null | undefined, digits = 2, sign = true): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "–";
  const s = sign && n > 0 ? "+" : "";
  return `${s}${fmt(n, digits)}%`;
}

export function fmtDate(d: string | null | undefined): string {
  if (!d) return "–";
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return d;
  return dt.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
}

export function fmtDateTime(d: string | null | undefined): string {
  if (!d) return "–";
  const dt = new Date(d);
  return dt.toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

/** Lớp màu theo tăng/giảm (và trần/sàn/tham chiếu nếu có) */
export function changeClass(change: number | null | undefined, opts?: { close?: number; ceiling?: number; floor?: number }): string {
  if (opts?.close && opts.ceiling && opts.close >= opts.ceiling) return "t-ceil";
  if (opts?.close && opts.floor && opts.close <= opts.floor) return "t-floor";
  if (change === null || change === undefined) return "text-muted";
  if (change > 0) return "t-up";
  if (change < 0) return "t-down";
  return "t-ref";
}

export function changeColor(change: number | null | undefined): string {
  if (change === null || change === undefined || change === 0) return "var(--ref)";
  return change > 0 ? "var(--up)" : "var(--down)";
}

/** Màu điểm 0–100 */
export function scoreColor(score: number | null | undefined): string {
  if (score === null || score === undefined) return "var(--muted)";
  if (score >= 86) return "#00835A";
  if (score >= 71) return "var(--up)";
  if (score >= 56) return "#7FDDB0";
  if (score >= 41) return "var(--ref)";
  if (score >= 21) return "var(--down)";
  return "#8B0000";
}

export const GRADE_COLORS: Record<string, string> = {
  "A+": "#00835A", A: "#00C878", "B+": "#7FDDB0", B: "#388BFF", C: "#F5C542", D: "#FF8C42", E: "#FF4560",
};

export const SIGNAL_LABELS: Record<string, string> = {
  theo_doi: "Theo dõi", chuan_bi_mua: "Chuẩn bị mua", mua_tham_do: "Mua thăm dò", mua_xac_nhan: "Mua xác nhận", mua_gia_tang: "Mua gia tăng",
  nam_giu: "Nắm giữ", canh_bao_rui_ro: "Cảnh báo rủi ro", chot_loi_mot_phan: "Chốt lời một phần", chot_loi: "Chốt lời", cat_lo: "Cắt lỗ", dung_ngoai: "Đứng ngoài",
};

export const SIGNAL_COLORS: Record<string, string> = {
  theo_doi: "var(--muted)", chuan_bi_mua: "var(--blue)", mua_tham_do: "#7FDDB0", mua_xac_nhan: "var(--up)", mua_gia_tang: "var(--brand)", nam_giu: "var(--blue)",
  canh_bao_rui_ro: "var(--ref)", chot_loi_mot_phan: "var(--ceil)", chot_loi: "var(--ceil)", cat_lo: "var(--down)", dung_ngoai: "var(--muted)",
};

export const STATUS_LABELS: Record<string, string> = {
  open: "Đang mở", target1: "Đạt mục tiêu 1", target2: "Đạt mục tiêu 2", stopped: "Đã cắt lỗ", expired: "Hết hiệu lực", closed: "Đã đóng",
};

export const QUADRANT_LABELS: Record<string, string> = { Leading: "Dẫn dắt", Weakening: "Suy yếu", Lagging: "Tụt hậu", Improving: "Cải thiện" };
export const QUADRANT_COLORS: Record<string, string> = { Leading: "var(--up)", Weakening: "var(--ref)", Lagging: "var(--down)", Improving: "var(--blue)" };

export const SENTIMENT_LABELS: Record<string, string> = { positive: "Tích cực", negative: "Tiêu cực", neutral: "Trung tính" };
export const CATEGORY_LABELS: Record<string, string> = {
  doanh_nghiep: "Doanh nghiệp", bao_cao_tai_chinh: "Báo cáo tài chính", co_tuc: "Cổ tức", co_dong_lon: "Cổ đông lớn", thi_truong: "Thị trường", chinh_sach: "Chính sách", vi_mo: "Vĩ mô",
};
