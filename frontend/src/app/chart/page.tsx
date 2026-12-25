"use client";

import { Suspense, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { getData } from "@/lib/api";
import { DemoBadge, Loading, PageHeader } from "@/components/ui";
import { TechnicalPanel } from "@/components/stock/TechnicalPanel";
import { SignalCard } from "@/components/stock/SignalCard";
import { TickerPicker, useInstrument } from "@/components/stock/TickerPicker";
import type { SignalOut } from "@/components/stock/types";

export default function ChartPage() {
  return (
    <Suspense fallback={<Loading rows={6} />}>
      <ChartInner />
    </Suspense>
  );
}

function ChartInner() {
  const search = useSearchParams();
  const router = useRouter();
  const ticker = (search.get("ticker") ?? "VNINDEX").toUpperCase();
  const pick = useCallback((t: string) => router.replace(`/chart?ticker=${encodeURIComponent(t)}`), [router]);
  const inst = useInstrument(ticker);
  const isIndex = inst.data?.item?.is_index ?? (ticker.startsWith("VN") || ticker.startsWith("HNX") || ticker.startsWith("UPCOM"));
  const sigs = useQuery({ queryKey: ["stock-signals", ticker], queryFn: () => getData<SignalOut[]>(`/api/stocks/${encodeURIComponent(ticker)}/signals`), enabled: !!ticker && !isIndex });
  const latest = sigs.data?.[0] ?? null;

  return (
    <div className="space-y-4">
      <PageHeader title="Biểu đồ kỹ thuật" desc="Nến đa khung thời gian, chỉ báo, hỗ trợ/kháng cự, vùng tích lũy và so sánh sức mạnh với VN-Index." right={<DemoBadge isDemo={inst.data?.meta.is_demo} asOf={inst.data?.meta.as_of} />} />
      <div className="card px-4 py-3">
        <TickerPicker ticker={ticker} onPick={pick} item={inst.data?.item} placeholder="Nhập mã hoặc chỉ số (VNINDEX, VN30, FPT...)" />
        {inst.data && !inst.data.item && <p className="text-xs text-down mt-1">Không tìm thấy mã “{ticker}” trong danh mục.</p>}
      </div>
      <TechnicalPanel key={ticker} ticker={ticker} signal={latest} height={560} showCompare />
      {latest && (
        <div className="card p-4">
          <div className="text-sm font-semibold mb-2">Tín hiệu mới nhất của {ticker} (đường giá trên biểu đồ)</div>
          <SignalCard s={latest} compact />
        </div>
      )}
    </div>
  );
}
