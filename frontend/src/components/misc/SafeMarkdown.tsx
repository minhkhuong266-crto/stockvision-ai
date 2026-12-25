"use client";

import { Fragment, type ReactNode } from "react";
import clsx from "clsx";

/**
 * Trình kết xuất "markdown rút gọn" an toàn: chỉ hỗ trợ **đậm**, gạch đầu dòng (-, •, *), tiêu đề (#) và xuống dòng.
 * Không dùng dangerouslySetInnerHTML – mọi thứ được dựng thành React node nên không thể chèn HTML.
 * Các đầu mục kiểu "**[Dữ kiện]**", "**[Nhận định]**", "**[Dự báo]**" được tô màu để tách sự kiện / nhận định / dự báo.
 */

const SECTION_COLORS: { match: RegExp; color: string; label: string }[] = [
  { match: /dữ kiện|mô phỏng|dữ kiện & nhận định/i, color: "var(--blue)", label: "Sự kiện / số liệu" },
  { match: /nhận định/i, color: "var(--ref)", label: "Nhận định" },
  { match: /dự báo/i, color: "#FF8C42", label: "Dự báo" },
];

function sectionColor(label: string): { color: string; label: string } | null {
  for (const s of SECTION_COLORS) if (s.match.test(label)) return { color: s.color, label: s.label };
  return null;
}

/** Tách **đậm** trong một dòng thành các node */
export function inlineBold(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*)/g).filter((p) => p.length > 0);
  return parts.map((p, i) => {
    if (p.startsWith("**") && p.endsWith("**") && p.length >= 4) return <strong key={i}>{p.slice(2, -2)}</strong>;
    return <Fragment key={i}>{p}</Fragment>;
  });
}

type Block = { type: "p"; lines: string[] } | { type: "ul"; items: string[] } | { type: "h"; text: string } | { type: "section"; label: string; rest: string };

function parse(text: string): Block[] {
  const blocks: Block[] = [];
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  let para: string[] = [];
  let list: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ type: "p", lines: para });
    if (list.length) blocks.push({ type: "ul", items: list });
    para = [];
    list = [];
  };
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      flush();
      continue;
    }
    const bullet = /^\s*([-•*]|\d+[.)])\s+(.*)$/.exec(line);
    if (bullet) {
      if (para.length) {
        blocks.push({ type: "p", lines: para });
        para = [];
      }
      list.push(bullet[2]);
      continue;
    }
    if (list.length) {
      blocks.push({ type: "ul", items: list });
      list = [];
    }
    const heading = /^#{1,4}\s+(.*)$/.exec(line);
    if (heading) {
      flush();
      blocks.push({ type: "h", text: heading[1] });
      continue;
    }
    const section = /^\*\*\[([^\]]+)\]([^*]*)\*\*\s*(.*)$/.exec(line.trim());
    if (section) {
      flush();
      blocks.push({ type: "section", label: section[1], rest: `${section[2]}${section[3] ? ` ${section[3]}` : ""}`.trim() });
      continue;
    }
    para.push(line);
  }
  flush();
  return blocks;
}

export function SafeMarkdown({ text, className }: { text: string; className?: string }) {
  const blocks = parse(text);
  return (
    <div className={clsx("prose-sv text-sm leading-relaxed", className)}>
      {blocks.map((b, i) => {
        if (b.type === "h") return <h4 key={i} className="font-semibold mt-2">{inlineBold(b.text)}</h4>;
        if (b.type === "ul")
          return (
            <ul key={i}>
              {b.items.map((it, j) => <li key={j}>{inlineBold(it)}</li>)}
            </ul>
          );
        if (b.type === "section") {
          const sc = sectionColor(b.label);
          return (
            <div key={i} className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className="pill font-semibold" style={sc ? { background: `color-mix(in oklab, ${sc.color} 18%, transparent)`, color: sc.color } : undefined} title={sc?.label}>
                {b.label}
              </span>
              {b.rest && <strong>{b.rest}</strong>}
            </div>
          );
        }
        return (
          <p key={i}>
            {b.lines.map((l, j) => (
              <Fragment key={j}>
                {j > 0 && <br />}
                {inlineBold(l)}
              </Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}

/** Danh sách nhãn đoạn (Dữ kiện/Nhận định/Dự báo) xuất hiện trong văn bản – dùng để hiển thị chú giải. */
export function detectSections(text: string): { label: string; color: string }[] {
  const out: { label: string; color: string }[] = [];
  const re = /\*\*\[([^\]]+)\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const sc = sectionColor(m[1]);
    if (sc && !out.some((o) => o.label === sc.label)) out.push(sc);
  }
  return out;
}
