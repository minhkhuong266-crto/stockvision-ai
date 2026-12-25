"use client";

import clsx from "clsx";

type Who = { full_name?: string | null; email?: string | null; avatar?: string | null };

function initials(u: Who) {
  const name = (u.full_name || "").trim();
  if (name) {
    const parts = name.split(/\s+/);
    return (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : name.slice(0, 2)).toUpperCase();
  }
  return (u.email || "?").slice(0, 2).toUpperCase();
}

/** Ảnh đại diện (data URL do người dùng tải lên hoặc ảnh Google) – không có thì hiện chữ cái đầu. */
export function Avatar({ user, size = 32, className }: { user: Who; size?: number; className?: string }) {
  const style = { width: size, height: size, fontSize: Math.max(10, Math.round(size * 0.38)) };
  if (user.avatar) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={user.avatar} alt="" style={style} referrerPolicy="no-referrer" className={clsx("shrink-0 rounded-full object-cover", className)} />;
  }
  return (
    <span style={style} className={clsx("grid shrink-0 place-items-center rounded-full bg-brand/20 font-semibold text-brand", className)} aria-hidden>
      {initials(user)}
    </span>
  );
}

/** Thu nhỏ ảnh người dùng chọn thành ô vuông 192px JPEG (~10–20 KB) ngay trên trình duyệt trước khi gửi máy chủ. */
export function fileToAvatar(file: File, size = 192): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) return reject(new Error("Hãy chọn một tệp ảnh"));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext("2d");
      if (!ctx || !side) return reject(new Error("Không đọc được ảnh"));
      ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
      resolve(canvas.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Không đọc được ảnh (định dạng không hỗ trợ)"));
    };
    img.src = url;
  });
}
