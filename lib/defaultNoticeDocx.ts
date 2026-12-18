import JSZip from "jszip";
import { COOP_SEAL_PNG_BASE64 } from "./coopSeal";
import type { Letter } from "./defaultNotice";

// Lays the letters from lib/defaultNotice.ts out as one Word file, a page
// each, the way the legal desk's form looks: the seal, the cooperative's
// address on the right, เรื่อง / เรียน / อ้างถึง, the body, the table of
// months missed, and the signature block. Angsana New 16 on A4, like the
// form.
//
// Thai is written without spaces, so Word finds nowhere to break a line and
// wraps a sentence early, leaving the right of the page empty. A zero-width
// space between words gives it somewhere to break without showing anything
// — Intl.Segmenter knows where the Thai words are. Paragraphs are left
// aligned: justifying stretches Thai badly.

const FONT = "Angsana New";
const SIZE = 32; // half-points: 16 pt
const PAGE = { w: 11906, h: 16838, top: 567, right: 1134, bottom: 709, left: 1440 };
export const TEXT_WIDTH = PAGE.w - PAGE.left - PAGE.right;
export const RIGHT_BLOCK = 4700; // where the address and signature start
export const LABEL_TAB = 1000; // เรื่อง / เรียน / อ้างถึง
export const FIRST_LINE = 1440;

const segmenter =
  typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter("th", { granularity: "word" }) : null;
const THAI = /[฀-๿]/;

export function withThaiBreaks(text: string): string {
  if (!segmenter) return text;
  let out = "";
  let previousThai = false;
  for (const { segment } of segmenter.segment(text)) {
    const thai = THAI.test(segment);
    if (thai && previousThai) out += "​";
    out += segment;
    previousThai = thai;
  }
  return out;
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

interface RunOpts {
  bold?: boolean;
  size?: number;
}

function run(text: string, o: RunOpts = {}): string {
  const rPr = `${o.bold ? "<w:b/><w:bCs/>" : ""}${o.size ? `<w:sz w:val="${o.size}"/><w:szCs w:val="${o.size}"/>` : ""}`;
  // A tab in the text is a tab stop, as in the form's own layout.
  return text
    .split("\t")
    .map((part, i) => `${i > 0 ? `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ""}<w:tab/></w:r>` : ""}${part ? `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ""}<w:t xml:space="preserve">${esc(withThaiBreaks(part))}</w:t></w:r>` : ""}`)
    .join("");
}

export interface ParaOpts extends RunOpts {
  align?: "left" | "center" | "right";
  left?: number;
  hanging?: number;
  firstLine?: number;
  before?: number;
  tabs?: number[];
  pageBreakBefore?: boolean;
  keepNext?: boolean;
}

export function para(text: string, o: ParaOpts = {}): string {
  const ind =
    o.left || o.hanging || o.firstLine
      ? `<w:ind w:left="${o.left ?? 0}"${o.hanging ? ` w:hanging="${o.hanging}"` : ""}${o.firstLine ? ` w:firstLine="${o.firstLine}"` : ""}/>`
      : "";
  const tabs = o.tabs?.length ? `<w:tabs>${o.tabs.map((t) => `<w:tab w:val="left" w:pos="${t}"/>`).join("")}</w:tabs>` : "";
  const pPr =
    // In the order the schema gives them: Word rejects a file that has
    // pageBreakBefore ahead of keepNext.
    (o.keepNext ? "<w:keepNext/>" : "") +
    (o.pageBreakBefore ? "<w:pageBreakBefore/>" : "") +
    tabs +
    `<w:spacing w:before="${o.before ?? 0}" w:after="0"/>` +
    ind +
    `<w:jc w:val="${o.align ?? "left"}"/>`;
  return `<w:p><w:pPr>${pPr}</w:pPr>${run(text, o)}</w:p>`;
}

export function seal(pageBreakBefore: boolean, id: number): string {
  const cx = 962025;
  const cy = 952500;
  return (
    `<w:p><w:pPr>${pageBreakBefore ? "<w:pageBreakBefore/>" : ""}<w:spacing w:before="0" w:after="0"/><w:jc w:val="center"/></w:pPr><w:r><w:drawing>` +
    `<wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="seal ${id}"/>` +
    `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
    `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="0" name="seal.png"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="rIdSeal"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>` +
    `</a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`
  );
}

export function cell(text: string, width: number, o: { bold?: boolean; align?: "left" | "center" | "right"; span?: number; size?: number } = {}): string {
  return (
    `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${o.span && o.span > 1 ? `<w:gridSpan w:val="${o.span}"/>` : ""}<w:vAlign w:val="center"/></w:tcPr>` +
    `<w:p><w:pPr><w:spacing w:before="0" w:after="0"/><w:jc w:val="${o.align ?? "left"}"/></w:pPr>${run(text, { bold: o.bold, size: o.size })}</w:p></w:tc>`
  );
}

function table(t: Letter["table"]): string {
  const first = 1700;
  const last = 1900;
  const middle = t.headers.length - 2;
  const each = middle > 0 ? Math.floor((TEXT_WIDTH - first - last) / middle) : 0;
  const widths = [first, ...Array(middle).fill(each), last];
  const border = '<w:top w:val="single" w:sz="4" w:space="0" w:color="000000"/><w:left w:val="single" w:sz="4" w:space="0" w:color="000000"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="000000"/><w:right w:val="single" w:sz="4" w:space="0" w:color="000000"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="000000"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="000000"/>';
  const head = `<w:tr><w:trPr><w:tblHeader/><w:cantSplit/></w:trPr>${t.headers.map((h, i) => cell(h, widths[i], { bold: true, align: "center" })).join("")}</w:tr>`;
  const body = t.rows
    .map((r) => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${r.map((v, i) => cell(v, widths[i], { align: i === 0 ? "center" : "right" })).join("")}</w:tr>`)
    .join("");
  const total = `<w:tr><w:trPr><w:cantSplit/></w:trPr>${cell(t.totalLabel, first, { bold: true, align: "center" })}${cell(t.totalText, TEXT_WIDTH - first, { bold: true, align: "center", span: widths.length - 1 })}</w:tr>`;
  return (
    `<w:tbl><w:tblPr><w:tblW w:w="${TEXT_WIDTH}" w:type="dxa"/><w:tblBorders>${border}</w:tblBorders><w:tblLayout w:type="fixed"/>` +
    `<w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr>` +
    `<w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>${head}${body}${total}</w:tbl>`
  );
}

