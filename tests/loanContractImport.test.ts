import { describe, expect, it } from "vitest";
import { ContractSheetError, paperContractNo, parseContractSheet } from "../lib/loanContractImport";

// The shape of หนี้คงเหลือ.xlsx from the main program.
const SHEET = [
  ["เลขที่สัญญา", "เลขสมาชิก", "วันที่อนุมัติ", "วงเงินอนุมัติ", "หนี้คงเหลือ"],
  ["สป620640", 27693, new Date(Date.UTC(2019, 4, 31)), 1500000, 1248513.25],
  ["AT633328", 27693, new Date(Date.UTC(2020, 11, 2)), 450000, 413185],
  ["สท59640  ", "015720", "02/10/2559", "200,000", ""],
  ["สป620640", 1, new Date(), 1, 1],
];

describe("parseContractSheet", () => {
  it("reads each contract's member, approval date, amount and balance", () => {
    expect(parseContractSheet([SHEET])).toEqual([
      { contractNo: "สป620640", memberNumber: "27693", approvedAt: "2019-05-31", approvedAmount: 1500000, balance: 1248513.25 },
      { contractNo: "AT633328", memberNumber: "27693", approvedAt: "2020-12-02", approvedAmount: 450000, balance: 413185 },
      { contractNo: "สท59640", memberNumber: "15720", approvedAt: "2016-10-02", approvedAmount: 200000, balance: null },
    ]);
  });

  it("says when the file is not a contract list", () => {
    expect(() => parseContractSheet([[["เลขที่สัญญา", "ชื่อ"]]])).toThrow(ContractSheetError);
  });
});

describe("paperContractNo", () => {
  it("writes the system's number the way the paper contract does", () => {
    // The legal desk's own letter: 640/2562 and 3328/2563.
    expect(paperContractNo("สป620640")).toBe("640/2562");
    expect(paperContractNo("AT633328")).toBe("3328/2563");
    expect(paperContractNo("สป6500640")).toBe("640/2565");
    expect(paperContractNo("ฉฉ7000413")).toBe("413/2570");
    expect(paperContractNo("640/2562")).toBe("640/2562");
  });
});
