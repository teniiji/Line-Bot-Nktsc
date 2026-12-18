import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import ExcelJS from "exceljs";
import CFB from "cfb";
import {
  accountProblem,
  checkLetterInput,
  defaultLetterDate,
  guessSources,
  makeLetters,
  rowAmounts,
  thaiDate,
} from "../lib/deductionLetter";
import { deductionLettersDocx, deductionLettersXml } from "../lib/deductionLetterDocx";
import { importLetters, readLetterGrid } from "../lib/deductionLetterImport";
import { apiAccess } from "../lib/permissions";

describe("rowAmounts", () => {
  const files = [
    { unitName: "หน่วย ก", amount: 1000, summary: [] },
    { unitName: "หน่วย ข", amount: 250.5, summary: [] },
    {
      unitName: "รวม ค",
      amount: 900,
      summary: [
        { label: "ข้าราชการ", key: "ข้าราชการ", amounts: [700] },
        { label: "บำนาญ เขต 9", key: "บำนาญเขต9", amounts: [5, 200] },
      ],
    },
    { unitName: "ยังไม่มีไฟล์", amount: null, summary: [] },
    { unitName: "อ่านไม่ได้", amount: null, summary: [], hasFile: true },
  ];
  it("adds up each row's units", () => {
    const r = rowAmounts({ rows: [{ label: "ข้าราชการ", units: ["หน่วย ก", "หน่วย ข"], lines: [] }] }, files);
    expect(r[0]).toMatchObject({ amount: 1250.5, problem: null });
  });
  it("says why a row has no amount", () => {
    const r = rowAmounts(
      {
        rows: [
          { label: "a", units: [], lines: [] },
          { label: "b", units: ["ไม่มีในรอบ"], lines: [] },
          { label: "c", units: ["ยังไม่มีไฟล์"], lines: [] },
        ],
      },
      files
    );
    expect(r.map((x) => x.amount)).toEqual([null, null, null]);
    expect(r[0].problem).toMatch(/ยังไม่ได้เลือก/);
    expect(r[1].problem).toMatch(/ไม่มี "ไม่มีในรอบ"/);
    expect(r[2].problem).toMatch(/ยังไม่มีไฟล์/);
    expect(rowAmounts({ rows: [{ label: "", units: ["อ่านไม่ได้"], lines: [] }] }, files)[0].problem).toMatch(/อ่านยอดจากไฟล์ "อ่านไม่ได้" ไม่ได้/);
  });
  it("takes a row from a line of a file's สรุป page", () => {
    const r = rowAmounts(
      {
        rows: [
          { label: "ข้าราชการ", units: [], lines: [{ unit: "รวม ค", key: "ข้าราชการ", label: "ข้าราชการ", col: 0 }] },
          { label: "บำนาญ", units: ["หน่วย ข"], lines: [{ unit: "รวม ค", key: "บำนาญเขต9", label: "บำนาญ เขต 9", col: 1 }] },
          { label: "x", units: [], lines: [{ unit: "รวม ค", key: "ไม่มี", label: "ไม่มี", col: 0 }] },
        ],
      },
      files
    );
    expect(r.map((x) => x.amount)).toEqual([700, 450.5, null]);
    expect(r[2].problem).toMatch(/ไม่พบบรรทัด "ไม่มี" ในชีทสรุป/);
  });
  it("leaves rows that share one file for staff to split", () => {
    const r = rowAmounts({ rows: [{ label: "ข้าราชการ", units: ["รวม ค"], lines: [] }, { label: "บำนาญ", units: ["รวม ค"], lines: [] }] }, files);
    expect(r.every((x) => x.amount === null && /ใส่ยอดแยก/.test(x.problem ?? ""))).toBe(true);
  });
});

