"use client";

// Pinora's search (Ctrl+K): every link, note and checklist whose title,
// link, note, tags or steps hold the words, grouped by board. ↑ ↓ choose,
// Enter opens — a link in a new tab, anything else in its own window.

import { useEffect, useMemo, useRef, useState } from "react";
import { KIND_LABEL, PIN_KINDS, type PinKind } from "@/lib/pinora";
import type { PinListItem } from "@/lib/pinoraStore";
import type { PinBoardRow } from "@/components/PinoraPanel";

const KIND_CHIP: Record<string, string> = {
  link: "bg-slate-100 text-slate-700",
  note: "bg-violet-100 text-violet-900",
  checklist: "bg-amber-100 text-amber-900",
  file: "bg-emerald-100 text-emerald-900",
};

// The search words marked in a line of text.
function Marked({ text, q }: { text: string; q: string }) {
  const words = q.trim().split(/\s+/).filter(Boolean).map((w) => w.replace(/^#/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!words.length) return <>{text}</>;
  const parts = text.split(new RegExp(`(${words.join("|")})`, "gi"));
  return (
    <>
      {parts.map((p, i) =>
        i % 2 ? (
          <mark key={i} className="bg-amber-200 text-inherit rounded-sm">
            {p}
          </mark>
        ) : (
          <span key={i}>{p}</span>
        )
      )}
    </>
  );
}

export default function PinoraSearch({
  boards,
  onClose,
  onOpenItem,
}: {
  boards: PinBoardRow[];
  onClose: () => void;
  onOpenItem: (id: string) => void;
}) {
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<PinKind | null>(null);
  const [results, setResults] = useState<PinListItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!q.trim()) {
      setResults([]);
      return;
    }
    const ctl = new AbortController();
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const qs = new URLSearchParams({ q, take: "50", ...(kind ? { kind } : {}) });
        const res = await fetch(`/api/pinora/items?${qs}`, { signal: ctl.signal });
        const body = await res.json();
        setResults(body.items ?? []);
        setActive(0);
      } catch {
        // a newer search took over
      } finally {
        setSearching(false);
      }
    }, 200);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [q, kind]);

  // Results in board order, those on no board last; `order` is the list ↑ ↓ walk.
  const groups = useMemo(() => {
    const byBoard = new Map<string, PinListItem[]>();
    for (const r of results) {
      const k = r.boardId ?? "";
      byBoard.set(k, [...(byBoard.get(k) ?? []), r]);
    }
    const named = boards.filter((b) => byBoard.has(b.id)).map((b) => ({ label: b.name, items: byBoard.get(b.id)! }));
    const loose = [...byBoard.entries()].filter(([k]) => !k || !boards.some((b) => b.id === k)).flatMap(([, v]) => v);
    return loose.length ? [...named, { label: "ไม่อยู่ในบอร์ด", items: loose }] : named;
  }, [results, boards]);
  const order = groups.flatMap((g) => g.items);

  const open = (it: PinListItem | undefined, newTab = false) => {
    if (!it || it.locked) return;
    // Member data and files go through the server, which checks and logs.
    const href =
      it.kind === "file" ? `/api/pinora/items/${it.id}/file` : it.kind === "link" && it.url ? (it.memberData ? `/api/pinora/items/${it.id}/open` : it.url) : null;
    if (href) {
      window.open(href, "_blank", "noopener,noreferrer");
      if (!newTab) onClose();
    } else {
      onOpenItem(it.id);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, order.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      open(order[active], e.ctrlKey || e.metaKey);
    }
  };

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex justify-center items-start p-4 pt-[10vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="ค้นหาใน Pinora" className="w-full max-w-[760px] bg-white rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[80vh]" onKeyDown={onKeyDown}>
        <div className="flex items-center gap-3 px-5 py-4 border-b border-slate-200">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#5B6675" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <label htmlFor="pinora-q" className="sr-only">
            ค้นหา
          </label>
          <input
            id="pinora-q"
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="ค้นจากชื่อ ลิงก์ แท็ก เนื้อโน้ต และขั้นตอน"
            className="flex-1 min-w-0 text-xl outline-none text-slate-900"
            role="combobox"
            aria-expanded={order.length > 0}
            aria-controls="pinora-results"
            aria-activedescendant={order[active] ? `pinora-r-${order[active].id}` : undefined}
          />
          <button type="button" onClick={onClose} className="font-mono text-xs border border-slate-300 rounded px-1.5 py-0.5 text-slate-600">
            Esc
          </button>
        </div>
        <div className="flex flex-wrap gap-2 px-5 py-3 border-b border-slate-100" role="group" aria-label="ประเภท">
          {[null, ...PIN_KINDS].map((k) => (
            <button
              key={k ?? "all"}
              type="button"
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
              className={`text-sm rounded-full px-4 min-h-[36px] ${kind === k ? "bg-[#16202B] text-white font-semibold" : "border border-slate-300 text-slate-700 bg-white"}`}
            >
              {k ? KIND_LABEL[k] : "ทั้งหมด"}
            </button>
          ))}
        </div>
        <div ref={listRef} id="pinora-results" role="listbox" aria-label="ผลการค้นหา" className="overflow-y-auto p-2.5">
          {!q.trim() ? (
            <p className="px-3 py-6 text-sm text-slate-500 text-center">พิมพ์คำที่จำได้ เช่น หักไม่ได้, statement, #sop</p>
          ) : searching && !results.length ? (
            <p className="px-3 py-6 text-sm text-slate-500 text-center">กำลังค้นหา…</p>
          ) : !results.length ? (
            <p className="px-3 py-6 text-sm text-slate-500 text-center">ไม่พบรายการที่มีคำนี้</p>
          ) : (
            groups.map((g) => (
              <div key={g.label}>
                <div className="text-xs font-semibold text-slate-500 px-3.5 pt-3 pb-1.5">{g.label}</div>
                {g.items.map((it) => {
                  const i = order.indexOf(it);
                  return (
                    <div
                      key={it.id}
                      id={`pinora-r-${it.id}`}
                      data-index={i}
                      role="option"
                      aria-selected={i === active}
                      onMouseEnter={() => setActive(i)}
                      onClick={(e) => open(it, e.ctrlKey || e.metaKey)}
                      className={`flex gap-3.5 items-center px-3.5 py-3 rounded-xl cursor-pointer ${i === active ? "bg-teal-50" : ""}`}
                    >
                      <span className={`text-xs font-semibold px-2 py-0.5 rounded-full shrink-0 ${KIND_CHIP[it.kind]}`}>{KIND_LABEL[it.kind]}</span>
                      <span className="flex-1 min-w-0">
                        <span className="block font-semibold text-slate-900 truncate">
                          <Marked text={it.title} q={q} />
                        </span>
                        <span className="block text-sm text-slate-600 truncate">
                          {it.locked ? (
                            "มีข้อมูลสมาชิก — เปิดได้เฉพาะผู้มีสิทธิ์"
                          ) : (
                            <Marked text={it.context ?? (it.kind === "link" ? it.url ?? "" : it.kind === "file" ? it.fileName ?? "" : it.tags.map((t) => `#${t}`).join(" "))} q={q} />
                          )}
                        </span>
                      </span>
                      {i === active && <span className="font-mono text-xs border border-slate-300 rounded px-1.5 py-0.5 text-slate-600 shrink-0">Enter</span>}
                    </div>
                  );
                })}
              </div>
            ))
          )}
        </div>
        <div className="flex flex-wrap gap-4 items-center px-5 py-3 border-t border-slate-200 bg-slate-50 text-sm text-slate-600">
          <span>
            <kbd className="font-mono text-xs border border-slate-300 rounded px-1.5 bg-white">↑</kbd> <kbd className="font-mono text-xs border border-slate-300 rounded px-1.5 bg-white">↓</kbd> เลือก
          </span>
          <span>
            <kbd className="font-mono text-xs border border-slate-300 rounded px-1.5 bg-white">Enter</kbd> เปิด
          </span>
          <span>
            <kbd className="font-mono text-xs border border-slate-300 rounded px-1.5 bg-white">Ctrl</kbd> <kbd className="font-mono text-xs border border-slate-300 rounded px-1.5 bg-white">Enter</kbd> ลิงก์ในแท็บใหม่ (ค้างหน้าค้นหาไว้)
          </span>
        </div>
      </div>
    </div>
  );
}
