import type { Metadata } from "next";
import Link from "next/link";
import { DocSection, DocShell } from "@/components/layout/DocShell";

export const metadata: Metadata = { title: "Điều khoản sử dụng" };

export default function TermsPage() {
  return (
    <DocShell title="Điều khoản sử dụng" updated="24/12/2026">
      <div className="rounded-xl border border-ref/40 bg-ref/10 p-3 text-xs text-ref">
        Đây là bản điều khoản mẫu đi kèm mã nguồn. Đơn vị vận hành cần rà soát pháp lý và bổ sung thông tin của mình (tên pháp nhân, địa chỉ, kênh liên hệ) trước khi cung cấp dịch vụ cho người khác.
      </div>

      <DocSection title="1. Bản chất dịch vụ">
        <p>StockVision AI là <b>công cụ hỗ trợ phân tích</b> thị trường chứng khoán Việt Nam: tổng hợp dữ liệu, tính chỉ báo, chấm điểm, mô phỏng và kiểm thử chiến lược.</p>
        <p>Ứng dụng <b>không phải</b> công ty chứng khoán, không nhận đặt lệnh, không giữ tiền hay chứng khoán của bạn, và không cung cấp dịch vụ tư vấn đầu tư được cấp phép.</p>
      </DocSection>

      <DocSection title="2. Không phải khuyến nghị đầu tư">
        <ul className="space-y-1">
          <li>Mọi điểm số, tín hiệu, dự báo, kịch bản và câu trả lời của trợ lý AI chỉ mang tính tham khảo. Kết quả trong quá khứ và kết quả kiểm thử (backtest) <b>không bảo đảm</b> kết quả tương lai.</li>
          <li>Bạn tự chịu trách nhiệm với mọi quyết định mua, bán, nắm giữ. Hãy cân nhắc tình hình tài chính và mức chịu rủi ro của riêng mình, và tham khảo chuyên gia được cấp phép khi cần.</li>
        </ul>
      </DocSection>

      <DocSection title="3. Dữ liệu và nhãn DEMO">
        <ul className="space-y-1">
          <li>Khi ứng dụng hiển thị nhãn <b>DEMO</b>, toàn bộ giá, khối lượng, báo cáo tài chính và tin tức là <b>dữ liệu mô phỏng</b>, không phản ánh thị trường thật và không được dùng để giao dịch.</li>
          <li>Khi dùng nguồn dữ liệu thật, số liệu đến từ bên thứ ba và có thể trễ, thiếu hoặc sai. Mỗi số liệu đều kèm nguồn và thời điểm cập nhật để bạn tự đối chiếu.</li>
        </ul>
      </DocSection>

      <DocSection title="4. Tài khoản của bạn">
        <ul className="space-y-1">
          <li>Cung cấp thông tin đúng và giữ bí mật mật khẩu, mã xác thực. Bạn chịu trách nhiệm với hoạt động diễn ra dưới tài khoản của mình.</li>
          <li>Nên bật xác thực hai lớp và kiểm tra mục Thiết bị đang đăng nhập; báo ngay cho đơn vị vận hành nếu nghi tài khoản bị truy cập trái phép.</li>
          <li>Bạn có thể xóa tài khoản bất kỳ lúc nào trong <b>Tài khoản → Gói &amp; ứng dụng</b>; dữ liệu cá nhân sẽ bị xóa vĩnh viễn.</li>
        </ul>
      </DocSection>

      <DocSection title="5. Hành vi không được phép">
        <ul className="space-y-1">
          <li>Dò mật khẩu, vượt giới hạn truy cập, thu thập dữ liệu tự động với tần suất gây quá tải, hoặc can thiệp vào hoạt động của hệ thống.</li>
          <li>Dùng nội dung của ứng dụng để lôi kéo, thao túng giá, hoặc trình bày như khuyến nghị đầu tư chính thức cho người khác.</li>
        </ul>
        <p>Tài khoản vi phạm có thể bị khóa.</p>
      </DocSection>

      <DocSection title="6. Giới hạn trách nhiệm">
        <p>Dịch vụ được cung cấp “nguyên trạng”. Trong phạm vi pháp luật cho phép, đơn vị vận hành không chịu trách nhiệm với thiệt hại phát sinh từ việc sử dụng hoặc không sử dụng được ứng dụng, kể cả thua lỗ đầu tư, gián đoạn dịch vụ hay sai lệch dữ liệu.</p>
      </DocSection>

      <DocSection title="7. Thay đổi">
        <p>Điều khoản có thể được cập nhật; ngày cập nhật ghi ở đầu trang. Việc tiếp tục sử dụng sau khi thay đổi đồng nghĩa bạn chấp nhận bản mới. Xem thêm <Link href="/privacy" className="text-brand hover:underline">Chính sách bảo mật</Link>.</p>
      </DocSection>
    </DocShell>
  );
}
