// หนังสือขอความอนุเคราะห์หักเงิน: the letter that goes to each agency with
// its month's รายการหัก, asking it to deduct from its staff's pay and send
// the money to the cooperative's account.
//
// Until now staff kept last month's 60-odd letters in one Word file and
// edited them by hand: the number, the date, the month, every amount and the
// amount in words. Copies drifted — December's file still had letters with a
// งวด of สิงหาคม or ตุลาคม, numbers from earlier years, and 477- for 447-.
// Here each letter is kept once (DeductionLetter) and its amounts come from
// the round's own files: a row of the table names the units whose files make
// up its figure.
//
// No database or Word here: the routes load and save, lib/deductionLetterDocx
// lays the letters out.

import { parseDeductionPeriod } from "./deductionPeriod";
import { thaiBahtText } from "./thaiBahtText";
import type { SummaryLine } from "./summarySheet";

export const LETTER_SUBJECT = "ขอความอนุเคราะห์หักเงินงวดรายเดือนของข้าราชการในสังกัดที่เป็นสมาชิกสหกรณ์";
export const COOP_ACCOUNT_NAME = "สหกรณ์ออมทรัพย์ครูหนองคาย จำกัด";
export const DEFAULT_SIGNER = { name: "นางจิรัชญา  รัตนะ", title: "ผู้จัดการสหกรณ์ออมทรัพย์ครูหนองคาย จำกัด" };
export const LETTER_CONTACT = [
  "ฝ่ายสินเชื่อ",
  "โทร. 0-4241-1334, 0-4242-0495, 0-4242-0746 ต่อ 102 - 105",
  "Email : nktsc.org@gmail.com\tLine : @nktsc",
  "Website : http//www.nktscoop.com",
];

const THAI_MONTHS = [
  "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
  "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม",
];

// A line of a unit's สรุป page (lib/summarySheet.ts), found again each month
// by its key.
export interface LineRef {
  unit: string;
  key: string;
  label: string;
  // Which of the line's numbers (0 = first).
  col: number;
}

export interface LetterRowSpec {
  // "ข้าราชการ", "บำนาญ เขต 1"; empty for a letter with one amount.
  label: string;
  // The round's units whose files' totals add up to this row…
  units: string[];
  // …and lines of units' สรุป pages that do: a main unit's one file holds
  // ข้าราชการ, ลูกจ้าง and บำนาญ on separate lines there.
  lines: LineRef[];
}

export interface LetterSpec {
  id: string;
  position: number;
  recipient: string;
  body: string;
  account: string;
  rows: LetterRowSpec[];
}

const clean = (s: unknown) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim() : "");

export function parseRows(value: unknown): LetterRowSpec[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((r): r is Record<string, unknown> => !!r && typeof r === "object")
    .map((r) => ({
      label: clean(r.label),
      units: Array.isArray(r.units) ? Array.from(new Set(r.units.map(clean).filter(Boolean))) : [],
      lines: Array.isArray(r.lines)
        ? (r.lines as Record<string, unknown>[])
            .filter((l) => l && typeof l === "object")
            .map((l) => ({
              unit: clean(l.unit),
              key: typeof l.key === "string" ? l.key : "",
              label: clean(l.label),
              col: typeof l.col === "number" && Number.isInteger(l.col) && l.col >= 0 ? l.col : 0,
            }))
            .filter((l, i, all) => l.unit && l.key && all.findIndex((x) => x.unit === l.unit && x.key === l.key && x.col === l.col) === i)
        : [],
    }));
}

// A letter as sent by the edit form, checked. A reason in Thai when it will
// not do.
export function checkLetterInput(
  input: unknown
): { ok: true; letter: Omit<LetterSpec, "id" | "position"> } | { ok: false; error: string } {
  const b = (input ?? {}) as Record<string, unknown>;
  const recipient = clean(b.recipient);
  const body = clean(b.body);
  const account = clean(b.account);
  const rows = parseRows(b.rows);
  if (!recipient) return { ok: false, error: "ต้องระบุว่าเรียนใคร" };
  if (!body) return { ok: false, error: "ต้องมีข้อความในหนังสือ" };
  if (!account) return { ok: false, error: "ต้องระบุเลขที่บัญชี" };
  if (rows.length === 0) return { ok: false, error: "ต้องมีอย่างน้อย 1 แถวในตาราง" };
  if (rows.length > 1 && rows.some((r) => !r.label)) return { ok: false, error: "ตารางหลายแถวต้องมีชื่อทุกแถว (ข้าราชการ, บำนาญ …)" };
  if (recipient.length > 300 || body.length > 3000 || account.length > 100) return { ok: false, error: "ข้อความยาวเกินไป" };
  return { ok: true, letter: { recipient, body, account, rows } };
}