function letterXml(l: Letter, index: number): string {
  const first = index === 0;
  const out: string[] = [seal(!first, index + 1)];
  out.push(para(`ที่ ${l.letterNo}\tสหกรณ์ออมทรัพย์ครูหนองคาย จำกัด`, { tabs: [RIGHT_BLOCK] }));
  out.push(para("เลขที่ 143 ถนนประจักษ์ ตำบลในเมือง", { left: RIGHT_BLOCK }));
  out.push(para("อำเภอเมือง จังหวัดหนองคาย 43000", { left: RIGHT_BLOCK }));
  out.push(para(l.letterDate, { left: 4100, before: 100 }));
  const labelled = (label: string, text: string, before = 0) =>
    para(`${label}\t${text}`, { left: LABEL_TAB, hanging: LABEL_TAB, tabs: [LABEL_TAB], before });
  out.push(labelled("เรื่อง", l.subject, 100));
  out.push(labelled("เรียน", l.to, 60));
  l.references.forEach((lines, i) => {
    out.push(i === 0 ? labelled("อ้างถึง", lines[0], 60) : para(lines[0], { left: LABEL_TAB }));
    for (const more of lines.slice(1)) out.push(para(more, { left: LABEL_TAB + 360 }));
  });
  l.body.forEach((text, i) => out.push(para(text, { firstLine: FIRST_LINE, before: i === 0 ? 100 : 40, keepNext: i === l.body.length - 1 })));
  out.push(table(l.table));
  l.after.forEach((text) => out.push(para(text, { firstLine: FIRST_LINE, before: 100 })));
  out.push(para(l.closing, { firstLine: FIRST_LINE, before: 60 }));
  out.push(para("ขอแสดงความนับถือ", { left: RIGHT_BLOCK - 900, align: "center", before: 160, keepNext: true }));
  out.push(para("", { keepNext: true }), para("", { keepNext: true }));
  out.push(para(`(${l.signerName})`, { left: RIGHT_BLOCK - 900, align: "center", keepNext: true }));
  l.signerTitle.forEach((t) => out.push(para(t, { left: RIGHT_BLOCK - 900, align: "center", keepNext: true })));
  if (l.contact) out.push(para(l.contact, { before: 200, size: 28 }));
  return out.join("");
}

const NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ' +
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
  'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';

export function documentXml(letters: Letter[]): string {
  return wrapDocument(letters.map((l, i) => letterXml(l, i)).join(""));
}

// The page and its margins around a body of paragraphs and tables.
export interface PageSetup {
  w: number;
  h: number;
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export function wrapDocument(body: string, page: PageSetup = PAGE): string {
  const sect = `<w:sectPr><w:pgSz w:w="${page.w}" w:h="${page.h}" w:code="9"/><w:pgMar w:top="${page.top}" w:right="${page.right}" w:bottom="${page.bottom}" w:left="${page.left}" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${body}${sect}</w:body></w:document>`;
}

const styles = (font: string) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
  `<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr>` +
  `<w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:eastAsia="${font}" w:cs="${font}"/><w:sz w:val="${SIZE}"/><w:szCs w:val="${SIZE}"/>` +
  `<w:lang w:val="en-US" w:eastAsia="en-US" w:bidi="th-TH"/></w:rPr></w:rPrDefault>` +
  `<w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>` +
  `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>` +
  `<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblCellMar><w:left w:w="108" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>` +
  `</w:styles>`;

const CONTENT_TYPES =
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
  `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
  `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
  `<Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>` +
  `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
  `<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>` +
  `</Types>`;

const ROOT_RELS =
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
  `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>` +
  `</Relationships>`;

const DOC_RELS =
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
  `<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
  `<Relationship Id="rIdSeal" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/seal.png"/>` +
  `</Relationships>`;

export async function lettersDocx(letters: Letter[]): Promise<Buffer> {
  return packDocx(documentXml(letters));
}

// A Word file of one document.xml, with the seal as its one image.
export async function packDocx(document: string, font: string = FONT): Promise<Buffer> {
  const zip = new JSZip();
  zip.file("[Content_Types].xml", CONTENT_TYPES);
  zip.file("_rels/.rels", ROOT_RELS);
  zip.file("word/_rels/document.xml.rels", DOC_RELS);
  zip.file("word/styles.xml", styles(font));
  zip.file("word/document.xml", document);
  zip.file("word/media/seal.png", Buffer.from(COOP_SEAL_PNG_BASE64, "base64"));
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