describe("guessSources", () => {
  const files = [
    { unitName: "เขต ก", amount: 100.25, summary: [] },
    { unitName: "บำนาญ ก", amount: 50, summary: [] },
    { unitName: "รร ข", amount: 300, summary: [] },
    { unitName: "สอง 1", amount: 70, summary: [] },
    { unitName: "สอง 2", amount: 70, summary: [] },
    {
      unitName: "เขตหลัก",
      amount: 12345,
      summary: [
        { label: "ข้าราชการ", key: "ข้าราชการ", amounts: [1, 1000, 30, 1030] },
        { label: "ลูกจ้าง", key: "ลูกจ้าง", amounts: [2, 20.5] },
        { label: "บำนาญ เขต 9", key: "บำนาญเขต9", amounts: [3000] },
        { label: "รวม", key: "รวม", amounts: [4020.5] },
      ],
    },
  ];
  const units = (u: string[]) => ({ units: u, lines: [] });
  it("matches each row by its file's amount", () => {
    expect(guessSources([{ label: "ข้าราชการ", amount: 100.25 }, { label: "บำนาญ", amount: 50 }], files)).toEqual([units(["เขต ก"]), units(["บำนาญ ก"])]);
  });
  it("matches rows to lines of a main unit's สรุป page", () => {
    expect(
      guessSources(
        [
          { label: "ข้าราชการ", amount: 1000 },
          { label: "ลูกจ้าง", amount: 20.5 },
          { label: "บำนาญ เขต 9", amount: 3000 },
        ],
        files
      )
    ).toEqual([
      { units: [], lines: [{ unit: "เขตหลัก", key: "ข้าราชการ", label: "ข้าราชการ", col: 1 }] },
      { units: [], lines: [{ unit: "เขตหลัก", key: "ลูกจ้าง", label: "ลูกจ้าง", col: 1 }] },
      { units: [], lines: [{ unit: "เขตหลัก", key: "บำนาญเขต9", label: "บำนาญ เขต 9", col: 0 }] },
    ]);
  });
  it("reads a สรุป page that repeats each figure along its line, like เขต1's", async () => {
    const { summaryLines } = await import("../lib/summarySheet");
    // Made-up figures in the page's own shape: สังกัด | สหกรณ์ | เขตแจ้ง | หักได้ | หักไม่ได้ | ส่วนต่าง.
    const summary = summaryLines([
      ["สหกรณ์ออมทรัพย์ครูหนองคายจำกัด"],
      ["รายการหัก สพป.ทดสอบ เดือน ธันวาคม 2569"],
      ["สังกัด", "สหกรณ์", "เขตแจ้ง", "หักได้", "หักไม่ได้", "ส่วนต่าง"],
      ["กลุ่ม ก", 600, null, null, null, 600],
      ["กลุ่ม ข", 400.5, null, null, null, 400.5],
      ["รวมปกติ", 1000.5, 0, 0, 0, 1000.5],
      ["ลูกจ้างเขต 9", 50, null, null, null, 50],
      ["รวมปกติ", 1050.5, 0, 0, 0, 1050.5],
      ["บำนาญเขต 9", 2000, null, null, null, 2000],
      ["รวมทั้งหมด", 3050.5, 0, 0, 0, 3050.5],
    ]);
    const files = [{ unitName: "เขต9", amount: 600, summary }];
    expect(
      guessSources(
        [
          { label: "ข้าราชการ", amount: 1000.5 },
          { label: "ลูกจ้าง", amount: 50 },
          { label: "บำนาญ เขต 9", amount: 2000 },
        ],
        files
      )
    ).toEqual([
      { units: [], lines: [{ unit: "เขต9", key: "รวมปกติ", label: "สรุป: รวมปกติ", col: 0 }] },
      { units: [], lines: [{ unit: "เขต9", key: "ลูกจ้างเขต9", label: "สรุป: ลูกจ้างเขต 9", col: 0 }] },
      { units: [], lines: [{ unit: "เขต9", key: "บำนาญเขต9", label: "สรุป: บำนาญเขต 9", col: 0 }] },
    ]);
    // Next month, the same lines give that month's figures.
    const rows = [
      { label: "ข้าราชการ", units: [], lines: [{ unit: "เขต9", key: "รวมปกติ", label: "รวมปกติ", col: 0 }] },
      { label: "ลูกจ้าง", units: [], lines: [{ unit: "เขต9", key: "ลูกจ้างเขต9", label: "ลูกจ้างเขต 9", col: 0 }] },
    ];
    expect(rowAmounts({ rows }, files).map((r) => r.amount)).toEqual([1000.5, 50]);
  });
  it("matches a letter whose rows are one file by its total", () => {
    expect(guessSources([{ label: "ข้าราชการ", amount: 200 }, { label: "บำนาญ", amount: 100 }], files)).toEqual([units(["รร ข"]), units(["รร ข"])]);
  });
  it("does not guess between two places of the same amount, or reuse one", () => {
    expect(guessSources([{ label: "", amount: 70 }], files)).toEqual([units([])]);
    const taken = new Set<string>();
    expect(guessSources([{ label: "", amount: 300 }], files, taken)).toEqual([units(["รร ข"])]);
    expect(guessSources([{ label: "", amount: 300 }], files, taken)).toEqual([units([])]);
    expect(guessSources([{ label: "", amount: 20.5 }], files, taken)[0].lines).toHaveLength(1);
    expect(guessSources([{ label: "", amount: 20.5 }], files, taken)[0].lines).toHaveLength(0);
  });
});

