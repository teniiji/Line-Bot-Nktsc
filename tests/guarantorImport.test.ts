import { describe, expect, it } from "vitest";
import { GuarantorSheetError, guarantorName, guarantorsOf, parseGuarantorSheet } from "../lib/guarantorImport";

// The shape of คนค้ำประกันสัญญา.xlsx from the main program (names made up).
const SHEET = [
  ["เลขที่สัญญา", "ลำดับ", "เลขสมาชิก", "ชื่อ - สกุล"],
  ["AT620233", 1, 27306, "นางทดสอบ  หนึ่ง                    "],
  ["AT620233", 2, 28099, "น.ส.ทดสอบ  สอง      "],
  ["สป7000155", 1, 22951, "ทุนเรือนหุ้น นางผู้กู้ ทดสอบ"],
  ["สท59640  ", 1, "015720", "นายทดสอบ สาม"],
  ["AT620233", 2, 28099, "น.ส.ทดสอบ  สอง"],
];

describe("parseGuarantorSheet", () => {
  it("reads each guarantor of each contract", () => {
    const { rows, contracts } = parseGuarantorSheet([SHEET]);
    expect(contracts).toBe(3);
    expect(rows).toEqual([
      { contractNo: "AT620233", seq: 1, memberNumber: "27306", name: "นางทดสอบ หนึ่ง", shareCollateral: false },
      { contractNo: "AT620233", seq: 2, memberNumber: "28099", name: "นางสาวทดสอบ สอง", shareCollateral: false },
      { contractNo: "สป7000155", seq: 1, memberNumber: "22951", name: "นางผู้กู้ ทดสอบ", shareCollateral: true },
      { contractNo: "สท59640", seq: 1, memberNumber: "15720", name: "นายทดสอบ สาม", shareCollateral: false },
    ]);
  });

  it("says when the file is not a guarantor list", () => {
    expect(() => parseGuarantorSheet([[["ลำดับ", "ชื่อ"]]])).toThrow(GuarantorSheetError);
  });
});

describe("guarantorName", () => {
  it("spells out น.ส. and marks loans secured by shares", () => {
    expect(guarantorName("น.ส.อรทัย  เพียศรี   ")).toEqual({ name: "นางสาวอรทัย เพียศรี", shareCollateral: false });
    expect(guarantorName("ทุนเรือนหุ้นนายคำรณ  ยอดไทยสงค์")).toEqual({ name: "นายคำรณ ยอดไทยสงค์", shareCollateral: true });
  });
});

describe("guarantorsOf", () => {
  const rows = [
    { contractNo: "สป1", seq: 1, memberNumber: "100", name: "ก", shareCollateral: false },
    { contractNo: "สป1", seq: 2, memberNumber: "200", name: "ข", shareCollateral: false },
    { contractNo: "AT2", seq: 1, memberNumber: "100", name: "ก", shareCollateral: false },
    { contractNo: "AT2", seq: 2, memberNumber: "999", name: "ผู้กู้เอง", shareCollateral: false },
    { contractNo: "สป3", seq: 1, memberNumber: "999", name: "ผู้กู้เอง", shareCollateral: true },
    { contractNo: "อื่น", seq: 1, memberNumber: "300", name: "ค", shareCollateral: false },
  ];

  it("lists each person once with the borrower's contracts they guarantee", () => {
    expect(guarantorsOf("999", ["สป1", "AT2", "สป3"], rows)).toEqual({
      guarantors: [
        { memberNumber: "100", name: "ก", contractNos: ["สป1", "AT2"] },
        { memberNumber: "200", name: "ข", contractNos: ["สป1"] },
      ],
      shareSecured: ["สป3"],
    });
  });
});