// The cooperative's accounts at กรุงไทย: หนองคาย 413, and สาขาบึงกาฬ, which the
// letters write as 447- and as 477- (both are the cooperative's, staff
// confirmed). An account not one of these is shown to staff before anything
// is printed.
export const KNOWN_ACCOUNTS = ["413-1-00127-6", "447-0-32262-8", "477-0-32262-8"];
export function accountProblem(account: string): string | null {
  return KNOWN_ACCOUNTS.some((a) => account.replace(/\s+/g, " ").startsWith(a))
    ? null
    : `เลขที่บัญชี "${account}" ไม่ใช่บัญชีของสหกรณ์ (${KNOWN_ACCOUNTS.join(", ")})`;
}

// ---------------------------------------------------------------------------
// The round's amounts.

export interface RoundFile {
  unitName: string;
  amount: number | null;
  // Its lines (สรุป page, blocks of the main page); empty with none.
  summary: SummaryLine[];
  // A file is in place, whether or not its total could be read.
  hasFile?: boolean;
}

export interface RowAmount extends LetterRowSpec {
  amount: number | null;
  // Why there is no amount, for staff to put right or type in.
  problem: string | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

const money = (n: number) => n.toLocaleString("th-TH", { minimumFractionDigits: 2 });

// Each row's amount: the sum of its units' files and its สรุป lines in this
// round. A unit's file total that two rows of one letter share (one file
// holding ข้าราชการ and บำนาญ together, with no สรุป page to split it) cannot
// be split here, so those rows are left for staff, with the file's total to
// check their figures against.
export function rowAmounts(letter: Pick<LetterSpec, "rows">, files: RoundFile[]): RowAmount[] {
  const byName = new Map(files.map((f) => [f.unitName, f]));
  const uses = new Map<string, number>();
  for (const r of letter.rows) for (const u of r.units) uses.set(u, (uses.get(u) ?? 0) + 1);
  return letter.rows.map((r) => {
    if (r.units.length === 0 && r.lines.length === 0) return { ...r, amount: null, problem: "ยังไม่ได้เลือกหน่วยงาน" };
    let sum = 0;
    for (const l of r.lines) {
      const f = byName.get(l.unit);
      if (!f) return { ...r, amount: null, problem: `ไม่มี "${l.unit}" ในรอบนี้` };
      if (f.amount === null && f.summary.length === 0) return { ...r, amount: null, problem: `"${l.unit}" ยังไม่มีไฟล์` };
      const value = f.summary.find((x) => x.key === l.key)?.amounts[l.col];
      if (value === undefined) return { ...r, amount: null, problem: `ไม่พบบรรทัด "${l.label}" ในชีทสรุปของ "${l.unit}"` };
      sum += value;
    }
    for (const u of r.units) {
      const f = byName.get(u);
      if (!f) return { ...r, amount: null, problem: `ไม่มี "${u}" ในรอบนี้` };
      if (f.amount === null) {
        return {
          ...r,
          amount: null,
          problem: f.hasFile ? `อ่านยอดจากไฟล์ "${u}" ไม่ได้ — พิมพ์ยอดเอง` : `"${u}" ยังไม่มีไฟล์`,
        };
      }
      if ((uses.get(u) ?? 0) > 1) {
        return { ...r, amount: null, problem: `ยอดอยู่รวมในไฟล์ "${u}" (${money(f.amount)}) — ใส่ยอดแยกแถวนี้เอง หรือเลือกบรรทัดในชีทสรุป` };
      }
      sum += f.amount;
    }
    return { ...r, amount: round2(sum), problem: null };
  });
}

// ---------------------------------------------------------------------------
// Matching a letter brought in from last month's Word file to the files of
// that month's round, by amount: a row whose figure is exactly one unit's
// file total is that unit's; else exactly one line of a unit's สรุป page;
// a letter whose rows are neither, but whose total is one file's, is that
// file holding all its rows. Amounts two places share are not guessed.

export interface ImportedRow {
  label: string;
  amount: number | null;
}

export interface RowSources {
  units: string[];
  lines: LineRef[];
}

export function guessSources(rows: ImportedRow[], files: RoundFile[], taken: Set<string> = new Set()): RowSources[] {
  const same = (a: number, b: number) => Math.abs(a - b) < 0.005;
  const usable = (amount: number | null): amount is number => amount !== null && amount > 0;
  const fileFor = (amount: number | null) => {
    if (!usable(amount)) return null;
    const hits = files.filter((f) => f.amount !== null && same(f.amount, amount) && !taken.has(f.unitName));
    return hits.length === 1 ? hits[0].unitName : null;
  };
  const lineFor = (amount: number | null): LineRef | null => {
    if (!usable(amount)) return null;
    // One hit per line: a สรุป page often repeats the figure along its line
    // (สหกรณ์ … ส่วนต่าง), which is the same line, not two places — its first
    // column is taken.
    const hits = files.flatMap((f) =>
      f.summary.flatMap((l) => {
        const col = l.amounts.findIndex((n, c) => same(n, amount) && !taken.has(`${f.unitName}\u0000${l.key}\u0000${c}`));
        return col < 0 ? [] : [{ unit: f.unitName, key: l.key, label: l.label, col }];
      })
    );
    // The same figure twice in one file — a สรุป line and the block it sums
    // — is one place: the first (the สรุป page) is taken.
    return hits.length > 0 && hits.every((h) => h.unit === hits[0].unit) ? hits[0] : null;
  };
  const take = (s: RowSources) => {
    s.units.forEach((u) => taken.add(u));
    s.lines.forEach((l) => taken.add(`${l.unit}\u0000${l.key}\u0000${l.col}`));
    return s;
  };

  const each: RowSources[] = rows.map((r) => {
    const unit = fileFor(r.amount);
    if (unit) return { units: [unit], lines: [] };
    const line = lineFor(r.amount);
    return line ? { units: [], lines: [line] } : { units: [], lines: [] };
  });
  const found = (s: RowSources) => s.units.length + s.lines.length > 0;
  if (each.every(found) || rows.length === 1) return each.map(take);
  const whole = fileFor(rows.reduce((s, r) => s + (r.amount ?? 0), 0));
  if (whole) {
    taken.add(whole);
    return rows.map(() => ({ units: [whole], lines: [] }));
  }
  return each.map(take);
}

// ---------------------------------------------------------------------------
// The words of one month's letters.

export interface MadeLetter {
  letterNo: string;
  letterDate: string;
  enclosure: string;
  recipient: string;
  body: string;
  payDate: string;
  account: string;
  // One row with an empty label: a single amount, on the account's line.
  rows: { label: string; amount: number }[];
  total: number;
  totalText: string;
  signerName: string;
  signerTitle: string;
}

export function thaiDate(iso: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${d}  ${THAI_MONTHS[mo - 1]}  ${y + 543}`;
}

export interface MakeInput {
  period: string;
  firstNumber: number;
  letterDate: string;
  payDay: number;
  signerName: string;
  signerTitle: string;
  letters: { recipient: string; body: string; account: string; rows: { label: string; amount: number }[] }[];
}

export function makeLetters(input: MakeInput): { ok: true; letters: MadeLetter[] } | { ok: false; error: string } {
  const period = parseDeductionPeriod(input.period);
  if (!period) return { ok: false, error: "รอบไม่ถูกต้อง" };
  const date = thaiDate(input.letterDate);
  if (!date) return { ok: false, error: "วันที่หนังสือไม่ถูกต้อง" };
  if (!Number.isInteger(input.firstNumber) || input.firstNumber < 1) return { ok: false, error: "เลขที่หนังสือไม่ถูกต้อง" };
  if (!Number.isInteger(input.payDay) || input.payDay < 1 || input.payDay > 31) return { ok: false, error: "วันที่งวดไม่ถูกต้อง" };
  if (input.letters.length === 0) return { ok: false, error: "ไม่ได้เลือกหนังสือฉบับใด" };
  const month = `${THAI_MONTHS[period.month - 1]}  ${period.year}`;
  const letters: MadeLetter[] = [];
  for (const [i, l] of input.letters.entries()) {
    const bad = l.rows.find((r) => !Number.isFinite(r.amount) || r.amount < 0);
    if (bad) return { ok: false, error: `${l.recipient}: ยอด${bad.label ? ` "${bad.label}"` : ""} ไม่ถูกต้อง` };
    const total = round2(l.rows.reduce((s, r) => s + r.amount, 0));
    letters.push({
      letterNo: `${input.firstNumber + i} / ${period.year}`,
      letterDate: date,
      enclosure: `รายการหักประจำเดือน${month}`,
      recipient: l.recipient,
      body: l.body,
      payDate: `งวดวันที่  ${input.payDay}  ${month}`,
      account: l.account,
      rows: l.rows.map((r) => ({ label: r.label, amount: round2(r.amount) })),
      total,
      totalText: `(${thaiBahtText(total)})`,
      signerName: input.signerName.trim() || DEFAULT_SIGNER.name,
      signerTitle: input.signerTitle.trim() || DEFAULT_SIGNER.title,
    });
  }
  return { ok: true, letters };
}

// The day letters are dated by default: the first of the round's month.
export function defaultLetterDate(period: string): string {
  const p = parseDeductionPeriod(period);
  if (!p) return "";
  return `${p.year - 543}-${String(p.month).padStart(2, "0")}-01`;
}

// ---------------------------------------------------------------------------
// Suggesting a unit for a letter by name, for the rows the amounts did not
// match (a letter kept by hand whose figure was a month out of date). Unit
// names are written short — ร.ร., ทต., สพป. นค — and the letter's เรียน in full
// with the head's title, so both are spelled out the same way and compared
// by the pairs of letters they share. Only ranks the choices; staff pick.

const SPELLED: [RegExp, string][] = [
  [/ร\.?\s?ร\./g, "โรงเรียน"],
  [/ท\.?\s?ต\./g, "เทศบาลตำบล"],
  [/ท\.?\s?ม\./g, "เทศบาลเมือง"],
  [/ทต\b|ทต(?=[ก-๙])/g, "เทศบาลตำบล"],
  [/อบจ\.?/g, "องค์การบริหารส่วนจังหวัด"],
  [/วท\.?/g, "วิทยาลัยเทคนิค"],
  [/วษ\.?|(วิทยาลัย)?อาชีวะ?(?!ศึกษา)/g, "วิทยาลัยอาชีวศึกษา"],
  [/สพป\.?/g, "สำนักงานเขตพื้นที่การศึกษาประถมศึกษา"],
  [/สพม\.?/g, "สำนักงานเขตพื้นที่การศึกษามัธยมศึกษา"],
  [/ศธจ\.?/g, "ศึกษาธิการจังหวัด"],
  [/สกร\.?/g, "สำนักงานส่งเสริมการเรียนรู้ประจำจังหวัด"],
  [/ศกศ\.?|ศูนย์ฯ/g, "ศูนย์การศึกษาพิเศษ"],
  [/\bนค\.?|(?<=[\s.])นค(?=[\s.]|$)/g, "หนองคาย"],
  [/\bบก\.?(?=[\s.]|$)|(?<=[\s.])บก(?=[\s.]|$)/g, "บึงกาฬ"],
];
const TITLES = /^(ผู้อำนวยการ|นายกเทศมนตรี|นายก|ผู้ว่าราชการจังหวัด)/;

export function spellName(name: string): string {
  let s = name.replace(/\s+/g, " ").trim();
  for (const [re, full] of SPELLED) s = s.replace(re, full);
  return s.replace(TITLES, "").replace(/จังหวัด|ประจำ/g, "").replace(/[\s.()\-_,]/g, "");
}

function pairs(s: string): Map<string, number> {
  const m = new Map<string, number>();
  for (let i = 0; i < s.length - 1; i++) {
    const p = s.slice(i, i + 2);
    m.set(p, (m.get(p) ?? 0) + 1);
  }
  return m;
}

// 0–1: how much of the two names' letter pairs they share (Dice).
export function nameScore(a: string, b: string): number {
  const x = pairs(spellName(a));
  const y = pairs(spellName(b));
  let shared = 0;
  let total = 0;
  for (const [p, n] of x) {
    shared += Math.min(n, y.get(p) ?? 0);
    total += n;
  }
  for (const n of y.values()) total += n;
  return total === 0 ? 0 : (2 * shared) / total;
}

// The units most like a letter's เรียน (and the row's label, which names
// บำนาญ or ลูกจ้าง where the letter has several), best first.
export function suggestUnits(recipient: string, rowLabel: string, units: string[], limit = 6): string[] {
  const wanted = `${recipient} ${rowLabel}`;
  return units
    .map((u) => ({ u, s: nameScore(wanted, u) }))
    .filter((x) => x.s > 0.2)
    .sort((a, b) => b.s - a.s)
    .slice(0, limit)
    .map((x) => x.u);
}
