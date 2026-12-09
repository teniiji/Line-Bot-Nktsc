import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { thaiBahtText } from "../lib/thaiBahtText";
import {
  buildLetters,
  contractLabelFromReport,
  guarantorGroups,
  longThaiDate,
  noticeProblems,
  shortMonthLabel,
  shortThaiDate,
  splitByPayment,
  thaiList,
  type NoticeInput,
} from "../lib/defaultNotice";
import { lettersDocx, withThaiBreaks } from "../lib/defaultNoticeDocx";

describe("thaiBahtText", () => {
  it("reads the legal desk's own figures as their letters write them", () => {
    expect(thaiBahtText(1294974.75)).toBe("หนึ่งล้านสองแสนเก้าหมื่นสี่พันเก้าร้อยเจ็ดสิบสี่บาทเจ็ดสิบห้าสตางค์");
    expect(thaiBahtText(445730.75)).toBe("สี่แสนสี่หมื่นห้าพันเจ็ดร้อยสามสิบบาทเจ็ดสิบห้าสตางค์");
    expect(thaiBahtText(1500000)).toBe("หนึ่งล้านห้าแสนบาทถ้วน");
    expect(thaiBahtText(29000)).toBe("สองหมื่นเก้าพันบาทถ้วน");
    expect(thaiBahtText(14316.75)).toBe("หนึ่งหมื่นสี่พันสามร้อยสิบหกบาทเจ็ดสิบห้าสตางค์");
    expect(thaiBahtText(14683.25)).toBe("หนึ่งหมื่นสี่พันหกร้อยแปดสิบสามบาทยี่สิบห้าสตางค์");
  });

  it("says เอ็ด and ยี่ where Thai does", () => {
    expect(thaiBahtText(11)).toBe("สิบเอ็ดบาทถ้วน");
    expect(thaiBahtText(21)).toBe("ยี่สิบเอ็ดบาทถ้วน");
    expect(thaiBahtText(101)).toBe("หนึ่งร้อยเอ็ดบาทถ้วน");
    expect(thaiBahtText(1000001)).toBe("หนึ่งล้านเอ็ดบาทถ้วน");
    expect(thaiBahtText(1)).toBe("หนึ่งบาทถ้วน");
    expect(thaiBahtText(20000000)).toBe("ยี่สิบล้านบาทถ้วน");
    expect(thaiBahtText(0.5)).toBe("ห้าสิบสตางค์");
    expect(thaiBahtText(0)).toBe("ศูนย์บาทถ้วน");
  });
});

describe("dates and labels", () => {
  it("writes months and dates as the letters do", () => {
    expect(shortMonthLabel("1068")).toBe("ต.ค.2568");
    expect(shortThaiDate("2026-04-30")).toBe("30 เม.ย.2569");
    expect(longThaiDate("2026-06-15")).toBe("15 มิถุนายน 2569");
    expect(thaiList(["ก"])).toBe("ก");
    expect(thaiList(["ก", "ข", "ค"])).toBe("ก, ข และ ค");
  });

  it("names the report's ATM loan as the letters do", () => {
    expect(contractLabelFromReport("emergency", "AT6702639")).toBe("เงินกู้สามัญดำรงชีพ");
    expect(contractLabelFromReport("ordinary", "สป7000007")).toBe("เงินกู้สามัญ");
  });
});

describe("splitByPayment", () => {
  it("spreads a month over the contracts and adds back up to it", () => {
    const parts = splitByPayment(6000, [
      { id: "a", payment: 5500 },
      { id: "b", payment: 5400 },
    ]);
    expect(parts.a + parts.b).toBeCloseTo(6000, 2);
    expect(parts.a).toBeGreaterThan(parts.b);
    expect(splitByPayment(5000, [{ id: "a", payment: null }])).toEqual({ a: 5000 });
  });
});

const input = (over: Partial<NoticeInput> = {}): NoticeInput => ({
  memberNumber: "99999",
  borrowerName: "นางทดสอบ ตัวอย่าง",
  letterNo: "/2569",
  letterDate: "พฤษภาคม 2569",
  asOf: "30 เม.ย.2569",
  dueDate: "15 มิถุนายน 2569",
  contracts: [
    { id: "a", label: "เงินกู้สามัญ", contractNo: "640/2562", contractDate: "31 พฤษภาคม 2562", loanAmount: 1500000, balance: 1294974.75, rate: 5.25 },
    { id: "b", label: "เงินกู้สามัญดำรงชีพ", contractNo: "3328/2563", contractDate: "2 ธันวาคม 2563", loanAmount: 450000, balance: 445730.75, rate: 5.25 },
  ],
  months: [
    { period: "1068", label: "ต.ค.2568", amounts: { a: 3110.25, b: 2889.75 } },
    { period: "1268", label: "ธ.ค.2568", amounts: { a: 3168.25, b: 2831.75 } },
    { period: "0169", label: "ม.ค.2569", amounts: { a: 3108, b: 2892 } },
    { period: "0269", label: "ก.พ.2569", amounts: { a: 2906.75, b: 3093.25 } },
    { period: "0469", label: "เม.ย.2569", amounts: { a: 2023.5, b: 2976.5 } },
  ],
  guarantors: [
    { name: "นางผู้ค้ำ หนึ่ง", contractIds: ["a", "b"] },
    { name: "นายผู้ค้ำ สอง", contractIds: ["a"] },
    { name: "นางผู้ค้ำ สาม", contractIds: ["a"] },
    { name: "นางสาวผู้ค้ำ สี่", contractIds: ["b"] },
  ],
  signerName: "ผู้ลงนาม ทดสอบ",
  signerTitle: "ผู้ช่วยผู้จัดการ ทำการแทน\nผู้จัดการสหกรณ์ออมทรัพย์ครูหนองคาย จำกัด",
  contact: "ฝ่ายนิติการ โทร. 0-4241-1334",
  ...over,
});

