"use client";

import { useEffect, useRef, useState } from "react";
import { looksLikeName } from "@/lib/memberSearch";

// A member-number box that also finds members by name: type digits and it is
// the number as before; type a name (any Thai letters) and the register's
// matches drop down beneath it — pick one (click, or ↑ ↓ and Enter) and the
// box holds that member's number.

interface Match {
  memberNumber: string;
  memberName: string | null;
  unitName: string | null;
}

const SEARCH_DEBOUNCE_MS = 250;

export default function MemberSearchInput({
  value,
  onChange,
  onKeyDown,
  placeholder = "เลขสมาชิก หรือพิมพ์ชื่อค้นหา",
  autoFocus,
  className = "",
}: {
  value: string;
  onChange: (value: string) => void;
  // Keys the list does not take (Enter with nothing highlighted, Escape with
  // the list closed) go on to the form.
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  placeholder?: string;
  autoFocus?: boolean;
  className?: string;
}) {
  const [matches, setMatches] = useState<Match[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [searching, setSearching] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const q = value.trim();
    if (!looksLikeName(q)) {
      setMatches([]);
      setOpen(false);
      return;
    }
    let live = true;
    setSearching(true);
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/enrollments/member?q=${encodeURIComponent(q)}`);
        const body = await res.json();
        if (!live) return;
        setMatches((body.data ?? []).slice(0, 10));
        setActive(0);
        setOpen(true);
      } catch {
        if (live) setMatches([]);
      } finally {
        if (live) setSearching(false);
      }
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [value]);

  // Clicking elsewhere closes the list.
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const pick = (m: Match) => {
    onChange(m.memberNumber);
    setOpen(false);
    setMatches([]);
  };

  const listOpen = open && looksLikeName(value);

  return (
    <div ref={box} className="relative inline-block">
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (listOpen && matches.length) {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              return setActive((i) => (i + 1) % matches.length);
            }
            if (e.key === "ArrowUp") {
              e.preventDefault();
              return setActive((i) => (i - 1 + matches.length) % matches.length);
            }
            if (e.key === "Enter") {
              e.preventDefault();
              return pick(matches[active]);
            }
          }
          if (listOpen && e.key === "Escape") return setOpen(false);
          onKeyDown?.(e);
        }}
        placeholder={placeholder}
        aria-label="เลขสมาชิก หรือชื่อสมาชิก"
        role="combobox"
        aria-expanded={listOpen}
        aria-autocomplete="list"
        autoFocus={autoFocus}
        className={className}
      />
      {listOpen && (
        <ul
          role="listbox"
          className="absolute z-20 left-0 mt-1 w-96 max-h-72 overflow-auto bg-white border border-slate-200 rounded shadow-lg text-sm"
        >
          {searching && matches.length === 0 ? (
            <li className="px-3 py-2 text-slate-500">กำลังค้นหา…</li>
          ) : matches.length === 0 ? (
            <li className="px-3 py-2 text-slate-500">ไม่พบชื่อนี้ในทะเบียนสมาชิก</li>
          ) : (
            matches.map((m, i) => (
              <li
                key={m.memberNumber}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(m);
                }}
                onMouseEnter={() => setActive(i)}
                className={`px-3 py-1.5 cursor-pointer ${i === active ? "bg-sky-50" : ""}`}
              >
                <span className="num font-medium">{m.memberNumber}</span> {m.memberName ?? ""}
                {m.unitName && <span className="block text-xs text-slate-500">{m.unitName}</span>}
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