describe("makeLetters", () => {
  const base = {
    period: "1269",
    firstNumber: 4010,
    letterDate: "2026-12-01",
    payDay: 30,
    signerName: "",
    signerTitle: "",
    letters: [
      { recipient: "ผู้อำนวยการ ก", body: "ด้วย … ดังนี้", account: "413-1-00127-6", rows: [{ label: "ข้าราชการ", amount: 100.25 }, { label: "บำนาญ", amount: 50 }] },
      { recipient: "นายก ข", body: "ด้วย … ดังนี้", account: "447-0-32262-8", rows: [{ label: "", amount: 700 }] },
    ],
  };
  it("numbers, dates and totals each letter", () => {
    const r = makeLetters(base);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.letters.map((l) => l.letterNo)).toEqual(["4010 / 2569", "4011 / 2569"]);
    expect(r.letters[0]).toMatchObject({
      letterDate: "1  ธันวาคม  2569",
      enclosure: "รายการหักประจำเดือนธันวาคม  2569",
      payDate: "งวดวันที่  30  ธันวาคม  2569",
      total: 150.25,
      totalText: "(หนึ่งร้อยห้าสิบบาทยี่สิบห้าสตางค์)",
    });
    expect(r.letters[1].totalText).toBe("(เจ็ดร้อยบาทถ้วน)");
    expect(r.letters[0].signerName).toBe("นางจิรัชญา  รัตนะ");
  });
  it("refuses what would print wrong", () => {
    expect(makeLetters({ ...base, firstNumber: 0 })).toMatchObject({ ok: false });
    expect(makeLetters({ ...base, letterDate: "1/12/69" })).toMatchObject({ ok: false });
    expect(makeLetters({ ...base, payDay: 32 })).toMatchObject({ ok: false });
    expect(makeLetters({ ...base, letters: [] })).toMatchObject({ ok: false });
    expect(makeLetters({ ...base, letters: [{ ...base.letters[1], rows: [{ label: "", amount: NaN }] }] })).toMatchObject({ ok: false });
  });
});

it("checks a letter from the edit form", () => {
  expect(checkLetterInput({ recipient: " ก ", body: "ข", account: "413", rows: [{ label: "", units: ["x", "x"], lines: [] }] })).toEqual({
    ok: true,
    letter: { recipient: "ก", body: "ข", account: "413", rows: [{ label: "", units: ["x"], lines: [] }] },
  });
  expect(checkLetterInput({ recipient: "", body: "ข", account: "413", rows: [{}] }).ok).toBe(false);
  expect(checkLetterInput({ recipient: "ก", body: "ข", account: "413", rows: [] }).ok).toBe(false);
  expect(checkLetterInput({ recipient: "ก", body: "ข", account: "413", rows: [{ label: "a" }, { label: "" }] }).ok).toBe(false);
});

it("knows the cooperative's accounts", () => {
  expect(accountProblem("413-1-00127-6")).toBeNull();
  expect(accountProblem("447-0-32262-8 สาขาบึงกาฬ")).toBeNull();
  expect(accountProblem("477-0-32262-8")).toBeNull();
  expect(accountProblem("123-4-56789-0")).toMatch(/ไม่ใช่บัญชีของสหกรณ์/);
});

