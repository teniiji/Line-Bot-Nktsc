import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import ExcelJS from "exceljs";
import CFB from "cfb";
import {
  accountProblem,
  checkLetterInput,
  defaultLetterDate,
  guessUnits,
  makeLetters,
  rowAmounts,
  thaiDate,
} from "../lib/deductionLetter";
import { deductionLettersDocx, deductionLettersXml } from "../lib/deductionLetterDocx";
import { importLetters, readLetterGrid } from "../lib/deductionLetterImport";
import { apiAccess } from "../lib/permissions";

describe("rowAmounts", () => {
  const files = [
    { unitName: "หน่วย ก", amount: 1000 },
    { unitName: "หน่วย ข", amount: 250.5 },
    { unitName: "รวม ค", amount: 900 },
    { unitName: "ยังไม่มีไฟล์", amount: null },
  ];
  it("adds up each row's units", () => {
    const r = rowAmounts({ rows: [{ label: "ข้าราชการ", units: ["หน่วย ก", "หน่วย ข"] }] }, files);
    expect(r[0]).toMatchObject({ amount: 1250.5, problem: null });
  });
  it("says why a row has no amount", () => {
    const r = rowAmounts(
      {
        rows: [
          { label: "a", units: [] },
          { label: "b", units: ["ไม่มีในรอบ"] },
          { label: "c", units: ["ยังไม่มีไฟล์"] },
        ],
      },
      files
    );
    expect(r.map((x) => x.amount)).toEqual([null, null, null]);
    expect(r[0].problem).toMatch(/ยังไม่ได้เลือก/);
    expect(r[1].problem).toMatch(/ไม่มี "ไม่มีในรอบ"/);
    expect(r[2].problem).toMatch(/ยังไม่มีไฟล์/);
  });
  it("leaves rows that share one file for staff to split", () => {
    const r = rowAmounts({ rows: [{ label: "ข้าราชการ", units: ["รวม ค"] }, { label: "บำนาญ", units: ["รวม ค"] }] }, files);
    expect(r.every((x) => x.amount === null && /ใส่ยอดแยก/.test(x.problem ?? ""))).toBe(true);
  });
});

describe("guessUnits", () => {
  const files = [
    { unitName: "เขต ก", amount: 100.25 },
    { unitName: "บำนาญ ก", amount: 50 },
    { unitName: "รร ข", amount: 300 },
    { unitName: "สอง 1", amount: 70 },
    { unitName: "สอง 2", amount: 70 },
  ];
  it("matches each row by its amount", () => {
    expect(guessUnits([{ label: "ข้าราชการ", amount: 100.25 }, { label: "บำนาญ", amount: 50 }], files)).toEqual([["เขต ก"], ["บำนาญ ก"]]);
  });
  it("matches a letter whose rows are one file by its total", () => {
    expect(guessUnits([{ label: "ข้าราชการ", amount: 200 }, { label: "บำนาญ", amount: 100 }], files)).toEqual([["รร ข"], ["รร ข"]]);
  });
  it("does not guess between two files of the same amount, or reuse one", () => {
    expect(guessUnits([{ label: "", amount: 70 }], files)).toEqual([[]]);
    const taken = new Set<string>();
    expect(guessUnits([{ label: "", amount: 300 }], files, taken)).toEqual([["รร ข"]]);
    expect(guessUnits([{ label: "", amount: 300 }], files, taken)).toEqual([[]]);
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
  expect(checkLetterInput({ recipient: " ก ", body: "ข", account: "413", rows: [{ label: "", units: ["x", "x"] }] })).toEqual({
    ok: true,
    letter: { recipient: "ก", body: "ข", account: "413", rows: [{ label: "", units: ["x"] }] },
  });
  expect(checkLetterInput({ recipient: "", body: "ข", account: "413", rows: [{}] }).ok).toBe(false);
  expect(checkLetterInput({ recipient: "ก", body: "ข", account: "413", rows: [] }).ok).toBe(false);
  expect(checkLetterInput({ recipient: "ก", body: "ข", account: "413", rows: [{ label: "a" }, { label: "" }] }).ok).toBe(false);
});

it("knows the cooperative's accounts", () => {
  expect(accountProblem("413-1-00127-6")).toBeNull();
  expect(accountProblem("447-0-32262-8 สาขาบึงกาฬ")).toBeNull();
  expect(accountProblem("477-0-32262-8")).toMatch(/ไม่ใช่บัญชีของสหกรณ์/);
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
