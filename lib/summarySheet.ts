import { aliasKey } from "./deductionFileMatch";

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
    out.push({ label, key, amounts });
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
