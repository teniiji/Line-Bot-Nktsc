import { aliasKey } from "./deductionFileMatch";
import { detectSheetColumns, readCell, readNumber } from "./sheetColumns";
import { isPlausibleMemberNumber, memberNumberKey } from "./memberNumber";

// A unit's รายการหัก file can carry a สรุป page: the unit's figures by line —
// ข้าราชการ, ลูกจ้าง, บำนาญ เขต 1, รวม — typed or worked out from the other
// pages. The หนังสือขอความอนุเคราะห์หักเงิน takes its rows from there
// (lib/deductionLetter.ts): a main unit's one file holds what the letter
// splits into several rows.
//
// The page has no fixed layout (เขต1 has its figures in C, สพม. in B, with
// codes or none before the name), so every row that has words and a number
// is a line: its words the label, its numbers in order (a page can have
// สหกรณ์, สสค and รวม side by side; a letter row names which it takes). A
// formula the file kept no result for has no number here.

export interface SummaryLine {
  label: string;
  // The label without its month and year, to find the same line next month.
  key: string;
  // Every number on the line, left to right.
  amounts: number[];
}

export const isSummarySheet = (name: string) => /สรุป/.test(name) && !/ไม่ได้/.test(name);

const numeric = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && /^\s*-?[\d,]+(\.\d+)?\s*$/.test(v)) {
    const n = Number(v.replace(/[,\s]/g, ""));
    return Number.isFinite(n) ? n : null;
  }
  return null;
};

export function lineKey(label: string): string {
  return aliasKey(label).replace(/\s+/g, "");
}

export function summaryLines(rows: unknown[][]): SummaryLine[] {
  const out: SummaryLine[] = [];
  const seen = new Map<string, number>();
  for (const row of rows) {
    let label = "";
    const amounts: number[] = [];
    for (const cell of row) {
      const n = numeric(cell);
      if (n !== null) {
        amounts.push(Math.round(n * 100) / 100);
        continue;
      }
      if (typeof cell === "string") {
        const text = cell.replace(/\s+/g, " ").trim();
        // Words, not a code or a date.
        if (/[ก-๙A-Za-z]/.test(text) && text.length > label.length) label = text;
      }
    }
    if (!label || amounts.length === 0) continue;
    let key = lineKey(label);
    if (!key) continue;
    // The same words twice on the page: told apart by order.
    const count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);
    if (count > 1) {
      label = `${label} (${count})`;
      key = `${key}#${count}`;
    }
    out.push({ label: `สรุป: ${label}`, key, amounts });
  }
  return out;
}

// What a stored DeductionUnitFile.summary holds, checked.
export function parseSummary(value: unknown): SummaryLine[] | null {
  if (!Array.isArray(value)) return null;
  return value
    .filter((l): l is Record<string, unknown> => !!l && typeof l === "object")
    .filter((l) => typeof l.label === "string" && typeof l.key === "string" && Array.isArray(l.amounts))
    .map((l) => ({
      label: l.label as string,
      key: l.key as string,
      amounts: (l.amounts as unknown[]).filter((n): n is number => typeof n === "number" && Number.isFinite(n)),
    }));
}

// ---------------------------------------------------------------------------
// The blocks of a unit's main page. Many files have no สรุป page but keep
// their members in blocks — the school's staff, a subtotal, a heading
// "บำนาญ …", the pensioners, a subtotal (ศึกษาธิการ จ.บึงกาฬ, จ่ายตรง, the
// วิทยาลัยเทคนิค) — and the letter splits them the same way. Each block is a
// line: its heading (or ช่วงที่ 1 for the first, which has none) and the sum
// of its members' amounts, worked out here rather than taken from the
// subtotal, which a file saved without calculating has no value for.


export function blockLines(rows: unknown[][]): SummaryLine[] {
  const reading = detectSheetColumns(rows);
  const { memberNumber: memberCol, expected: amountCol } = reading.mapping;
  if (memberCol === undefined || amountCol === undefined) return [];

  const blocks: { heading: string; sum: number; members: number }[] = [];
  let current: { heading: string; sum: number; members: number } | null = null;
  let heading = "";
  for (const row of rows.slice(reading.firstDataRow)) {
    if (!row) continue;
    const number = memberNumberKey(readCell(row[memberCol]));
    if (number && isPlausibleMemberNumber(number)) {
      if (!current) {
        current = { heading, sum: 0, members: 0 };
        blocks.push(current);
        heading = "";
      }
      current.sum += readNumber(row[amountCol]) ?? 0;
      current.members += 1;
      continue;
    }
    const cells = row.map((c) => readCell(c)).filter(Boolean);
    if (cells.length === 0) continue;
    // A subtotal or a heading ends the block; a heading names the next.
    current = null;
    const words = cells.filter((c) => /[ก-๙]/.test(c) && !/^(รวม|ยอดรวม)/.test(c.replace(/\s+/g, "")));
    if (words.length > 0) heading = words.sort((a, b) => b.length - a.length)[0].replace(/\s+/g, " ").trim();
  }
  if (blocks.length < 2) return [];
  return blocks.map((b, i) => {
    const label = b.heading ? `ช่วง ${b.heading}` : `ช่วงที่ ${i + 1}`;
    return { label, key: `ช่วง:${lineKey(b.heading || String(i + 1))}`, amounts: [Math.round(b.sum * 100) / 100] };
  });
}

// Every line a file offers its letter: its สรุป page, then the blocks of its
// main page.
export function fileLines(summaryRows: unknown[][] | null, mainRows: unknown[][] | null): SummaryLine[] {
  return [...(summaryRows ? summaryLines(summaryRows) : []), ...(mainRows ? blockLines(mainRows) : [])];
}