it("writes Thai dates", () => {
  expect(thaiDate("2027-01-05")).toBe("5  มกราคม  2570");
  expect(thaiDate("2027-13-05")).toBeNull();
  expect(defaultLetterDate("0170")).toBe("2027-01-01");
});

describe("the Word file", () => {
  it("lays each letter out with its table", async () => {
    const r = makeLetters({
      period: "1269",
      firstNumber: 1,
      letterDate: "2026-12-01",
      payDay: 30,
      signerName: "ผู้ลงนาม",
      signerTitle: "ตำแหน่ง",
      letters: [
        { recipient: "ผู้รับ ก", body: "ด้วย ก ดังนี้", account: "413-1-00127-6", rows: [{ label: "ข้าราชการ", amount: 1 }, { label: "บำนาญ", amount: 2 }] },
        { recipient: "ผู้รับ ข", body: "ด้วย ข ดังนี้", account: "447-0-32262-8", rows: [{ label: "", amount: 3 }] },
      ],
    });
    if (!r.ok) throw new Error(r.error);
    const xml = deductionLettersXml(r.letters).replace(/\u200b/g, "");
    for (const s of ["ผู้รับ ก", "รวมทั้งสิ้น", "3.00", "(สามบาทถ้วน)", "งวดวันที่", "สิ่งที่ส่งมาด้วย", "(ผู้ลงนาม)"]) expect(xml).toContain(s);
    expect(xml.match(/<w:pageBreakBefore\/>/g)).toHaveLength(1);
    const zip = await JSZip.loadAsync(await deductionLettersDocx(r.letters));
    expect(zip.file("word/document.xml")).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Reading last month's file: made-up letters in the shapes Word saves.

async function sheet(rows: (string | number | null)[][], merge?: string): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Sheet1");
  rows.forEach((r) => ws.addRow(r));
  if (merge) ws.mergeCells(merge);
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

function oleBin(xlsx: Uint8Array): Uint8Array {
  const cfb = CFB.utils.cfb_new();
  CFB.utils.cfb_add(cfb, "Package", Buffer.from(xlsx));
  return new Uint8Array(CFB.write(cfb, { type: "buffer" }) as Buffer);
}

const p = (text: string, ole?: string) =>
  `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r>${ole ? `<w:r><w:object><o:OLEObject Type="Embed" r:id="${ole}"/></w:object></w:r>` : ""}</w:p>`;

async function docx(parts: string, embeddings: Record<string, { id: string; data: Uint8Array }>): Promise<ArrayBuffer> {
  const zip = new JSZip();
  zip.file("word/document.xml", `<w:document><w:body>${parts}</w:body></w:document>`);
  zip.file(
    "word/_rels/document.xml.rels",
    `<Relationships>${Object.entries(embeddings)
      .map(([name, e]) => `<Relationship Id="${e.id}" Type="oleObject" Target="embeddings/${name}"/>`)
      .join("")}</Relationships>`
  );
  for (const [name, e] of Object.entries(embeddings)) zip.file(`word/embeddings/${name}`, e.data);
  return zip.generateAsync({ type: "arraybuffer" });
}

describe("importLetters", () => {
  it("reads letters with embedded sheets, OLE-wrapped sheets and Word tables", async () => {
    const multi = await sheet(
      [
        ["งวดวันที่ 30 ธันวาคม 2569"],
        ["ที่", "ชื่อบัญชี", "เลขที่บัญชี", "จำนวนเงิน/บาท"],
        [1, "สหกรณ์", "413-1-00127-6", null],
        [null, null, "ข้าราชการ", 100.25],
        [null, null, "บำนาญ เขต 9", 50],
        [null, null, "รวมทั้งสิ้น", 150.25],
        [null, "หนึ่งร้อยห้าสิบบาทยี่สิบห้าสตางค์", null, null],
      ],
      "B7:D7"
    );
    const single = await sheet([
      ["งวดวันที่ 30 ธันวาคม 2569"],
      ["ที่", "ชื่อบัญชี", "เลขที่บัญชี", "จำนวนเงิน/บาท"],
      [1, "สหกรณ์", "447-0-32262-8", 700],
      [null, "เจ็ดร้อยบาทถ้วน"],
    ]);
    const table =
      `<w:tbl><w:tr><w:tc>${p("ที่")}</w:tc><w:tc>${p("ชื่อบัญชี")}</w:tc><w:tc>${p("เลขที่บัญชี")}</w:tc><w:tc>${p("จำนวนเงิน")}</w:tc></w:tr>` +
      `<w:tr><w:tc>${p("1")}</w:tc><w:tc>${p("สหกรณ์")}</w:tc><w:tc>${p("413-1-00127-6")}</w:tc><w:tc>${p("1,234.50")}</w:tc></w:tr></w:tbl>`;
    const file = await docx(
      p("ที่  4010 / 2569\tสหกรณ์") +
        p("เรียน     ผู้อำนวยการ ก") +
        p("ด้วยสหกรณ์ ขอความอนุเคราะห์") +
        p("หักเงิน ดังนี้") +
        p("", "rIdA") +
        p("จึงเรียนมาเพื่อโปรดพิจารณา") +
        p("ที่ 4011 /2569") +
        p("เรียน นายก ข") +
        p("ด้วยสหกรณ์ ขอ ดังนี้") +
        p("", "rIdB") +
        p("ที่ 4012 / 2569") +
        p("เรียน ผู้รับ ค") +
        p("ด้วย ค ดังนี้") +
        table,
      { "Microsoft_Excel_Worksheet1.xlsx": { id: "rIdA", data: multi }, "oleObject2.bin": { id: "rIdB", data: oleBin(single) } }
    );
    const letters = await importLetters(file);
    expect(letters).toEqual([
      {
        letterNo: "4010 / 2569",
        recipient: "ผู้อำนวยการ ก",
        body: "ด้วยสหกรณ์ ขอความอนุเคราะห์ หักเงิน ดังนี้",
        account: "413-1-00127-6",
        rows: [
          { label: "ข้าราชการ", amount: 100.25 },
          { label: "บำนาญ เขต 9", amount: 50 },
        ],
      },
      { letterNo: "4011 /2569", recipient: "นายก ข", body: "ด้วยสหกรณ์ ขอ ดังนี้", account: "447-0-32262-8", rows: [{ label: "", amount: 700 }] },
      { letterNo: "4012 / 2569", recipient: "ผู้รับ ค", body: "ด้วย ค ดังนี้", account: "413-1-00127-6", rows: [{ label: "", amount: 1234.5 }] },
    ]);
  });

  it("asks for .docx when given the old .doc", async () => {
    const doc = oleBin(new Uint8Array([1, 2, 3]));
    await expect(importLetters(doc.buffer.slice(0) as ArrayBuffer)).rejects.toThrow(/\.docx/);
  });

  it("reads a grid only when it is the letter's table", () => {
    expect(readLetterGrid([["x", "y"]])).toBeNull();
  });
});

it("lets the deductions tab use the letters, and a viewer download them", () => {
  const viewer = { deductions: "view" } as const;
  expect(apiAccess(viewer, "GET", "/api/deduction-letters")).toEqual({ ok: true });
  expect(apiAccess(viewer, "POST", "/api/deduction-rounds/r1/letters")).toEqual({ ok: true });
  expect(apiAccess(viewer, "PUT", "/api/deduction-letters/x").ok).toBe(false);
  expect(apiAccess(viewer, "POST", "/api/deduction-letters/import").ok).toBe(false);
});

describe("summaryLines", () => {
  it("reads each labelled line of a สรุป page, whatever its columns", async () => {
    const { summaryLines } = await import("../lib/summarySheet");
    const lines = summaryLines([
      ["สรุปรายการหัก เดือน ธันวาคม 2569"],
      ["ที่", "หน่วย", "ยอดเงิน"],
      [1, "กลุ่ม ก", 1000.255],
      [2, "กลุ่ม ข", "2,000.50"],
      [null, "ลูกจ้าง", { formula: "x" }, 300],
      [null, "บำนาญ เขต 9", null],
      [null, "กลุ่ม ก", 5],
      [null, "รวมทั้งสิ้น", 3305.76],
    ]);
    expect(lines).toEqual([
      { label: "สรุป: กลุ่ม ก", key: "กลุ่มก", amounts: [1, 1000.26] },
      { label: "สรุป: กลุ่ม ข", key: "กลุ่มข", amounts: [2, 2000.5] },
      { label: "สรุป: ลูกจ้าง", key: "ลูกจ้าง", amounts: [300] },
      { label: "สรุป: กลุ่ม ก (2)", key: "กลุ่มก#2", amounts: [5] },
      { label: "สรุป: รวมทั้งสิ้น", key: "รวมทั้งสิ้น", amounts: [3305.76] },
    ]);
  });
  it("keys a line without its month, so next month finds it", async () => {
    const { lineKey } = await import("../lib/summarySheet");
    expect(lineKey("ยอดหัก เดือน ธันวาคม 2569")).toBe(lineKey("ยอดหัก เดือน มกราคม 2570"));
  });
  it("finds the สรุป page by name", async () => {
    const { isSummarySheet } = await import("../lib/summarySheet");
    expect(isSummarySheet("สรุป")).toBe(true);
    expect(isSummarySheet("สรุปหักไม่ได้")).toBe(false);
    expect(isSummarySheet("หน่วย")).toBe(false);
  });
});

it("reads the สรุป page out of a workbook, not its first page", async () => {
  const { readNamedSheetRows } = await import("../lib/excelUpload");
  const { isSummarySheet, summaryLines } = await import("../lib/summarySheet");
  const wb = new ExcelJS.Workbook();
  const unit = wb.addWorksheet("หน่วย");
  unit.addRow(["ที่", "เลขที่", "ชื่อ", "สหกรณ์"]);
  unit.addRow([1, "11111", "สมมติ หนึ่ง", 100]);
  const sum = wb.addWorksheet("สรุป");
  sum.addRow(["สรุปยอด"]);
  sum.addRow([null, "ข้าราชการ", 100]);
  sum.addRow([null, "ลูกจ้าง", 20]);
  sum.getCell("C4").value = { formula: "C2+C3", result: 120 };
  sum.getCell("B4").value = "รวม";
  const buf = await wb.xlsx.writeBuffer();
  const rows = await readNamedSheetRows(new File([buf as ArrayBuffer], "x.xlsx"), isSummarySheet);
  expect(summaryLines(rows ?? [])).toEqual([
    { label: "สรุป: ข้าราชการ", key: "ข้าราชการ", amounts: [100] },
    { label: "สรุป: ลูกจ้าง", key: "ลูกจ้าง", amounts: [20] },
    { label: "สรุป: รวม", key: "รวม", amounts: [120] },
  ]);
  expect(await readNamedSheetRows(new File([buf as ArrayBuffer], "x.xlsx"), (n) => n === "ไม่มี")).toBeNull();
});

describe("suggestUnits", () => {
  const units = ["ร.ร.ทดสอบวิทยา และบำนาญ", "ทต.บ้านทดสอบ", "วท.เมืองสมมติ", "เทศบาลนครเมืองสมมติ", "สกร.หนองคาย", "สกร.บึงกาฬ", "อบจ.หนองคาย", "วิทยาลัยอาชีว นค", "ตจว1"];
  it("ranks the unit written short above the rest", async () => {
    const { suggestUnits } = await import("../lib/deductionLetter");
    expect(suggestUnits("นายกเทศมนตรีเทศบาลตำบลบ้านทดสอบ", "", units)[0]).toBe("ทต.บ้านทดสอบ");
    expect(suggestUnits("ผู้อำนวยการวิทยาลัยเทคนิคเมืองสมมติ", "", units)[0]).toBe("วท.เมืองสมมติ");
    expect(suggestUnits("นายกเทศมนตรีเทศบาลนครเมืองสมมติ", "", units)[0]).toBe("เทศบาลนครเมืองสมมติ");
    expect(suggestUnits("ผู้อำนวยการสำนักงานส่งเสริมการเรียนรู้ประจำจังหวัดบึงกาฬ", "", units)[0]).toBe("สกร.บึงกาฬ");
    expect(suggestUnits("นายกองค์การบริหารส่วนจังหวัดหนองคาย", "", units)[0]).toBe("อบจ.หนองคาย");
    expect(suggestUnits("ผู้อำนวยการวิทยาลัยอาชีวศึกษาหนองคาย", "", units)[0]).toBe("วิทยาลัยอาชีว นค");
    expect(suggestUnits("ผู้อำนวยการโรงเรียนทดสอบวิทยา", "บำนาญ", units)[0]).toBe("ร.ร.ทดสอบวิทยา และบำนาญ");
  });
  it("leaves out names with little in common", async () => {
    const { suggestUnits } = await import("../lib/deductionLetter");
    expect(suggestUnits("นายกเทศมนตรีเทศบาลตำบลบ้านทดสอบ", "", units)).not.toContain("ตจว1");
  });
});

describe("blocks of a unit's main page", () => {
  // Made-up members in the shape of ศึกษาธิการ จ.บึงกาฬ's file: staff, a
  // subtotal left as a formula, a heading, pensioners, a subtotal.
  const sheet: unknown[][] = [
    ["สหกรณ์ออมทรัพย์ครูหนองคาย จำกัด"],
    ["รายงานการเรียกเก็บ หน่วยทดสอบ ประจำเดือน ธันวาคม 2569"],
    ["ลำดับ", "ทะเบียน", "ชื่อ-ชื่อสกุล", "แจ้งหัก", "สสค", "รวม"],
    [1, 11111, "สมมติ หนึ่ง", 1000, 450, 1450],
    [2, 22222, "สมมติ สอง", 500.5, 450, 950.5],
    [null, null, null, null, null, null],
    [null, "บำนาญ หน่วยทดสอบ", null, null, null, null],
    [1, 33333, "สมมติ สาม", 300, 450, 750],
    [null, null, null, { formula: "SUM(D8:D8)" }, null, null],
  ];
  it("reads the total under a ทะเบียน heading", async () => {
    const { deductionFileTotal } = await import("../lib/deductionFileTotal");
    expect(deductionFileTotal(sheet)).toMatchObject({ amount: 1800.5, memberCount: 3, column: "แจ้งหัก" });
  });
  it("sums each block and names it by its heading", async () => {
    const { blockLines } = await import("../lib/summarySheet");
    expect(blockLines(sheet)).toEqual([
      { label: "ช่วงที่ 1", key: "ช่วง:1", amounts: [1500.5] },
      { label: "ช่วง บำนาญ หน่วยทดสอบ", key: "ช่วง:บำนาญหน่วยทดสอบ", amounts: [300] },
    ]);
  });
  it("gives no blocks for a page of one block", async () => {
    const { blockLines } = await import("../lib/summarySheet");
    expect(blockLines(sheet.slice(0, 6))).toEqual([]);
  });
  it("matches a letter's rows to the blocks", async () => {
    const { blockLines } = await import("../lib/summarySheet");
    const files = [{ unitName: "หน่วยทดสอบ", amount: 1800.5, summary: blockLines(sheet) }];
    const got = guessSources([{ label: "ข้าราชการ", amount: 1500.5 }, { label: "บำนาญ", amount: 300 }], files);
    expect(got.map((g) => g.lines[0]?.key)).toEqual(["ช่วง:1", "ช่วง:บำนาญหน่วยทดสอบ"]);
  });
  it("takes a figure found twice in one file once", () => {
    const files = [
      {
        unitName: "เขตทดสอบ",
        amount: 9,
        summary: [
          { label: "สรุป: ข้าราชการ", key: "ข้าราชการ", amounts: [500] },
          { label: "ช่วงที่ 1", key: "ช่วง:1", amounts: [500] },
        ],
      },
    ];
    expect(guessSources([{ label: "", amount: 500 }], files)[0].lines[0]?.key).toBe("ข้าราชการ");
  });
});
