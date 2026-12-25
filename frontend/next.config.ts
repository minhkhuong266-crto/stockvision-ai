import type { NextConfig } from "next";

/**
 * Hai kiểu build:
 *  - mặc định: `standalone` – chạy bằng Node (Docker, máy chủ riêng);
 *  - NEXT_OUTPUT=export: xuất tĩnh ra thư mục `out/` để đưa lên GitHub Pages (npm run build:pages).
 *
 * NEXT_PUBLIC_BASE_PATH: tiền tố khi trang nằm dưới thư mục con, ví dụ GitHub Pages của kho "stockvision-ai"
 * phục vụ tại https://<tài-khoản>.github.io/stockvision-ai -> NEXT_PUBLIC_BASE_PATH=/stockvision-ai.
 */
const isExport = process.env.NEXT_OUTPUT === "export";
const basePath = (process.env.NEXT_PUBLIC_BASE_PATH || "").replace(/\/+$/, "");

const nextConfig: NextConfig = {
  output: isExport ? "export" : "standalone",
  basePath: basePath || undefined,
  // GitHub Pages phục vụ /market/ từ market/index.html; có dấu / cuối để tải lại trang (F5) không bị 404.
  trailingSlash: isExport,
  images: { unoptimized: true },
  reactStrictMode: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // Liên kết kiểu cũ /stock/FPT -> /stock?t=FPT (bản xuất tĩnh không hỗ trợ redirects nên chỉ bật ở bản chạy Node).
  ...(isExport
    ? {}
    : {
        async redirects() {
          return [{ source: "/stock/:ticker", destination: "/stock?t=:ticker", permanent: false }];
        },
      }),
};

export default nextConfig;
