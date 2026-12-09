// Reading every loan contract's approval date and amount from the
// cooperative's main program (หนี้คงเหลือ.xlsx: เลขที่สัญญา, เลขสมาชิก,
// วันที่อนุมัติ, วงเงินอนุมัติ, หนี้คงเหลือ) — what a default-notice letter
// cites a contract by ("เลขที่ 640/2562 ลงวันที่ 31 พฤษภาคม 2562 วงเงินกู้
// 1,500,000 บาท"), which the share-and-debt report does not print.

import { memberNumberKey } from "./memberNumber";
import { cellDate } from "./enrollmentImport";

export class ContractSheetError extends Error {}

export interface ContractRow {
  contractNo: string;
  memberNumber: string;
  // YYYY-MM-DD.
  approvedAt: string | null;
  approvedAmount: number | null;
  balance: number | null;
}

const norm = (v: unknown) => String(v ?? "").replace(/\s+/g, "");
const num = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : null;
};

export function parseContractSheet(pages: unknown[][][]): ContractRow[] {
  for (const sheet of pages) {
    for (let h = 0; h < Math.min(sheet.length, 10); h++) {
      const header = (sheet[h] ?? []).map(norm);
      const contract = header.findIndex((c) => c.startsWith("เลขที่สัญญา"));
      const member = header.findIndex((c) => c.startsWith("เลขสมาชิก") || c.startsWith("ทะเบียนสมาชิก"));
      const date = header.findIndex((c) => c.startsWith("วันที่อนุมัติ") || c.startsWith("วันที่ทำสัญญา") || c === "วันที่");
      const amount = header.findIndex((c) => c.startsWith("วงเงิน"));
      const balance = header.findIndex((c) => c.startsWith("หนี้คงเหลือ") || c.startsWith("คงเหลือ"));
      if (contract < 0 || member < 0 || (date < 0 && amount < 0)) continue;

      const rows = new Map<string, ContractRow>();
      for (let r = h + 1; r < sheet.length; r++) {
        const row = sheet[r] ?? [];
        const contractNo = String(row[contract] ?? "").replace(/\s+/g, "");
        const memberNumber = memberNumberKey(String(row[member] ?? ""));
        if (!contractNo || !memberNumber || rows.has(contractNo)) continue;
        rows.set(contractNo, {
          contractNo,
          memberNumber,
          approvedAt: date >= 0 ? cellDate(row[date]) : null,
          approvedAmount: amount >= 0 ? num(row[amount]) : null,
          balance: balance >= 0 ? num(row[balance]) : null,
        });
      }
      if (rows.size === 0) throw new ContractSheetError("ไม่พบรายการสัญญาในไฟล์");
      return [...rows.values()];
    }
  }
  throw new ContractSheetError('ไม่พบหัวคอลัมน์ "เลขที่สัญญา" / "เลขสมาชิก" / "วันที่อนุมัติ" หรือ "วงเงินอนุมัติ" ในไฟล์');
}

// The number as the paper contract carries it: the system's สป620640 is
// "640/2562" — the running number after the two-digit year, and that year
// in full. Checked against the legal desk's own letter (สป620640 and
// AT633328 are its 640/2562 and 3328/2563). Unchanged when it is not of
// that shape.
export function paperContractNo(contractNo: string): string {
  const m = /^(\D+)(\d{2})(\d{3,})$/.exec(contractNo.trim());
  if (!m) return contractNo;
  return `${Number(m[3])}/${2500 + Number(m[2])}`;
}
