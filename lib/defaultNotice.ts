// หนังสือบอกกล่าวผิดนัดชำระหนี้: one letter to the borrower, and one to each
// group of guarantors, following the legal desk's own Word form
// (แจ้งผิดนัด…docx). What goes into them is put together on the form in
// components/DefaultNoticeForm.tsx — the months unpaid and the balances come
// from the system, the contract details and guarantors from the
// cooperative's main program — and this file turns that into the wording,
// nothing more. lib/defaultNoticeDocx.ts lays it out as a Word file.

import { thaiBahtText } from "./thaiBahtText";
import { parseDeductionPeriod } from "./deductionPeriod";

export interface NoticeContract {
  id: string;
  // As the contract names the loan: "เงินกู้สามัญ", "เงินกู้สามัญดำรงชีพ".
  label: string;
  // As the contract is numbered and dated on paper: "640/2562",
  // "31 พฤษภาคม 2562".
  contractNo: string;
  contractDate: string;
  loanAmount: number | null;
  // Principal still owed on asOf.
  balance: number | null;
  rate: number | null;
}

export interface NoticeMonth {
  // MMYY round code ("1068"), or "" for a month typed in by hand.
  period: string;
  label: string;
  // Contract id → amount (principal and interest) missed that month.
  amounts: Record<string, number>;
}

export interface NoticeGuarantor {
  name: string;
  contractIds: string[];
}

export interface NoticeInput {
  memberNumber: string;
  borrowerName: string;
  letterNo: string;
  letterDate: string;
  asOf: string;
  dueDate: string;
  contracts: NoticeContract[];
  months: NoticeMonth[];
  guarantors: NoticeGuarantor[];
  signerName: string;
  signerTitle: string;
  contact: string;
}

export interface LetterTable {
  headers: string[];
  rows: string[][];
  totalLabel: string;
  totalText: string;
}

export interface Letter {
  kind: "borrower" | "guarantor";
  letterNo: string;
  letterDate: string;
  subject: string;
  to: string;
  references: string[][];
  body: string[];
  table: LetterTable;
  after: string[];
  closing: string;
  signerName: string;
  signerTitle: string[];
  contact: string;
}

const SHORT_MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const LONG_MONTHS = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];

// "1068" → "ต.ค.2568", as the letters write a งวดเดือน.
export function shortMonthLabel(period: string): string {
  const p = parseDeductionPeriod(period);
  return p ? `${SHORT_MONTHS[p.month - 1]}${p.year}` : period;
}

// 2026-04-30 → "30 เม.ย.2569".
export function shortThaiDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return `${Number(m[3])} ${SHORT_MONTHS[Number(m[2]) - 1]}${Number(m[1]) + 543}`;
}

// 2026-06-15 → "15 มิถุนายน 2569".
export function longThaiDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return `${Number(m[3])} ${LONG_MONTHS[Number(m[2]) - 1]} ${Number(m[1]) + 543}`;
}

// 2026-05-xx → "พฤษภาคม 2569": the letter's own date, the day written in by
// hand when it is signed.
export function monthYear(iso: string): string {
  const m = /^(\d{4})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return `${LONG_MONTHS[Number(m[2]) - 1]} ${Number(m[1]) + 543}`;
}

// Earlier rounds first. "MMYY" does not sort by itself.
export function periodOrder(period: string): number {
  const p = parseDeductionPeriod(period);
  return p ? p.year * 12 + p.month : Number.MAX_SAFE_INTEGER;
}

