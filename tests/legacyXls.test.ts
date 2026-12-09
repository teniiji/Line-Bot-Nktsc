import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isDateFormat, readLegacyXls } from "../lib/legacyXls";
import { readAllSheetRows } from "../lib/excelUpload";
import { parseApplicantSheet } from "../lib/enrollmentImport";

// An Excel 97–2003 file made for this test (made-up names, saved by
// LibreOffice): Thai text long enough that the string table runs over
// several records, dates, decimals, merged cells, formulas, a true/false,
// a relative's ม-number and a second sheet.
const fixture = readFileSync(join(__dirname, "fixtures", "legacy-applicants.xls"));

describe("readLegacyXls", () => {
  const [sheet, second] = readLegacyXls(fixture);

  it("reads every sheet by name", () => {
    expect(sheet.name).toBe("รายชื่อ");
    expect(second.name).toBe("Sheet 2");
    expect(sheet.rows).toHaveLength(122);
  });

  it("reads Thai text, including strings that run across records", () => {
    expect(sheet.rows[0].slice(0, 3)).toEqual(["ลำดับ", "เลขสมาชิก สอ.", "ชื่อ - สกุล"]);
    for (const n of [1, 60, 120]) {
      expect(sheet.rows[n][2]).toBe(
        `นางสาวทดสอบ${"กขคงจฉชซ"[n % 8]}ระบบ ลำดับที่ ${n} สกุลยาวมากเพื่อให้ตารางข้อความเกินหนึ่งเรคคอร์ด`
      );
    }
    expect(sheet.rows[50][1]).toBe("ม30050");
    expect(sheet.rows[1][1]).toBe("030001");
  });

  it("gives dates as dates and numbers as numbers", () => {
    expect(sheet.rows[1][4]).toEqual(new Date(Date.UTC(2026, 9, 2)));
    expect(sheet.rows[3][5]).toBe(50.5);
    expect(sheet.rows[1][5]).toBe(50);
    expect(sheet.rows[3][6]).toBe(101); // a formula's cached result
    expect(sheet.rows[7][7]).toBe(true);
    expect(sheet.rows[121].slice(5, 7)).toEqual([1234567.89, -42]);
    expect(second.rows[0]).toEqual(["English", 1, 2.25, 1e10]);
  });

  it("keeps merged ranges", () => {
    expect(sheet.merges).toContainEqual([0, 0, 2, 3]);
  });

  it("refuses what is not a workbook", () => {
    expect(() => readLegacyXls(Buffer.from("not a spreadsheet"))).toThrow();
  });
});

describe("an old .xls through the ordinary upload path", () => {
  it("is read like an .xlsx, and its applicants parse", async () => {
    const pages = await readAllSheetRows(new File([fixture], "สสอค. พ.ย.69.xls"));
    expect(pages).toHaveLength(2);
    const { rows } = parseApplicantSheet(pages);
    expect(rows).toHaveLength(120);
    expect(rows[0]).toMatchObject({ memberNumber: "30001", appliedOn: "2026-10-02" });
    expect(rows[49]).toMatchObject({ memberNumber: "30050", relativeMark: "ม" });
  });
});

describe("isDateFormat", () => {
  it("tells date formats from number formats", () => {
    expect(isDateFormat("dd/mm/yyyy")).toBe(true);
    expect(isDateFormat("[$-41E]d mmm yy")).toBe(true);
    expect(isDateFormat("General")).toBe(false);
    expect(isDateFormat("#,##0.00")).toBe(false);
    expect(isDateFormat('0.00" บาท"')).toBe(false);
  });
});