describe("buildLetters", () => {
  // The legal desk's form for one borrower: her letter, then a letter to
  // the guarantor of both contracts, one to the four of the first, one to
  // the guarantor of the second.
  const letters = buildLetters(input());

  it("writes one letter for the borrower and one per group of guarantors", () => {
    expect(letters.map((l) => l.to)).toEqual([
      "นางทดสอบ ตัวอย่าง",
      "นางผู้ค้ำ หนึ่ง",
      "นายผู้ค้ำ สอง และ นางผู้ค้ำ สาม",
      "นางสาวผู้ค้ำ สี่",
    ]);
    expect(letters[0].subject).toBe("หนังสือบอกกล่าวให้ผู้กู้ชำระหนี้");
    expect(letters[1].subject).toBe("หนังสือบอกกล่าวให้ผู้ค้ำประกันรับทราบผู้กู้ผิดนัดชำระหนี้");
  });

  it("totals the months missed, for each letter's own contracts", () => {
    expect(letters[0].table.totalText).toBe("29,000 บาท (สองหมื่นเก้าพันบาทถ้วน)");
    expect(letters[0].table.rows[2]).toEqual(["ม.ค.2569", "3,108.00", "2,892.00", "6,000"]);
    expect(letters[2].table.totalText).toBe("14,316.75 บาท (หนึ่งหมื่นสี่พันสามร้อยสิบหกบาทเจ็ดสิบห้าสตางค์)");
    expect(letters[2].table.headers).toEqual(["งวดเดือน", "สามัญ (ต+ดบ.)/บาท", "รวม/บาท"]);
    expect(letters[3].table.totalText).toBe("14,683.25 บาท (หนึ่งหมื่นสี่พันหกร้อยแปดสิบสามบาทยี่สิบห้าสตางค์)");
  });

  it("refers to each contract and its balance in words", () => {
    expect(letters[0].references[0][0]).toBe("1. หนังสือสัญญาเงินกู้สามัญ เลขที่ 640/2562 ลงวันที่ 31 พฤษภาคม 2562");
    expect(letters[0].references[1][1]).toBe("วงเงินกู้ 450,000 บาท (สี่แสนห้าหมื่นบาทถ้วน)");
    expect(letters[3].references[0][0]).toBe("หนังสือสัญญาค้ำประกันเงินกู้สามัญดำรงชีพ เลขที่ 3328/2563 ลงวันที่ 2 ธันวาคม 2563");
    expect(letters[0].body[0]).toContain("ณ วันที่ 30 เม.ย.2569");
    expect(letters[0].body[0]).toContain("1,294,974.75 บาท (หนึ่งล้านสองแสนเก้าหมื่นสี่พันเก้าร้อยเจ็ดสิบสี่บาทเจ็ดสิบห้าสตางค์)");
    expect(letters[0].body[0]).toMatch(/พร้อมดอกเบี้ยอัตราร้อยละ 5\.25 ต่อปี$/);
    expect(letters[2].body[0]).toContain("ให้ นางทดสอบ ตัวอย่าง ผู้กู้");
    expect(letters[0].after[0]).toContain("ภายในวันที่ 15 มิถุนายน 2569");
    expect(letters[0].signerTitle).toEqual(["ผู้ช่วยผู้จัดการ ทำการแทน", "ผู้จัดการสหกรณ์ออมทรัพย์ครูหนองคาย จำกัด"]);
  });

  it("leaves a guarantor without a name or a contract out", () => {
    expect(guarantorGroups([{ name: " ", contractIds: ["a"] }, { name: "ก", contractIds: [] }], input().contracts)).toEqual([]);
  });
});

describe("noticeProblems", () => {
  it("is empty for a complete notice", () => {
    expect(noticeProblems(input())).toEqual([]);
  });

  it("names what is missing", () => {
    const problems = noticeProblems(
      input({ contracts: [{ id: "a", label: "เงินกู้สามัญ", contractNo: "", contractDate: "", loanAmount: null, balance: 10, rate: 5.25 }], months: [] })
    );
    expect(problems).toEqual(
      expect.arrayContaining(["สัญญาที่ 1: ไม่มีเลขที่สัญญา", "สัญญาที่ 1: ไม่มีวันที่สัญญา", "สัญญาที่ 1: ไม่มีวงเงินกู้", "ยังไม่มีงวดที่ผิดนัด"])
    );
  });
});

describe("lettersDocx", () => {
  it("writes a Word file with every letter, the seal and Thai word breaks", async () => {
    const zip = await JSZip.loadAsync(await lettersDocx(buildLetters(input())));
    const xml = await zip.file("word/document.xml")!.async("string");
    expect(zip.file("word/media/seal.png")).not.toBeNull();
    expect((xml.match(/<w:pageBreakBefore\/>/g) ?? []).length).toBe(3);
    expect(xml).toContain("640/2562");
    expect(xml).toContain("​");
    expect(xml).not.toMatch(/<w:pageBreakBefore\/><w:keepNext\/>/);
  });

  it("breaks between Thai words only", () => {
    const out = withThaiBreaks("หนังสือบอกกล่าว 1,294,974.75 บาท");
    expect(out.replace(/​/g, "")).toBe("หนังสือบอกกล่าว 1,294,974.75 บาท");
    expect(out).toContain("​");
    expect(out).toContain("1,294,974.75");
  });
});
