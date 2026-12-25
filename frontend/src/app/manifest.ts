import type { MetadataRoute } from "next";

// Bản xuất tĩnh (GitHub Pages) cần tệp manifest được sinh sẵn lúc build.
export const dynamic = "force-static";

const base = (process.env.NEXT_PUBLIC_BASE_PATH || "").replace(/\/+$/, "");

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: `${base}/`,
    name: "StockVision AI",
    short_name: "StockVision",
    description: "Phân tích, dự báo và hỗ trợ ra quyết định đầu tư chứng khoán Việt Nam.",
    lang: "vi",
    dir: "ltr",
    start_url: `${base}/`,
    scope: `${base}/`,
    display: "standalone",
    orientation: "portrait",
    background_color: "#080F1C",
    theme_color: "#0B1424",
    categories: ["finance", "business"],
    icons: [
      { src: `${base}/icons/icon-192.png`, sizes: "192x192", type: "image/png", purpose: "any" },
      { src: `${base}/icons/icon-512.png`, sizes: "512x512", type: "image/png", purpose: "any" },
      { src: `${base}/icons/icon-maskable-512.png`, sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Thị trường", url: `${base}/market/`, icons: [{ src: `${base}/icons/icon-192.png`, sizes: "192x192" }] },
      { name: "Radar AI", url: `${base}/radar/`, icons: [{ src: `${base}/icons/icon-192.png`, sizes: "192x192" }] },
      { name: "Danh mục", url: `${base}/portfolio/`, icons: [{ src: `${base}/icons/icon-192.png`, sizes: "192x192" }] },
    ],
  };
}
