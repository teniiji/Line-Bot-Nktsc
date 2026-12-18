import JSZip from "jszip";
import ExcelJS from "exceljs";
import CFB from "cfb";
import type { ImportedRow } from "./deductionLetter";

// Reads last month's หนังสือขอความอนุเคราะห์หักเงิน — the Word file staff
// kept by hand, saved as .docx — into letters: who each is to, its
// paragraph, its account and the rows of its table with their amounts (the
// amounts only to match rows to the round's units, lib/deductionLetter.ts
// guessSources; they are not kept).
//
// Each letter starts at its "ที่ 4010 / 2569" line. Its table is an Excel
// sheet embedded in the page: a part of its own in the .docx (an .xlsx, or
// an OLE .bin holding the .xlsx as its Package stream), referenced from an
// <o:OLEObject> in the text. A letter whose table was typed as a Word table
// is read from that instead. The old .doc format cannot be read here: Word
// saves it as .docx with "Save As".
//
// Runs in the browser: the file can be larger than a request to the server
// may be, and only what was read from it is sent on.

export interface ImportedLetter {
  letterNo: string;
  recipient: string;
  body: string;
  account: string;
  rows: ImportedRow[];
}

const decode = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, "&");

const clean = (s: string) => s.replace(/[\s\u200b]+/g, " ").trim();

// The body's top-level blocks in order: a paragraph's text and the OLE
// objects in it, or a table's cells.
type Block = { kind: "p"; text: string; ole: string[] } | { kind: "tbl"; cells: string[][] };

function paragraphText(xml: string): string {
  let out = "";
  const re = /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:br\/>/g;
  for (let m; (m = re.exec(xml)); ) out += m[1] !== undefined ? decode(m[1]) : " ";
  return out;
}

function blocks(document: string): Block[] {
  const body = document.slice(document.indexOf("<w:body>"));
  const out: Block[] = [];
  let i = 0;
  while (i < body.length) {
    const p = body.indexOf("<w:p", i);
    const t = body.indexOf("<w:tbl>", i);
    if (p < 0 && t < 0) break;
    if (t >= 0 && (p < 0 || t < p)) {
      // Tables may hold tables: find the matching close.
      let depth = 0;
      let j = t;
      const tag = /<w:tbl>|<\/w:tbl>/g;
      tag.lastIndex = t;
      for (let m; (m = tag.exec(body)); ) {
        depth += m[0] === "<w:tbl>" ? 1 : -1;
        if (depth === 0) {
          j = m.index + m[0].length;
          break;
        }
      }
      const xml = body.slice(t, j);
      const rows = xml.match(/<w:tr[ >][\s\S]*?<\/w:tr>/g) ?? [];
      out.push({ kind: "tbl", cells: rows.map((r) => (r.match(/<w:tc>[\s\S]*?<\/w:tc>/g) ?? []).map((c) => clean(paragraphText(c)))) });
      i = j;
      continue;
    }
    // "<w:pPr" and "<w:proofErr" start with "<w:p" too.
    const next = body[p + 4];
    if (next !== ">" && next !== " ") {
      i = p + 4;
      continue;
    }
    const end = body.indexOf("</w:p>", p);
    const xml = body.slice(p, end < 0 ? body.length : end + 6);
    const ole = Array.from(xml.matchAll(/<o:OLEObject\b[^>]*\br:id="([^"]+)"/g), (m) => m[1]);
    out.push({ kind: "p", text: paragraphText(xml), ole });
    i = end < 0 ? body.length : end + 6;
  }
  return out;
}

// A cell's value: a number, a formula's cached result, or text.
function cellValue(v: ExcelJS.CellValue): string | number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number" || typeof v === "string") return v;
  if (typeof v === "object" && "result" in v) {
    const r = (v as { result?: unknown }).result;
    return typeof r === "number" || typeof r === "string" ? r : null;
  }
  if (typeof v === "object" && "richText" in v) return (v as ExcelJS.CellRichTextValue).richText.map((t) => t.text).join("");
  return null;
}

const toNumber = (v: string | number | null): number | null => {
  if (typeof v === "number") return v;
  if (typeof v !== "string") return null;
  const n = Number(v.replace(/[,\s]/g, ""));
  return v.trim() && Number.isFinite(n) ? n : null;
};

// The table as rows of four cells (ที่ | ชื่อบัญชี | เลขที่บัญชี | จำนวนเงิน):
// the account and amounts out of it. Null when it is not this table.
export function readLetterGrid(grid: (string | number | null)[][]): { account: string; rows: ImportedRow[] } | null {
  const first = grid.findIndex((r) => toNumber(r[0] ?? null) === 1 && typeof r[2] === "string" && /\d{3}-\d/.test(r[2] as string));
  if (first < 0) return null;
  const account = clean(String(grid[first][2]));
  const single = toNumber(grid[first][3] ?? null);
  const rows: ImportedRow[] = [];
  for (const r of grid.slice(first + 1)) {
    const label = typeof r[2] === "string" ? clean(r[2]) : "";
    const amount = toNumber(r[3] ?? null);
    // The total, and the amount in words — a merged cell, which reads the
    // same in every column it covers — are not rows.
    if (!label || amount === null || /รวม/.test(label)) continue;
    rows.push({ label, amount });
  }
  if (rows.length === 0) rows.push({ label: "", amount: single });
  return { account, rows };
}

