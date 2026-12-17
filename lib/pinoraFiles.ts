// Which files Pinora keeps, and who may open what is marked มีข้อมูลสมาชิก.
//
// Pinora keeps manuals, letters, slides and pictures — never the deduction
// files or anything else laid out as a member list. Those stay on the
// internal drive and go on a card as a link (marked มีข้อมูลสมาชิก), so no
// copy of a member list ends up in cloud storage. A spreadsheet is refused
// by its name and, renamed, by what is inside it.

export const MAX_WEB_FILE = 4 * 1024 * 1024; // a request to Vercel carries 4.5 MB at most
export const MAX_LINE_FILE = 20 * 1024 * 1024;

// The member-list formats: spreadsheets, comma-separated files, databases.
const MEMBER_LIST_EXT = new Set(["xls", "xlsx", "xlsm", "xlsb", "xltx", "csv", "tsv", "ods", "dbf", "mdb", "accdb", "numbers"]);

export const FILE_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain; charset=utf-8",
  md: "text/markdown; charset=utf-8",
};

export const MEMBER_LIST_REFUSAL =
  "ไฟล์ตาราง (xls/xlsx/csv) อาจมีข้อมูลสมาชิก Pinora ไม่เก็บตัวไฟล์ — เก็บเป็นลิงก์ไปยังไดรฟ์ภายในแทน แล้วติ๊ก \"มีข้อมูลสมาชิก\"";

export const extOf = (name: string) => (name.match(/\.([A-Za-z0-9]+)$/)?.[1] ?? "").toLowerCase();

// The bytes say what the file is; the name only claims it.
function looksLike(ext: string, b: Uint8Array): boolean {
  const starts = (...sig: number[]) => sig.every((v, i) => b[i] === v);
  const ascii = (s: string, at = 0) => [...s].every((c, i) => b[at + i] === c.charCodeAt(0));
  switch (ext) {
    case "pdf":
      return ascii("%PDF");
    case "png":
      return starts(0x89, 0x50, 0x4e, 0x47);
    case "jpg":
    case "jpeg":
      return starts(0xff, 0xd8, 0xff);
    case "gif":
      return ascii("GIF8");
    case "webp":
      return ascii("RIFF") && ascii("WEBP", 8);
    case "docx":
    case "pptx":
      return starts(0x50, 0x4b, 0x03, 0x04);
    case "txt":
    case "md":
      return !b.slice(0, 4096).includes(0);
    default:
      return false;
  }
}

// An Office file is a zip; a workbook's has its sheets under xl/. Finding
// that name inside catches a spreadsheet renamed .docx.
function holdsWorkbook(b: Uint8Array): boolean {
  const needle = [..."xl/workbook"].map((c) => c.charCodeAt(0));
  outer: for (let i = 0; i <= b.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) if (b[i + j] !== needle[j]) continue outer;
    return true;
  }
  return false;
}

export type FileCheck = { ok: true; ext: string; contentType: string } | { ok: false; error: string };

// Whether a file may be kept: by its name first (a member list is refused
// before its bytes are even read), then by its size and its bytes.
export function checkFileName(name: string): FileCheck {
  const ext = extOf(name);
  if (MEMBER_LIST_EXT.has(ext)) return { ok: false, error: MEMBER_LIST_REFUSAL };
  if (!FILE_TYPES[ext]) return { ok: false, error: "รับเฉพาะ PDF, รูป (png/jpg/gif/webp), Word (.docx), PowerPoint (.pptx) และไฟล์ข้อความ" };
  return { ok: true, ext, contentType: FILE_TYPES[ext] };
}

export function checkFile(name: string, bytes: Uint8Array, max: number): FileCheck {
  const byName = checkFileName(name);
  if (!byName.ok) return byName;
  if (bytes.length === 0) return { ok: false, error: "ไฟล์ว่าง" };
  if (bytes.length > max) return { ok: false, error: `ไฟล์ใหญ่เกิน ${Math.round(max / 1024 / 1024)} MB` };
  if (!looksLike(byName.ext, bytes)) return { ok: false, error: `เนื้อไฟล์ไม่ใช่ .${byName.ext} ตามชื่อ` };
  if ((byName.ext === "docx" || byName.ext === "pptx") && holdsWorkbook(bytes)) return { ok: false, error: MEMBER_LIST_REFUSAL };
  return byName;
}

// A name safe in a storage path: letters (Thai too), digits, - _ . only.
export function storageName(name: string): string {
  const ext = extOf(name);
  const stem = name.replace(/\.[^.]*$/, "").normalize("NFC").replace(/[^\p{L}\p{M}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 80);
  return `${stem || "file"}${ext ? `.${ext}` : ""}`;
}

export const humanSize = (n: number | null | undefined) =>
  n == null ? "" : n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;

// ---- Who may open what -----------------------------------------------------------

export interface PinViewer {
  kind: "staff" | "shared";
  role: "staff" | "admin";
  // StaffUser.pinoraMemberData of the signed-in member of staff.
  memberData: boolean;
}

// The shared account names nobody, so an opening could not be put to anyone:
// it sees that such items exist, never what is in them.
export const canOpenMemberData = (v: PinViewer | null) => !!v && v.kind === "staff" && (v.role === "admin" || v.memberData);
