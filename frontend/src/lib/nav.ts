import {
  LayoutDashboard, Activity, Waves, Layers, Radar, Zap, Filter, CandlestickChart, Building2, Calculator, Briefcase, ShieldCheck, Newspaper,
  Bot, FlaskConical, Gamepad2, NotebookPen, Bell, BarChart3, Settings, type LucideIcon,
} from "lucide-react";

export type NavItem = { href: string; label: string; desc: string; icon: LucideIcon; beginner?: boolean; mobile?: boolean };

export const NAV: NavItem[] = [
  { href: "/", label: "Tổng quan", desc: "Dashboard", icon: LayoutDashboard, beginner: true, mobile: true },
  { href: "/market", label: "Thị trường", desc: "Xu hướng, chu kỳ, dự báo", icon: Activity, beginner: true, mobile: true },
  { href: "/flow", label: "Dòng tiền", desc: "Phân tích và luân chuyển dòng tiền", icon: Waves },
  { href: "/sectors", label: "Sóng ngành", desc: "Xếp hạng sức mạnh ngành", icon: Layers },
  { href: "/radar", label: "Radar AI", desc: "Phát hiện cơ hội sớm", icon: Radar, beginner: true, mobile: true },
  { href: "/signals", label: "Tín hiệu", desc: "Tín hiệu mua, bán", icon: Zap, beginner: true },
  { href: "/screener", label: "Bộ lọc", desc: "Lọc cổ phiếu", icon: Filter },
  { href: "/chart", label: "Biểu đồ", desc: "Phân tích kỹ thuật", icon: CandlestickChart },
  { href: "/company", label: "Doanh nghiệp", desc: "Phân tích cơ bản", icon: Building2 },
  { href: "/valuation", label: "Định giá", desc: "Ước tính giá trị doanh nghiệp", icon: Calculator },
  { href: "/portfolio", label: "Danh mục", desc: "Quản lý tài sản", icon: Briefcase, beginner: true, mobile: true },
  { href: "/risk", label: "Quản trị vốn", desc: "Phân bổ và kiểm soát rủi ro", icon: ShieldCheck, beginner: true },
  { href: "/news", label: "Tin tức", desc: "Tổng hợp tin bằng AI", icon: Newspaper },
  { href: "/copilot", label: "Trợ lý AI", desc: "Hỏi đáp và phân tích", icon: Bot, beginner: true, mobile: true },
  { href: "/backtest", label: "Backtest", desc: "Kiểm thử chiến lược", icon: FlaskConical },
  { href: "/paper", label: "Giao dịch ảo", desc: "Thử nghiệm đầu tư", icon: Gamepad2 },
  { href: "/journal", label: "Nhật ký", desc: "Phân tích hành vi", icon: NotebookPen },
  { href: "/alerts", label: "Cảnh báo", desc: "Thiết lập thông báo", icon: Bell, beginner: true },
  { href: "/ai-performance", label: "Hiệu suất AI", desc: "Kiểm chứng tín hiệu", icon: BarChart3 },
  { href: "/settings", label: "Cài đặt", desc: "Tùy chỉnh hệ thống", icon: Settings },
];
