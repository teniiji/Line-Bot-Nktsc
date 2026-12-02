"use client";

// Page controls under a long list: which rows are showing, and previous/next.
export default function Pager({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const button = "px-3 py-1 rounded border border-slate-300 disabled:opacity-40 hover:bg-slate-50";
  return (
    <nav aria-label="แบ่งหน้า" className="flex flex-wrap items-center justify-end gap-2 px-4 py-3 text-sm text-slate-600">
      <span className="num">
        แสดง {from.toLocaleString("th-TH")}–{to.toLocaleString("th-TH")} จาก {total.toLocaleString("th-TH")} รายการ
      </span>
      <button type="button" className={button} disabled={page <= 1} onClick={() => onPage(page - 1)}>
        ก่อนหน้า
      </button>
      <span className="num">
        หน้า {page} / {pages}
      </span>
      <button type="button" className={button} disabled={page >= pages} onClick={() => onPage(page + 1)}>
        ถัดไป
      </button>
    </nav>
  );
}
