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

export interface LetterRowSpec {
  // "ข้าราชการ", "บำนาญ เขต 1"; empty for a letter with one amount.
  label: string;
  // The round's units whose files add up to this row.
  units: string[];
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

// The cooperative's two accounts at กรุงไทย. December's hand-kept file had
// three letters asking for 477-0-32262-8; an account not one of these is
// shown to staff before anything is printed.
export const KNOWN_ACCOUNTS = ["413-1-00127-6", "447-0-32262-8"];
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
}

export interface RowAmount extends LetterRowSpec {
  amount: number | null;
  // Why there is no amount, for staff to put right or type in.
  problem: string | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

// Each row's amount: the sum of its units' files in this round. A unit's
// file that two rows of one letter share (one file holding ข้าราชการ and
// บำนาญ together) cannot be split here, so those rows are left for staff,
// with the file's total to check their figures against.
export function rowAmounts(letter: Pick<LetterSpec, "rows">, files: RoundFile[]): RowAmount[] {
  const byName = new Map(files.map((f) => [f.unitName, f]));
  const uses = new Map<string, number>();
  for (const r of letter.rows) for (const u of r.units) uses.set(u, (uses.get(u) ?? 0) + 1);
  return letter.rows.map((r) => {
    if (r.units.length === 0) return { ...r, amount: null, problem: "ยังไม่ได้เลือกหน่วยงาน" };
    let sum = 0;
    for (const u of r.units) {
      const f = byName.get(u);
      if (!f) return { ...r, amount: null, problem: `ไม่มี "${u}" ในรอบนี้` };
      if (f.amount === null) return { ...r, amount: null, problem: `"${u}" ยังไม่มีไฟล์หรือยอด` };
      if ((uses.get(u) ?? 0) > 1) {
        return { ...r, amount: null, problem: `ยอดอยู่รวมในไฟล์ "${u}" (${f.amount.toLocaleString("th-TH", { minimumFractionDigits: 2 })}) — ใส่ยอดแยกแถวนี้เอง` };
      }
      sum += f.amount;
    }
    return { ...r, amount: round2(sum), problem: null };
  });
}

// ---------------------------------------------------------------------------
// Matching a letter brought in from last month's Word file to the units of
// that month's round, by amount: a row whose figure is exactly one unit's
// file total is that unit's; a letter whose rows are not, but whose total
// is, is one file holding all its rows.

export interface ImportedRow {
  label: string;
  amount: number | null;
}

export function guessUnits(rows: ImportedRow[], files: RoundFile[], taken: Set<string> = new Set()): string[][] {
  const same = (a: number, b: number) => Math.abs(a - b) < 0.005;
  const only = (amount: number | null) => {
    if (amount === null || amount <= 0) return null;
    const hits = files.filter((f) => f.amount !== null && same(f.amount, amount) && !taken.has(f.unitName));
    return hits.length === 1 ? hits[0].unitName : null;
  };
  const each = rows.map((r) => only(r.amount));
  if (each.every((u) => u !== null) || rows.length === 1) {
    each.forEach((u) => u && taken.add(u));
    return each.map((u) => (u ? [u] : []));
  }
  const total = rows.reduce((s, r) => s + (r.amount ?? 0), 0);
  const whole = only(total);
  if (whole) {
    taken.add(whole);
    return rows.map(() => [whole]);
  }
  each.forEach((u) => u && taken.add(u));
  return each.map((u) => (u ? [u] : []));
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
