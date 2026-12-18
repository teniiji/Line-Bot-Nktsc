import { FIRST_LINE, LABEL_TAB, cell as baseCell, packDocx, para, seal, wrapDocument, type PageSetup } from "./defaultNoticeDocx";
import { COOP_ACCOUNT_NAME, LETTER_CONTACT, LETTER_SUBJECT, type MadeLetter } from "./deductionLetter";

// The month's หนังสือขอความอนุเคราะห์หักเงิน as one Word file, a page each,
// laid out like the form staff kept by hand: the seal, the number and the
// cooperative's address, the date, เรื่อง / เรียน / สิ่งที่ส่งมาด้วย, the
// paragraph, the table of the account and amounts with the total in words,
// the signature and the ฝ่ายสินเชื่อ contact lines. The table is a real
// Word table rather than the embedded Excel sheet the old file used, so it
// prints the same everywhere and can still be edited in Word.

// The form's own page: TH SarabunPSK 16 on A4 with its narrow margins, so a
// letter stays on one page in Word as the hand-kept file's did.
const FONT = "TH SarabunPSK";
const PAGE: PageSetup = { w: 11906, h: 16838, top: 454, right: 1009, bottom: 284, left: 1582 };
const TEXT_WIDTH = PAGE.w - PAGE.left - PAGE.right;
// Where the address and the signature start.
const RIGHT_BLOCK = 4100;

const money = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const WIDTHS = [600, 3700, 2600, TEXT_WIDTH - 600 - 3700 - 2600];
const BORDER =
  '<w:top w:val="single" w:sz="4" w:space="0" w:color="000000"/><w:left w:val="single" w:sz="4" w:space="0" w:color="000000"/>' +
  '<w:bottom w:val="single" w:sz="4" w:space="0" w:color="000000"/><w:right w:val="single" w:sz="4" w:space="0" w:color="000000"/>' +
  '<w:insideH w:val="single" w:sz="4" w:space="0" w:color="000000"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="000000"/>';

const tr = (cells: string) => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${cells}</w:tr>`;
// The table at 14 pt, as small as the old file's embedded sheet printed, so
// the account's name and the amounts sit on one line each.
const TABLE_SIZE = 28;
const cell = (text: string, width: number, o: Parameters<typeof baseCell>[2] = {}) => baseCell(text, width, { size: TABLE_SIZE, ...o });

export function letterTable(l: MadeLetter): string {
  const [a, b, c, d] = WIDTHS;
  const single = l.rows.length === 1 && !l.rows[0].label;
  const rows = [
    tr(cell(l.payDate, TEXT_WIDTH, { bold: true, align: "center", span: 4 })),
    tr(
      cell("ที่", a, { bold: true, align: "center" }) +
        cell("ชื่อบัญชี", b, { bold: true, align: "center" }) +
        cell("เลขที่บัญชี", c, { bold: true, align: "center" }) +
        cell("จำนวนเงิน/บาท", d, { bold: true, align: "center" })
    ),
    tr(
      cell("1", a, { align: "center" }) +
        cell(COOP_ACCOUNT_NAME, b) +
        cell(l.account, c, { align: "center" }) +
        cell(single ? money(l.total) : "", d, { align: "right", bold: single })
    ),
  ];
  if (!single) {
    for (const r of l.rows) rows.push(tr(cell("", a) + cell("", b) + cell(r.label, c, { align: "right" }) + cell(money(r.amount), d, { align: "right" })));
    rows.push(tr(cell("", a) + cell("", b) + cell("รวมทั้งสิ้น", c, { align: "right", bold: true }) + cell(money(l.total), d, { align: "right", bold: true })));
  }
  rows.push(tr(cell("", a) + cell(l.totalText, b + c + d, { align: "center", bold: true, span: 3 })));
  return (
    `<w:tbl><w:tblPr><w:tblW w:w="${TEXT_WIDTH}" w:type="dxa"/><w:tblBorders>${BORDER}</w:tblBorders><w:tblLayout w:type="fixed"/>` +
    `<w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr>` +
    `<w:tblGrid>${WIDTHS.map((w) => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>${rows.join("")}</w:tbl>`
  );
}

function letterXml(l: MadeLetter, index: number): string {
  const out: string[] = [seal(index > 0, index + 1)];
  out.push(para(`ที่ ${l.letterNo}\tสหกรณ์ออมทรัพย์ครูหนองคาย จำกัด`, { tabs: [RIGHT_BLOCK] }));
  out.push(para("เลขที่ 143 ถนนประจักษ์ ตำบลในเมือง", { left: RIGHT_BLOCK }));
  out.push(para("อำเภอเมือง จังหวัดหนองคาย 43000", { left: RIGHT_BLOCK }));
  out.push(para(l.letterDate, { left: RIGHT_BLOCK - 600, before: 80 }));
  const labelled = (label: string, text: string, before = 0, tab = LABEL_TAB) =>
    para(`${label}\t${text}`, { left: tab, hanging: tab, tabs: [tab], before });
  out.push(labelled("เรื่อง", LETTER_SUBJECT, 80));
  out.push(labelled("เรียน", l.recipient, 60));
  out.push(labelled("สิ่งที่ส่งมาด้วย", l.enclosure, 60, 1800));
  out.push(para(l.body, { firstLine: FIRST_LINE, before: 80, keepNext: true }));
  out.push(para("", { keepNext: true, size: 16 }));
  out.push(letterTable(l));
  out.push(para("จึงเรียนมาเพื่อโปรดพิจารณาให้ความอนุเคราะห์", { firstLine: FIRST_LINE, before: 120 }));
  out.push(para("ขอแสดงความนับถือ", { left: RIGHT_BLOCK - 1200, align: "center", before: 120, keepNext: true }));
  // Room to sign.
  out.push(para("", { keepNext: true, size: 28 }), para("", { keepNext: true, size: 28 }));
  out.push(para(`(${l.signerName})`, { left: RIGHT_BLOCK - 1200, align: "center", keepNext: true }));
  out.push(para(l.signerTitle, { left: RIGHT_BLOCK - 1200, align: "center", keepNext: true }));
  LETTER_CONTACT.forEach((line, i) => out.push(para(line, { before: i === 0 ? 160 : 0, size: 24, tabs: [3600] })));
  return out.join("");
}

export function deductionLettersXml(letters: MadeLetter[]): string {
  return wrapDocument(letters.map(letterXml).join(""), PAGE);
}

export function deductionLettersDocx(letters: MadeLetter[]): Promise<Buffer> {
  return packDocx(deductionLettersXml(letters), FONT);
}
