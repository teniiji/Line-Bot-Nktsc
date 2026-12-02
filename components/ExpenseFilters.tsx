"use client";

import { useEffect, useState } from "react";
import { STAFF_CATEGORIES } from "@/lib/categories";
import DateField from "@/components/DateField";
import {
  cooperativeToday,
  endOfMonth,
  shiftDay,
  startOfMonth,
} from "@/lib/cooperativeClock";

export interface Filters {
  category: string;
  from: string;
  to: string;
  // "" = ทั้งหมด, "false" = รอยืนยันตัวตน (คิวตรวจสอบ), "true" = ยืนยันแล้ว
  verified: string;
  // Free text: name, member number, account, reference, amount — see
  // searchConditions in lib/expenseFilters.ts.
  q: string;
}

interface ExpenseFiltersProps {
  filters: Filters;
  onChange: (filters: Filters) => void;
}

// Every preset is a cooperative day, never the device's own.
//
// These used to mix the two. "วันนี้" was the UTC day, so between midnight
// and seven in the morning it asked for yesterday; "เดือนนี้" built local
// month boundaries and then converted them to UTC, so on a phone in Thailand
// it began on the last day of the month before. See lib/cooperativeClock.ts —
// a day here means the day it is in Nong Khai, whatever the device is set to.
const DATE_PRESETS: { label: string; range: () => { from: string; to: string } }[] = [
  {
    label: "วันนี้",
    range: () => {
      const today = cooperativeToday();
      return { from: today, to: today };
    },
  },
  {
    label: "เดือนนี้",
    range: () => {
      const today = cooperativeToday();
      return { from: startOfMonth(today), to: endOfMonth(today) };
    },
  },
  {
    label: "เดือนที่แล้ว",
    range: () => {
      // The day before this month began is the last day of the one before it.
      const lastDay = shiftDay(startOfMonth(cooperativeToday()), -1);
      return { from: startOfMonth(lastDay), to: lastDay };
    },
  },
  {
    label: "7 วันล่าสุด",
    range: () => {
      const today = cooperativeToday();
      return { from: shiftDay(today, -6), to: today };
    },
  },
];

export default function ExpenseFilters({
  filters,
  onChange,
}: ExpenseFiltersProps) {
  const hasActiveFilters =
    filters.category !== "All" || filters.from || filters.to || filters.verified || filters.q;

  // Typed into locally and handed on once the typing pauses, so each
  // keystroke is not a round trip for the list and its totals.
  const [searchText, setSearchText] = useState(filters.q);
  useEffect(() => {
    setSearchText(filters.q);
  }, [filters.q]);
  useEffect(() => {
    if (searchText === filters.q) return;
    const timer = setTimeout(() => onChange({ ...filters, q: searchText }), 300);
    return () => clearTimeout(timer);
    // Only the typing starts the wait.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchText]);

  return (
    <div className="bg-white rounded-lg shadow p-4 space-y-3">
      <div>
        <input
          type="search"
          aria-label="ค้นหาธุรกรรม"
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          placeholder="🔍 ค้นหา ชื่อ เลขสมาชิก เลขบัญชี เลขอ้างอิง จำนวนเงิน"
          className="w-full border border-slate-300 rounded px-3 py-2"
        />
        {filters.q && (filters.from || filters.to) && (
          <p className="text-xs text-slate-500 mt-1">
            ค้นหาเฉพาะช่วงวันที่ที่เลือกด้านล่าง ·{" "}
            <button
              type="button"
              onClick={() => onChange({ ...filters, from: "", to: "" })}
              className="text-sky-700 underline"
            >
              ค้นทุกวันที่
            </button>
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {DATE_PRESETS.map((preset) => (
          <button
            key={preset.label}
            type="button"
            onClick={() => onChange({ ...filters, ...preset.range() })}
            className="text-xs px-3 py-1.5 border border-slate-300 rounded-full hover:bg-slate-50"
          >
            {preset.label}
          </button>
        ))}
        <button
          type="button"
          onClick={() =>
            onChange({
              ...filters,
              verified: filters.verified === "false" ? "" : "false",
            })
          }
          className={`text-xs px-3 py-1.5 border rounded-full ${
            filters.verified === "false"
              ? "border-amber-500 bg-amber-50 text-amber-700 font-medium"
              : "border-slate-300 hover:bg-slate-50"
          }`}
        >
          ⚠️ คิวตรวจสอบ (รอยืนยันตัวตน)
        </button>
      </div>

      <div className="flex flex-wrap gap-3 items-end">
        <div className="w-full sm:w-auto">
          <label className="block text-sm text-slate-600 mb-1">หมวดหมู่</label>
          <select
            aria-label="หมวดหมู่"
            value={filters.category}
            onChange={(e) => onChange({ ...filters, category: e.target.value })}
            className="w-full sm:w-auto border border-slate-300 rounded px-3 py-2"
          >
            <option value="All">ทั้งหมด</option>
            {STAFF_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div className="w-full sm:w-auto">
          <label className="block text-sm text-slate-600 mb-1">สถานะยืนยันตัวตน</label>
          <select
            aria-label="สถานะยืนยันตัวตน"
            value={filters.verified}
            onChange={(e) => onChange({ ...filters, verified: e.target.value })}
            className="w-full sm:w-auto border border-slate-300 rounded px-3 py-2"
          >
            <option value="">ทั้งหมด</option>
            <option value="false">รอยืนยัน</option>
            <option value="true">ยืนยันแล้ว</option>
          </select>
        </div>
        <DateField
          label="ตั้งแต่วันที่"
          value={filters.from}
          onChange={(from) => onChange({ ...filters, from })}
          className="w-full sm:w-auto border border-slate-300 rounded px-3 py-2"
        />
        <DateField
          label="ถึงวันที่"
          value={filters.to}
          onChange={(to) => onChange({ ...filters, to })}
          className="w-full sm:w-auto border border-slate-300 rounded px-3 py-2"
        />
        {hasActiveFilters && (
          <button
            onClick={() =>
              onChange({ category: "All", from: "", to: "", verified: "", q: "" })
            }
            className="text-sm text-slate-600 underline px-2 py-2"
          >
            ล้างตัวกรอง
          </button>
        )}
      </div>
    </div>
  );
}
