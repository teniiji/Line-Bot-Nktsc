// Reading the guarantors of every loan contract from the cooperative's main
// program (คนค้ำประกันสัญญา.xlsx): one row per guarantor — เลขที่สัญญา,
// ลำดับ, เลขสมาชิก, ชื่อ - สกุล. The contract numbers are the ones the
// share-and-debt report prints (สป…, AT…, พอ…), which is how a member's
// contracts find their guarantors for the default-notice letters.

import { memberNumberKey } from "./memberNumber";

export class GuarantorSheetError extends Error {}

export interface GuarantorRow {
  contractNo: string;
  seq: number;
  memberNumber: string;
  name: string;
  // "ทุนเรือนหุ้น…": secured by the borrower's own shares, not by a person.
  shareCollateral: boolean;
}

const norm = (v: unknown) => String(v ?? "").replace(/\s+/g, "");
const SHARE_COLLATERAL = "ทุนเรือนหุ้น";

// "น.ส.พรทิพย์  ณ หนองคาย" → "นางสาวพรทิพย์ ณ หนองคาย", as a letter writes it.
export function guarantorName(raw: unknown): { name: string; shareCollateral: boolean } {
  let name = String(raw ?? "").replace(/\s+/g, " ").trim();
  const shareCollateral = name.startsWith(SHARE_COLLATERAL);
  if (shareCollateral) name = name.slice(SHARE_COLLATERAL.length).trim();
  name = name.replace(/^น\.ส\.\s*/, "นางสาว");
  return { name, shareCollateral };
}

export function parseGuarantorSheet(pages: unknown[][][]): { rows: GuarantorRow[]; contracts: number } {
  for (const sheet of pages) {
    for (let h = 0; h < Math.min(sheet.length, 10); h++) {
      const header = (sheet[h] ?? []).map(norm);
      const contract = header.findIndex((c) => c.startsWith("เลขที่สัญญา"));
      const member = header.findIndex((c) => c.startsWith("เลขสมาชิก") || c.startsWith("ทะเบียนสมาชิก"));
      const name = header.findIndex((c) => c.startsWith("ชื่อ"));
      const order = header.findIndex((c) => c === "ลำดับ" || c === "ลำดับที่");
      if (contract < 0 || member < 0 || name < 0) continue;

      const rows: GuarantorRow[] = [];
      const seen = new Set<string>();
      const nextSeq = new Map<string, number>();
      for (let r = h + 1; r < sheet.length; r++) {
        const row = sheet[r] ?? [];
        const contractNo = String(row[contract] ?? "").replace(/\s+/g, "");
        const memberNumber = memberNumberKey(String(row[member] ?? ""));
        if (!contractNo || !memberNumber) continue;
        const given = order >= 0 ? Number(row[order]) : NaN;
        const seq = Number.isInteger(given) && given > 0 ? given : (nextSeq.get(contractNo) ?? 0) + 1;
        nextSeq.set(contractNo, Math.max(seq, nextSeq.get(contractNo) ?? 0));
        const key = `${contractNo}|${seq}`;
        if (seen.has(key)) continue;
        seen.add(key);
        rows.push({ contractNo, seq, memberNumber, ...guarantorName(row[name]) });
      }
      if (rows.length === 0) throw new GuarantorSheetError("ไม่พบรายการผู้ค้ำประกันในไฟล์");
      return { rows, contracts: new Set(rows.map((r) => r.contractNo)).size };
    }
  }
  throw new GuarantorSheetError('ไม่พบหัวคอลัมน์ "เลขที่สัญญา" / "เลขสมาชิก" / "ชื่อ - สกุล" ในไฟล์');
}

export interface MemberGuarantor {
  memberNumber: string;
  name: string;
  // The borrower's contracts this member guarantees.
  contractNos: string[];
}

// The people who guarantee a borrower's contracts, one entry each with the
// contracts they stand behind — the shape the letters group by. The
// borrower's own shares (ทุนเรือนหุ้น) are no one to write to, and a borrower
// listed against their own loan is not their own guarantor.
export function guarantorsOf(
  borrower: string,
  contractNos: string[],
  rows: Pick<GuarantorRow, "contractNo" | "seq" | "memberNumber" | "name" | "shareCollateral">[]
): { guarantors: MemberGuarantor[]; shareSecured: string[] } {
  const wanted = new Set(contractNos);
  const people = new Map<string, MemberGuarantor>();
  const shareSecured = new Set<string>();
  const sorted = [...rows].sort(
    (a, b) => contractNos.indexOf(a.contractNo) - contractNos.indexOf(b.contractNo) || a.seq - b.seq
  );
  for (const r of sorted) {
    if (!wanted.has(r.contractNo)) continue;
    if (r.shareCollateral) {
      shareSecured.add(r.contractNo);
      continue;
    }
    if (r.memberNumber === borrower) continue;
    const g = people.get(r.memberNumber) ?? { memberNumber: r.memberNumber, name: r.name, contractNos: [] };
    if (!g.contractNos.includes(r.contractNo)) g.contractNos.push(r.contractNo);
    people.set(r.memberNumber, g);
  }
  return { guarantors: [...people.values()], shareSecured: [...shareSecured] };
}