async function workbookGrid(bytes: Uint8Array): Promise<(string | number | null)[][] | null> {
  let xlsx = bytes;
  // An OLE container: the workbook is its Package stream.
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) {
    const cfb = CFB.read(bytes, { type: "array" });
    const pkg = CFB.find(cfb, "Package");
    if (!pkg?.content) return null;
    xlsx = Uint8Array.from(pkg.content as ArrayLike<number>);
  }
  if (xlsx[0] !== 0x50 || xlsx[1] !== 0x4b) return null;
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(xlsx.buffer.slice(xlsx.byteOffset, xlsx.byteOffset + xlsx.byteLength) as ArrayBuffer);
  } catch {
    return null;
  }
  const ws = wb.worksheets[0];
  if (!ws) return null;
  const grid: (string | number | null)[][] = [];
  ws.eachRow({ includeEmpty: true }, (row, n) => {
    const cells: (string | number | null)[] = [];
    for (let c = 1; c <= 4; c++) cells.push(cellValue(row.getCell(c).value));
    grid[n - 1] = cells;
  });
  return Array.from(grid, (r) => r ?? []);
}

export class LetterImportError extends Error {}

export async function importLetters(file: ArrayBuffer): Promise<ImportedLetter[]> {
  const bytes = new Uint8Array(file);
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) {
    throw new LetterImportError("ไฟล์นี้เป็น Word แบบเก่า (.doc) — เปิดใน Word แล้วกด บันทึกเป็น (Save As) เลือกชนิด .docx ก่อน");
  }
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(file);
  } catch {
    throw new LetterImportError("อ่านไฟล์ไม่ได้ — ต้องเป็นไฟล์ Word (.docx)");
  }
  const document = await zip.file("word/document.xml")?.async("string");
  if (!document) throw new LetterImportError("ไม่ใช่ไฟล์ Word (.docx)");
  const rels = (await zip.file("word/_rels/document.xml.rels")?.async("string")) ?? "";
  const target = new Map(Array.from(rels.matchAll(/<Relationship\b[^>]*>/g), (m) => {
    const id = /\bId="([^"]+)"/.exec(m[0])?.[1] ?? "";
    const t = /\bTarget="([^"]+)"/.exec(m[0])?.[1] ?? "";
    return [id, t.startsWith("/") ? t.slice(1) : `word/${t}`] as const;
  }));

  const letters: (ImportedLetter & { grids: (() => Promise<(string | number | null)[][] | null>)[] })[] = [];
  let bodyOpen = false;
  for (const b of blocks(document)) {
    const current = letters[letters.length - 1];
    if (b.kind === "tbl") {
      if (current) current.grids.push(async () => b.cells);
      continue;
    }
    const text = clean(b.text);
    const start = /^ที่\s*(\d+\s*\/\s*\d{4})/.exec(text);
    if (start) {
      letters.push({ letterNo: start[1].replace(/\s+/g, " "), recipient: "", body: "", account: "", rows: [], grids: [] });
      bodyOpen = false;
    }
    const letter = letters[letters.length - 1];
    if (!letter) continue;
    for (const id of b.ole) {
      const path = target.get(id);
      const part = path ? zip.file(path) : null;
      if (part) letter.grids.push(async () => workbookGrid(await part.async("uint8array")));
    }
    const to = /^เรียน\s+(.+)$/.exec(text);
    if (to && !letter.recipient) letter.recipient = to[1];
    if (/^ด้วย/.test(text) && !letter.body) bodyOpen = true;
    if (bodyOpen) {
      letter.body = clean(`${letter.body} ${text}`);
      if (/ดังนี้\s*$/.test(text) || /^จึงเรียน/.test(text)) bodyOpen = false;
    }
  }

  const out: ImportedLetter[] = [];
  for (const l of letters) {
    let table: ReturnType<typeof readLetterGrid> = null;
    for (const g of l.grids) {
      const grid = await g();
      table = grid ? readLetterGrid(grid) : null;
      if (table) break;
    }
    if (!l.recipient) continue;
    out.push({
      letterNo: l.letterNo,
      recipient: l.recipient,
      body: l.body.replace(/\s*จึงเรียน.*$/, ""),
      account: table?.account ?? "",
      rows: table?.rows ?? [{ label: "", amount: null }],
    });
  }
  if (out.length === 0) throw new LetterImportError("ไม่พบหนังสือในไฟล์ — หนังสือแต่ละฉบับต้องขึ้นต้นด้วยบรรทัด \"ที่ 4010 / 2569\"");
  return out;
}