// 6000 → "6,000"; 3110.25 → "3,110.25".
export function money(n: number): string {
  const r = Math.round(n * 100) / 100;
  return r.toLocaleString("en-US", {
    minimumFractionDigits: Number.isInteger(r) ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

// 3108 → "3,108.00": a contract's share of a month, always to the satang.
export function money2(n: number): string {
  return (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// "เงินกู้สามัญดำรงชีพ" → "สามัญดำรงชีพ", as the table's columns and the
// "ต้น…" of the balance name it.
export function shortLoanLabel(label: string): string {
  return label.replace(/^เงินกู้\s*/, "").trim() || label;
}

// "A", "A และ B", "A, B และ C".
export function thaiList(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} และ ${names[names.length - 1]}`;
}

// A month's amount spread over the contracts it paid, in proportion to what
// each asks per installment — a starting point staff overwrite with the
// figures from the main program. Rounded to the satang; the last contract
// takes the remainder so the parts add up to the month.
export function splitByPayment(total: number, contracts: { id: string; payment: number | null }[]): Record<string, number> {
  if (contracts.length === 0) return {};
  const weights = contracts.map((c) => (c.payment && c.payment > 0 ? c.payment : 0));
  const sum = weights.reduce((a, b) => a + b, 0);
  const out: Record<string, number> = {};
  let left = Math.round(total * 100);
  contracts.forEach((c, i) => {
    if (i === contracts.length - 1) {
      out[c.id] = left / 100;
      return;
    }
    const part = sum > 0 ? Math.round((total * 100 * weights[i]) / sum) : i === 0 ? Math.round(total * 100) : 0;
    out[c.id] = part / 100;
    left -= part;
  });
  return out;
}

// Guarantors who stand behind the same contracts get one letter between
// them, as the legal desk writes them: "เรียน นายไพโรจน์ …, นางนิษฐา … และ …".
export function guarantorGroups(guarantors: NoticeGuarantor[], contracts: NoticeContract[]): { names: string[]; contracts: NoticeContract[] }[] {
  const order = new Map(contracts.map((c, i) => [c.id, i]));
  const groups = new Map<string, { names: string[]; contracts: NoticeContract[] }>();
  for (const g of guarantors) {
    const name = g.name.trim();
    const ids = [...new Set(g.contractIds)].filter((id) => order.has(id)).sort((a, b) => order.get(a)! - order.get(b)!);
    if (!name || ids.length === 0) continue;
    const key = ids.join("|");
    const group = groups.get(key) ?? { names: [], contracts: ids.map((id) => contracts[order.get(id)!]) };
    if (!group.names.includes(name)) group.names.push(name);
    groups.set(key, group);
  }
  return [...groups.values()];
}

// What has to be there before a letter can go out. Empty when it can.
export function noticeProblems(input: NoticeInput): string[] {
  const problems: string[] = [];
  if (!input.borrowerName.trim()) problems.push("ไม่มีชื่อผู้กู้");
  if (input.contracts.length === 0) problems.push("ยังไม่ได้เลือกสัญญา");
  input.contracts.forEach((c, i) => {
    const which = `สัญญาที่ ${i + 1}`;
    if (!c.label.trim()) problems.push(`${which}: ไม่มีประเภทเงินกู้`);
    if (!c.contractNo.trim()) problems.push(`${which}: ไม่มีเลขที่สัญญา`);
    if (!c.contractDate.trim()) problems.push(`${which}: ไม่มีวันที่สัญญา`);
    if (c.loanAmount == null || !(c.loanAmount > 0)) problems.push(`${which}: ไม่มีวงเงินกู้`);
    if (c.balance == null || !(c.balance >= 0)) problems.push(`${which}: ไม่มีต้นเงินคงเหลือ`);
  });
  if (input.months.length === 0) problems.push("ยังไม่มีงวดที่ผิดนัด");
  if (input.months.some((m) => !m.label.trim())) problems.push("มีงวดที่ไม่ได้ใส่เดือน");
  if (!input.dueDate.trim()) problems.push("ยังไม่ได้กำหนดวันที่ให้ชำระภายใน");
  if (!input.asOf.trim()) problems.push("ไม่มีวันที่ของยอดหนี้คงเหลือ");
  return problems;
}

function table(input: NoticeInput, contracts: NoticeContract[]): LetterTable {
  const rows: string[][] = [];
  let total = 0;
  for (const m of input.months) {
    const parts = contracts.map((c) => m.amounts[c.id] ?? 0);
    const sum = parts.reduce((a, b) => a + b, 0);
    if (Math.round(sum * 100) === 0) continue;
    total += sum;
    // With one contract the total repeats its column, so it reads the same.
    rows.push([m.label, ...parts.map((p) => money2(p)), contracts.length === 1 ? money2(sum) : money(sum)]);
  }
  return {
    headers: ["งวดเดือน", ...contracts.map((c) => `${shortLoanLabel(c.label)} (ต+ดบ.)/บาท`), "รวม/บาท"],
    rows,
    totalLabel: "รวม",
    totalText: `${money(total)} บาท (${thaiBahtText(total)})`,
  };
}

// "ตามข้อ 1. ต้นเงินสามัญ 1,294,974.75 บาท (…) ตามข้อ 2. … พร้อมดอกเบี้ย
// อัตราร้อยละ 5.25 ต่อปี" — one rate at the end when the contracts share it.
function balances(contracts: NoticeContract[]): string {
  const rates = [...new Set(contracts.map((c) => c.rate ?? 0))];
  const sameRate = rates.length === 1;
  const parts = contracts.map((c, i) => {
    const b = c.balance ?? 0;
    const rate = !sameRate && c.rate != null ? ` อัตราดอกเบี้ยร้อยละ ${c.rate} ต่อปี` : "";
    const lead = contracts.length > 1 ? `ตามข้อ ${i + 1}. ` : "";
    return `${lead}ต้นเงิน${shortLoanLabel(c.label)} จำนวน ${money(b)} บาท (${thaiBahtText(b)})${rate}`;
  });
  return parts.join(" ") + (sameRate && rates[0] ? ` พร้อมดอกเบี้ยอัตราร้อยละ ${rates[0]} ต่อปี` : "");
}

function references(contracts: NoticeContract[], guarantee: boolean): string[][] {
  return contracts.map((c, i) => [
    `${contracts.length > 1 ? `${i + 1}. ` : ""}หนังสือสัญญา${guarantee ? "ค้ำประกัน" : ""}${c.label} เลขที่ ${c.contractNo} ลงวันที่ ${c.contractDate}`,
    `วงเงินกู้ ${money(c.loanAmount ?? 0)} บาท (${thaiBahtText(c.loanAmount ?? 0)})`,
  ]);
}

const header = (input: NoticeInput) => ({
  letterNo: input.letterNo.trim(),
  letterDate: input.letterDate.trim(),
  signerName: input.signerName.trim(),
  signerTitle: input.signerTitle.split("\n").map((l) => l.trim()).filter(Boolean),
  contact: input.contact.trim(),
});

export function buildLetters(input: NoticeInput): Letter[] {
  const borrower = input.borrowerName.trim();
  const letters: Letter[] = [
    {
      kind: "borrower",
      ...header(input),
      subject: "หนังสือบอกกล่าวให้ผู้กู้ชำระหนี้",
      to: borrower,
      references: references(input.contracts, false),
      body: [
        "ตามที่ท่านได้กู้ยืมเงินและรับเงินไปจากสหกรณ์ฯ ครบถ้วนถูกต้องแล้ว มีหลักฐานตามหนังสือสัญญาที่อ้างถึง " +
          `ซึ่งปัจจุบัน ณ วันที่ ${input.asOf.trim()} ท่านมีหนี้ค้างชำระ ${balances(input.contracts)}`,
        "บัดนี้ ท่านไม่ปฏิบัติตามเงื่อนไขที่ตกลงไว้ในสัญญา คือ ได้ผิดนัดไม่ส่งเงินงวดชำระหนี้ รายละเอียดดังต่อไปนี้",
      ],
      table: table(input, input.contracts),
      after: [
        `ดังนั้น สหกรณ์ขอบอกกล่าวให้ผู้กู้ชำระหนี้ที่ผิดนัดดังกล่าวให้ครบถ้วน ภายในวันที่ ${input.dueDate.trim()} ` +
          "และงวดต่อไปให้ส่งชำระเป็นงวดรายเดือนตามสัญญากู้ หากผู้กู้ไม่ดำเนินการให้เรียบร้อยภายในกำหนด " +
          "สหกรณ์จะพิจารณาการเป็นสมาชิกภาพ และดำเนินการกับผู้กู้และผู้ค้ำประกันตามสัญญาต่อไป",
      ],
      closing: "จึงเรียนมาเพื่อโปรดพิจารณาดำเนินการ",
    },
  ];

  for (const group of guarantorGroups(input.guarantors, input.contracts)) {
    const loans = thaiList([...new Set(group.contracts.map((c) => c.label))]);
    letters.push({
      kind: "guarantor",
      ...header(input),
      subject: "หนังสือบอกกล่าวให้ผู้ค้ำประกันรับทราบผู้กู้ผิดนัดชำระหนี้",
      to: thaiList(group.names),
      references: references(group.contracts, true),
      body: [
        `ตามที่ท่านเป็นผู้ค้ำประกัน${loans}ให้ ${borrower} ผู้กู้ ตามหนังสือสัญญาค้ำประกันที่อ้างถึง ` +
          `ซึ่งยังมีหนี้ค้างชำระ ณ วันที่ ${input.asOf.trim()} ${balances(group.contracts)}`,
        "บัดนี้ ผู้กู้ไม่ปฏิบัติตามเงื่อนไขที่ตกลงไว้ในสัญญา คือ ได้ผิดนัดไม่ส่งเงินงวดชำระหนี้ รายละเอียดดังต่อไปนี้",
      ],
      table: table(input, group.contracts),
      after: [
        "สหกรณ์ขอบอกกล่าวมายังผู้ค้ำประกัน เพื่อทราบว่าผู้กู้ได้ผิดนัดตามสัญญากู้ดังกล่าวแล้ว " +
          `ซึ่งสหกรณ์มีหนังสือบอกกล่าวไปยังผู้กู้ ให้ติดต่อชำระหนี้ที่ผิดนัดดังกล่าวให้ครบถ้วน ภายในวันที่ ${input.dueDate.trim()} ` +
          "หากผู้กู้ไม่ดำเนินการให้เรียบร้อยภายในกำหนด สหกรณ์จะพิจารณาการเป็นสมาชิกภาพ " +
          "และดำเนินการกับผู้กู้และผู้ค้ำประกันตามสัญญาต่อไป",
      ],
      closing: "จึงเรียนมาเพื่อโปรดทราบ",
    });
  }
  return letters;
}

// What the share-and-debt report's loan type is called on a contract. The
// report files the ATM loan (contract numbers AT…) under ฉุกเฉิน; the legal
// desk's letters call it สามัญดำรงชีพ. A starting point: staff correct it
// on the form from the contract itself.
export function contractLabelFromReport(type: string, contractNo: string | null): string {
  if (/^AT/i.test(contractNo ?? "")) return "เงินกู้สามัญดำรงชีพ";
  if (type === "ordinary") return "เงินกู้สามัญ";
  if (type === "emergency") return "เงินกู้ฉุกเฉิน";
  if (type === "special") return "เงินกู้พิเศษ";
  return "เงินกู้";
}
