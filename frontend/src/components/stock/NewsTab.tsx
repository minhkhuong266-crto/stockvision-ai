"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { ExternalLink } from "lucide-react";
import { getData } from "@/lib/api";
import { CATEGORY_LABELS, fmtDateTime, SENTIMENT_LABELS } from "@/lib/format";
import { Badge, Card, Empty, ErrorBox, Loading } from "@/components/ui";
import type { NewsItem } from "./types";

const SENT_COLOR: Record<string, string> = { positive: "var(--up)", negative: "var(--down)", neutral: "var(--muted)" };

export function NewsTab({ ticker, sector }: { ticker: string; sector?: string }) {
  const q = useQuery({ queryKey: ["stock-news", ticker], queryFn: () => getData<NewsItem[]>(`/api/stocks/${encodeURIComponent(ticker)}/news`) });
  const [filter, setFilter] = useState<"all" | "positive" | "negative" | "neutral">("all");
  if (q.isLoading) return <Loading rows={6} />;
  if (q.error) return <ErrorBox error={q.error} />;
  const items = q.data ?? [];
  const shown = filter === "all" ? items : items.filter((n) => n.sentiment === filter);
  const direct = items.filter((n) => n.tickers?.includes(ticker)).length;
  const counts = { positive: items.filter((n) => n.sentiment === "positive").length, negative: items.filter((n) => n.sentiment === "negative").length, neutral: items.filter((n) => n.sentiment === "neutral").length };

  return (
    <Card
      title={`Tin tức liên quan (${items.length})`}
      subtitle={`${direct} tin nhắc trực tiếp ${ticker}${sector ? `, còn lại là tin ngành ${sector}` : ""} · tin trùng đã được loại khi nạp (theo tiêu đề + ngày đăng) · cảm xúc và mức tác động do bộ luật tự động gán`}
      right={
        <div className="flex gap-1">
          {(["all", "positive", "neutral", "negative"] as const).map((k) => (
            <button key={k} onClick={() => setFilter(k)} className={clsx("px-2 py-1 rounded-md text-xs", filter === k ? "bg-brand/20 text-brand font-semibold" : "text-muted hover:bg-card-2")}>
              {k === "all" ? "Tất cả" : SENTIMENT_LABELS[k]} {k !== "all" && <span className="opacity-70">({counts[k]})</span>}
            </button>
          ))}
        </div>
      }
    >
      {shown.length === 0 && <Empty text="Không có tin phù hợp" />}
      <div className="divide-y divide-border">
        {shown.map((n) => (
          <article key={n.id} className="py-3 first:pt-0">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] mb-1">
              {n.sentiment && <Badge color={SENT_COLOR[n.sentiment] ?? "var(--muted)"}>{SENTIMENT_LABELS[n.sentiment] ?? n.sentiment}</Badge>}
              {n.impact !== null && <span className="pill bg-card-2" title="Mức tác động 1–3">Tác động {"●".repeat(Math.max(1, Math.min(3, Math.round(n.impact))))}{"○".repeat(3 - Math.max(1, Math.min(3, Math.round(n.impact))))}</span>}
              {n.category && <span className="pill bg-card-2">{CATEGORY_LABELS[n.category] ?? n.category}</span>}
              <span className="text-muted">{n.source} · {fmtDateTime(n.published_at)}</span>
              {n.is_demo && <span className="text-ref">DEMO</span>}
            </div>
            <h4 className="text-sm font-semibold leading-snug">
              {n.url ? <a href={n.url} target="_blank" rel="noreferrer" className="hover:text-brand inline-flex items-start gap-1">{n.title}<ExternalLink size={12} className="mt-1 shrink-0" /></a> : n.title}
            </h4>
            {n.summary && <p className="text-xs text-muted mt-1">{n.summary}</p>}
            {n.analysis && (n.analysis.short_term || n.analysis.long_term) && (
              <div className="text-[11px] mt-1.5 grid md:grid-cols-2 gap-x-4 gap-y-0.5">
                {n.analysis.short_term && <div><span className="text-muted">Ngắn hạn: </span>{n.analysis.short_term}</div>}
                {n.analysis.long_term && <div><span className="text-muted">Dài hạn: </span>{n.analysis.long_term}</div>}
              </div>
            )}
            {n.tickers && n.tickers.length > 1 && <div className="text-[11px] text-muted mt-1">Mã liên quan: {n.tickers.join(", ")}</div>}
          </article>
        ))}
      </div>
    </Card>
  );
}
