"use client";

import { Suspense, useCallback, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import clsx from "clsx";
import { BookOpen } from "lucide-react";
import { Card, DemoBadge, Loading, PageHeader } from "@/components/ui";
import { METHOD_EXPLAIN, ValuationPanel } from "@/components/stock/ValuationPanel";
import { TickerPicker, useInstrument } from "@/components/stock/TickerPicker";
import { useUI } from "@/store/ui";

const METHOD_NAMES: Record<string, string> = {
  pe: "P/E mục tiêu", pb: "P/B mục tiêu", peg: "PEG = 1", dcf_fcff: "DCF – dòng tiền tự do doanh nghiệp (FCFF)", dcf_fcfe: "DCF – dòng tiền tự do cho cổ đông (FCFE)", ev_ebitda: "EV/EBITDA",
  residual_income: "Thu nhập thặng dư (ngân hàng)", ddm: "Chiết khấu cổ tức (Gordon)", peers: "So sánh doanh nghiệp tương đồng",
};

export default function ValuationPage() {
  return (
    <Suspense fallback={<Loading rows={6} />}>
      <ValuationInner />
    </Suspense>
  );
}

function ValuationInner() {
  const search = useSearchParams();
  const router = useRouter();
  const mode = useUI((s) => s.mode);
  const ticker = (search.get("ticker") ?? "").toUpperCase();
  const pick = useCallback((t: string) => router.replace(`/valuation?ticker=${encodeURIComponent(t)}`), [router]);
  const inst = useInstrument(ticker);
  const item = inst.data?.item ?? null;
  const [showGuide, setShowGuide] = useState(mode === "beginner");

  return (
    <div className="space-y-4">
      <PageHeader title="Định giá doanh nghiệp" desc="Nhiều phương pháp, ba kịch bản, bảng độ nhạy và cho phép tự chỉnh giả định. Kết quả là ước tính, không phải khuyến nghị." right={<DemoBadge isDemo={inst.data?.meta.is_demo} asOf={inst.data?.meta.as_of} />} />
      <div className="card px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        {ticker ? <TickerPicker ticker={ticker} onPick={pick} item={item} /> : (
          <div className="flex flex-wrap items-center gap-3">
            <div className="text-sm text-muted">Chọn một mã cổ phiếu để định giá.</div>
            <TickerPicker ticker="" onPick={pick} placeholder="Nhập mã cổ phiếu (FPT, VCB, HPG...)" />
          </div>
        )}
        <button className={clsx("btn-ghost !py-1 text-xs", showGuide && "border-brand text-brand")} onClick={() => setShowGuide(!showGuide)}><BookOpen size={14} /> {showGuide ? "Ẩn" : "Hiện"} giải thích phương pháp</button>
      </div>
      {ticker && inst.data && !item && <p className="text-xs text-down">Không tìm thấy mã “{ticker}”.</p>}
      {item?.is_index && <p className="text-xs text-ref">Chỉ số không định giá được theo doanh nghiệp. Hãy chọn một mã cổ phiếu.</p>}

      {showGuide && (
        <Card title="Các phương pháp định giá – giải thích cho người mới" subtitle="Mỗi phương pháp nhìn doanh nghiệp từ một góc; không có phương pháp nào đúng tuyệt đối, vì vậy hệ thống lấy trung vị.">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {Object.entries(METHOD_EXPLAIN).map(([k, v]) => (
              <div key={k} className="rounded-lg bg-card-2 px-3 py-2">
                <div className="text-sm font-semibold">{METHOD_NAMES[k] ?? k}</div>
                <p className="text-xs text-muted mt-0.5">{v}</p>
              </div>
            ))}
          </div>
          <div className="mt-3 text-xs text-muted space-y-1">
            <p><b className="text-text">Ba kịch bản:</b> Thận trọng (tăng trưởng thấp hơn, chiết khấu cao hơn, bội số thấp hơn), Cơ sở (giả định mặc định của hệ thống) và Tích cực (ngược lại). Khoảng cách giữa ba kịch bản cho thấy định giá nhạy với giả định đến mức nào.</p>
            <p><b className="text-text">Biên an toàn:</b> giá hợp lý cao hơn giá thị trường bao nhiêu phần trăm. Biên càng lớn, càng có dư địa cho sai số của ước tính.</p>
            <p><b className="text-text">Bảng độ nhạy:</b> giá hợp lý thay đổi ra sao khi tăng trưởng 5 năm và tỷ lệ chiết khấu lệch khỏi giả định cơ sở.</p>
          </div>
        </Card>
      )}

      {ticker && item && !item.is_index && <ValuationPanel key={ticker} ticker={ticker} explainMethods={showGuide} />}
    </div>
  );
}
