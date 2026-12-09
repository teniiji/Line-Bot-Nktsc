import CFB from "cfb";

// Reading an old-format .xls (Excel 97–2003, "BIFF8"; and Excel 5/95, BIFF5)
// into rows of cell values.
//
// The associations send their member lists in this format — สสอค. ตุลาคม 69
// and พ.ย. 69 both — and ExcelJS only reads .xlsx. Staff were told to open
// each one in Excel and save it again, every month, for every list. Only
// values are needed here: no styles, no formulas re-run (a formula's cached
// result is what the file shows). Dates come back as Date, as ExcelJS gives
// them, so the parsers see the same thing whichever format arrived.
//
// The format is a stream of records, [type u16][length u16][data], in a
// compound (OLE) file whose container cfb reads. Reference: [MS-XLS].

export interface LegacySheet {
  name: string;
  rows: unknown[][];
  // [firstRow, lastRow, firstCol, lastCol], 0-based, inclusive.
  merges: [number, number, number, number][];
}

export class LegacyXlsError extends Error {}

const BOF = 0x0809;
const EOF = 0x000a;
const BOUNDSHEET = 0x0085;
const SST = 0x00fc;
const CONTINUE = 0x003c;
const LABELSST = 0x00fd;
const LABEL = 0x0204;
const RSTRING = 0x00d6;
const NUMBER = 0x0203;
const RK = 0x027e;
const MULRK = 0x00bd;
const FORMULA = 0x0006;
const STRING = 0x0207;
const BOOLERR = 0x0205;
const MERGEDCELLS = 0x00e5;
const CODEPAGE = 0x0042;
const DATEMODE = 0x0022;
const FORMAT = 0x041e;
const FORMAT_BIFF5 = 0x001e;
const XF = 0x00e0;

interface Rec {
  type: number;
  data: Buffer;
  offset: number;
}

function records(stream: Buffer): Rec[] {
  const out: Rec[] = [];
  let pos = 0;
  while (pos + 4 <= stream.length) {
    const type = stream.readUInt16LE(pos);
    const len = stream.readUInt16LE(pos + 2);
    if (pos + 4 + len > stream.length) break;
    out.push({ type, data: stream.subarray(pos + 4, pos + 4 + len), offset: pos });
    pos += 4 + len;
  }
  return out;
}

// Reads across a record and the CONTINUE records after it, where a long
// string table is split. A string's characters can break at a record
// boundary; the next record then starts with a fresh options byte saying
// whether the rest is one byte or two per character.
class Segments {
  private seg = 0;
  private off = 0;
  constructor(private readonly parts: Buffer[]) {}

  private ensure(): void {
    while (this.seg < this.parts.length && this.off >= this.parts[this.seg].length) {
      this.seg += 1;
      this.off = 0;
    }
    if (this.seg >= this.parts.length) throw new LegacyXlsError("string table ends early");
  }
  atBoundary(): boolean {
    return this.seg < this.parts.length && this.off >= this.parts[this.seg].length;
  }
  u8(): number {
    this.ensure();
    return this.parts[this.seg][this.off++];
  }
  u16(): number {
    return this.u8() | (this.u8() << 8);
  }
  u32(): number {
    return (this.u16() | (this.u16() << 16)) >>> 0;
  }
  skip(n: number): void {
    for (let i = 0; i < n; i++) this.u8();
  }
  // cch characters of an XLUnicodeRichExtendedString's body.
  chars(cch: number, wide: boolean): string {
    let out = "";
    let highByte = wide;
    for (let i = 0; i < cch; i++) {
      if (this.atBoundary()) {
        this.seg += 1;
        this.off = 0;
        highByte = (this.u8() & 0x01) === 1;
      }
      out += String.fromCharCode(highByte ? this.u16() : this.u8());
    }
    return out;
  }
}

function readSst(parts: Buffer[]): string[] {
  const r = new Segments(parts);
  r.u32(); // total references
  const unique = r.u32();
  const strings: string[] = [];
  for (let i = 0; i < unique; i++) {
    const cch = r.u16();
    const flags = r.u8();
    const runs = flags & 0x08 ? r.u16() : 0;
    const ext = flags & 0x04 ? r.u32() : 0;
    strings.push(r.chars(cch, (flags & 0x01) === 1));
    r.skip(runs * 4 + ext);
  }
  return strings;
}

