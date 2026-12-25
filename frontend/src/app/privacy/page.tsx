import type { Metadata } from "next";
import Link from "next/link";
import { DocSection, DocShell } from "@/components/layout/DocShell";

export const metadata: Metadata = { title: "Chính sách bảo mật" };

export default function PrivacyPage() {
  return (
    <DocShell title="Chính sách bảo mật" updated="24/12/2026">
      <div className="rounded-xl border border-ref/40 bg-ref/10 p-3 text-xs text-ref">
        Đây là bản chính sách mẫu, mô tả đúng những gì mã nguồn hiện tại thu thập và lưu trữ. Đơn vị vận hành cần bổ sung thông tin pháp nhân, kênh liên hệ và rà soát theo quy định về bảo vệ dữ liệu cá nhân trước khi cung cấp dịch vụ.
      </div>

      <DocSection title="1. Dữ liệu được lưu trên máy chủ">
        <ul className="space-y-1">
          <li><b>Thông tin tài khoản:</b> email, họ tên, số điện thoại (nếu bạn nhập), ảnh đại diện (nếu bạn tải lên), chế độ sử dụng, mức rủi ro mặc định, gói dịch vụ.</li>
          <li><b>Thông tin đăng nhập:</b> mật khẩu chỉ lưu dạng băm một chiều (PBKDF2-SHA256, 200.000 vòng) – không ai, kể cả quản trị viên, đọc được mật khẩu gốc. Khóa xác thực hai lớp và mã dự phòng (dạng băm) nếu bạn bật 2FA. Mã định danh Google nếu bạn đăng nhập bằng Google.</li>
          <li><b>Phiên đăng nhập:</b> loại thiết bị và trình duyệt, địa chỉ IP, thời điểm đăng nhập và hoạt động gần nhất – để bạn xem và đăng xuất từ xa trong mục Thiết bị.</li>
          <li><b>Dữ liệu bạn tạo:</b> danh mục và giao dịch bạn nhập, danh sách theo dõi, bộ lọc đã lưu, cảnh báo, nhật ký giao dịch, lệnh giao dịch ảo, hội thoại với trợ lý AI.</li>
          <li><b>Nhật ký bảo mật:</b> các sự kiện như đăng nhập, đổi mật khẩu, bật/tắt 2FA kèm IP và loại thiết bị.</li>
        </ul>
      </DocSection>

      <DocSection title="2. Dữ liệu lưu trên thiết bị của bạn">
        <ul className="space-y-1">
          <li>Mã phiên đăng nhập, giao diện sáng/tối, chế độ hiển thị và địa chỉ máy chủ – lưu trong bộ nhớ cục bộ của trình duyệt (localStorage).</li>
          <li>Bản lưu tạm của giao diện (tệp tĩnh) để ứng dụng mở nhanh. Số liệu thị trường và dữ liệu cá nhân <b>không</b> được lưu tạm ngoại tuyến.</li>
          <li>Ứng dụng không dùng cookie quảng cáo hay công cụ theo dõi của bên thứ ba.</li>
        </ul>
      </DocSection>

      <DocSection title="3. Mục đích sử dụng">
        <p>Dữ liệu chỉ dùng để: xác thực và bảo vệ tài khoản; cung cấp các tính năng cá nhân hóa (danh mục, cảnh báo, nhật ký...); gửi mã xác thực và thông báo bảo mật qua email; phát hiện lạm dụng. Dữ liệu không được bán hay chia sẻ cho bên thứ ba vì mục đích quảng cáo.</p>
      </DocSection>

      <DocSection title="4. Bên thứ ba có thể nhận dữ liệu">
        <ul className="space-y-1">
          <li><b>Nhà cung cấp hạ tầng</b> nơi máy chủ và cơ sở dữ liệu được đặt, và dịch vụ gửi email (SMTP) do đơn vị vận hành cấu hình.</li>
          <li><b>Google</b> – chỉ khi bạn chọn “Đăng nhập với Google”.</li>
          <li><b>Nhà cung cấp mô hình ngôn ngữ</b> – chỉ khi đơn vị vận hành bật trợ lý AI dùng dịch vụ bên ngoài: nội dung câu hỏi của bạn và số liệu liên quan được gửi đi để tạo câu trả lời.</li>
        </ul>
      </DocSection>

      <DocSection title="5. Quyền của bạn">
        <ul className="space-y-1">
          <li><b>Xem và sửa</b> hồ sơ trong mục Tài khoản.</li>
          <li><b>Đăng xuất từ xa</b> mọi thiết bị trong Tài khoản → Thiết bị.</li>
          <li><b>Xóa tài khoản</b> trong Tài khoản → Gói &amp; ứng dụng: hồ sơ, phiên đăng nhập, danh mục, giao dịch, cảnh báo, nhật ký, hội thoại và giao dịch ảo bị xóa vĩnh viễn ngay lập tức. Nhật ký bảo mật chỉ còn giữ loại sự kiện, thời điểm và mã số của tài khoản đã xóa (không còn IP, thiết bị hay email).</li>
        </ul>
      </DocSection>

      <DocSection title="6. Bảo vệ dữ liệu">
        <p>Kết nối tới máy chủ dùng HTTPS khi triển khai công khai. Phiên đăng nhập có thời hạn, được xoay vòng và thu hồi khi đổi/đặt lại mật khẩu. Tài khoản tạm khóa sau nhiều lần nhập sai mật khẩu. Không hệ thống nào an toàn tuyệt đối – hãy dùng mật khẩu riêng cho ứng dụng và bật xác thực hai lớp.</p>
      </DocSection>

      <DocSection title="7. Liên hệ">
        <p>Câu hỏi về dữ liệu cá nhân: liên hệ đơn vị vận hành máy chủ StockVision AI mà bạn đang kết nối. Xem thêm <Link href="/terms" className="text-brand hover:underline">Điều khoản sử dụng</Link>.</p>
      </DocSection>
    </DocShell>
  );
}