// XLUnicodeString inside one record (cch u16 or u8, options, characters).
function unicodeString(data: Buffer, pos: number, cchBytes: 1 | 2): string {
  const cch = cchBytes === 2 ? data.readUInt16LE(pos) : data[pos];
  const flags = data[pos + cchBytes];
  const start = pos + cchBytes + 1 + (flags & 0x08 ? 2 : 0) + (flags & 0x04 ? 4 : 0);
  if (flags & 0x01) return data.subarray(start, start + cch * 2).toString("utf16le");
  return data.subarray(start, start + cch).toString("latin1");
}

// Excel 5/95 keeps text in the file's code page — 874 for Thai.
function codepageString(bytes: Buffer, codepage: number): string {
  const label = codepage === 874 ? "windows-874" : codepage === 1252 ? "windows-1252" : codepage === 65001 ? "utf-8" : null;
  if (label) {
    try {
      return new TextDecoder(label).decode(bytes);
    } catch {
      // fall through
    }
  }
  return bytes.toString("latin1");
}

function rkNumber(rk: number): number {
  let n: number;
  if (rk & 0x02) {
    n = rk >> 2;
  } else {
    const buf = Buffer.alloc(8);
    buf.writeUInt32LE(rk & 0xfffffffc, 4);
    n = buf.readDoubleLE(0);
  }
  return rk & 0x01 ? n / 100 : n;
}

// Built-in number formats that show a date or time.
const DATE_FORMAT_IDS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81]);

export function isDateFormat(code: string): boolean {
  const bare = code
    .replace(/"[^"]*"/g, "")
    .replace(/\[[^\]]*\]/g, "")
    .replace(/\\./g, "")
    .replace(/_.|\*./g, "");
  if (/^general$/i.test(bare.trim())) return false;
  return /[dmyhs]|ว|ด|ป/i.test(bare) && !/[0#?]/.test(bare.replace(/[dmyhs]+/gi, ""));
}

function excelDate(serial: number, date1904: boolean): Date {
  const days = serial + (date1904 ? 1462 : 0);
  return new Date(Math.round((days - 25569) * 86400000));
}

export function readLegacyXls(file: Buffer): LegacySheet[] {
  let container: CFB.CFB$Container;
  try {
    container = CFB.read(file, { type: "buffer" });
  } catch {
    throw new LegacyXlsError("not a compound file");
  }
  const entry = CFB.find(container, "Workbook") ?? CFB.find(container, "Book");
  if (!entry?.content) throw new LegacyXlsError("no workbook stream");
  const stream = Buffer.from(entry.content as Uint8Array);
  const recs = records(stream);

  // Workbook globals: the sheets, the string table, how numbers are shown.
  const sheets: { name: string; offset: number }[] = [];
  let sst: string[] = [];
  let biff8 = true;
  let codepage = 1252;
  let date1904 = false;
  const formats = new Map<number, string>();
  const xfFormat: number[] = [];

  let i = 0;
  if (recs[0]?.type === BOF) biff8 = recs[0].data.readUInt16LE(0) === 0x0600;
  else throw new LegacyXlsError("no BOF");
  for (i = 1; i < recs.length && recs[i].type !== EOF; i++) {
    const { type, data } = recs[i];
    if (type === BOUNDSHEET) {
      const offset = data.readUInt32LE(0);
      const kind = data[5];
      if (kind !== 0) continue; // charts, macros
      const name = biff8 ? unicodeString(data, 6, 1) : codepageString(data.subarray(7, 7 + data[6]), codepage);
      sheets.push({ name, offset });
    } else if (type === SST) {
      const parts = [data];
      for (let j = i + 1; j < recs.length && recs[j].type === CONTINUE; j++) parts.push(recs[j].data);
      sst = readSst(parts);
    } else if (type === CODEPAGE) {
      codepage = data.readUInt16LE(0);
    } else if (type === DATEMODE) {
      date1904 = data.readUInt16LE(0) === 1;
    } else if (type === FORMAT) {
      formats.set(data.readUInt16LE(0), biff8 ? unicodeString(data, 2, 2) : codepageString(data.subarray(3, 3 + data[2]), codepage));
    } else if (type === FORMAT_BIFF5) {
      formats.set(data.readUInt16LE(0), codepageString(data.subarray(3, 3 + data[2]), codepage));
    } else if (type === XF) {
      xfFormat.push(data.readUInt16LE(2));
    }
  }

  const isDateXf = (ixfe: number): boolean => {
    const fmt = xfFormat[ixfe];
    if (fmt === undefined) return false;
    if (DATE_FORMAT_IDS.has(fmt)) return true;
    const code = formats.get(fmt);
    return code !== undefined && isDateFormat(code);
  };
  const numberCell = (n: number, ixfe: number): unknown =>
    isDateXf(ixfe) && n > 0 && n < 2958466 ? excelDate(n, date1904) : n;

  const byOffset = new Map(recs.map((r, idx) => [r.offset, idx]));

  return sheets.map(({ name, offset }) => {
    const rows: unknown[][] = [];
    const merges: LegacySheet["merges"] = [];
    const set = (r: number, c: number, v: unknown) => {
      (rows[r] ??= [])[c] = v;
    };
    const start = byOffset.get(offset);
    if (start === undefined || recs[start].type !== BOF) return { name, rows: [], merges };
    let pendingString: [number, number] | null = null;
    for (let k = start + 1; k < recs.length && recs[k].type !== EOF; k++) {
      const { type, data } = recs[k];
      if (type === LABELSST) {
        set(data.readUInt16LE(0), data.readUInt16LE(2), sst[data.readUInt32LE(6)] ?? "");
      } else if (type === LABEL || type === RSTRING) {
        const text = biff8 ? unicodeString(data, 6, 2) : codepageString(data.subarray(8, 8 + data.readUInt16LE(6)), codepage);
        set(data.readUInt16LE(0), data.readUInt16LE(2), text);
      } else if (type === NUMBER) {
        set(data.readUInt16LE(0), data.readUInt16LE(2), numberCell(data.readDoubleLE(6), data.readUInt16LE(4)));
      } else if (type === RK) {
        set(data.readUInt16LE(0), data.readUInt16LE(2), numberCell(rkNumber(data.readUInt32LE(6)), data.readUInt16LE(4)));
      } else if (type === MULRK) {
        const row = data.readUInt16LE(0);
        const first = data.readUInt16LE(2);
        const count = (data.length - 6) / 6;
        for (let n = 0; n < count; n++) {
          const at = 4 + n * 6;
          set(row, first + n, numberCell(rkNumber(data.readUInt32LE(at + 2)), data.readUInt16LE(at)));
        }
      } else if (type === FORMULA) {
        const row = data.readUInt16LE(0);
        const col = data.readUInt16LE(2);
        const ixfe = data.readUInt16LE(4);
        if (data.readUInt16LE(12) === 0xffff) {
          const kind = data[6];
          if (kind === 0) pendingString = [row, col];
          else if (kind === 1) set(row, col, data[8] !== 0);
          else if (kind === 3) set(row, col, "");
        } else {
          set(row, col, numberCell(data.readDoubleLE(6), ixfe));
        }
      } else if (type === STRING && pendingString) {
        const text = biff8 ? unicodeString(data, 0, 2) : codepageString(data.subarray(2, 2 + data.readUInt16LE(0)), codepage);
        set(pendingString[0], pendingString[1], text);
        pendingString = null;
      } else if (type === BOOLERR) {
        if (data[7] === 0) set(data.readUInt16LE(0), data.readUInt16LE(2), data[6] !== 0);
      } else if (type === MERGEDCELLS) {
        const count = data.readUInt16LE(0);
        for (let n = 0; n < count; n++) {
          const at = 2 + n * 8;
          if (at + 8 > data.length) break;
          merges.push([data.readUInt16LE(at), data.readUInt16LE(at + 2), data.readUInt16LE(at + 4), data.readUInt16LE(at + 6)]);
        }
      }
    }
    return { name, rows: Array.from(rows, (r) => (r ? Array.from(r, (v) => v ?? null) : [])), merges };
  });
}
