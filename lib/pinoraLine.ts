// Pinora from LINE: in the one group chosen for it (LineGroup.pinora), a
// message starting "pin" is saved to Pinora and the bot answers with a link
// to it. In every other group, and for anything else said in this one, the
// bot stays silent as it always has.
//
// A file or picture is pinned by answering it (LINE's ตอบกลับ) with "pin",
// or by sending "pin" within ten minutes of posting it — with a title and
// #words or without. Spreadsheets are refused (lib/pinoraFiles.ts).
//
//   pin https://led.example.com ระบบตรวจสอบล้มละลาย #ระบบงาน #ตรวจสอบ
//
// A #word that names one board puts the item on that board (#รายการหัก →
// รายการหักประจำเดือน); the other #words are tags.

import { parseCapture, splitTags, KIND_LABEL, type Capture } from "./pinora";
import { humanSize } from "./pinoraFiles";

// "pin …" or "ปักหมุด …", any case, at the very start of the message.
const COMMAND_RE = /^\s*(?:pin|ปักหมุด)(?=\s|$)/i;

// What follows the command, or null when the message is not one.
export function parsePinCommand(text: string): string | null {
  const m = text.match(COMMAND_RE);
  return m ? text.slice(m[0].length).trim() : null;
}

const norm = (s: string) => s.toLowerCase().replace(/[\s/._\-()]+/g, "");

export interface BoardRef {
  id: string;
  name: string;
}

// The board the first #word that names exactly one board points at, and the
// tags left once that word is taken out. A word names a board when the
// board's name (spaces and punctuation aside) starts with it or holds it;
// a word of one letter names nothing.
export function pickBoard(tags: string[], boards: BoardRef[]): { board: BoardRef | null; tags: string[] } {
  for (const t of tags) {
    const w = norm(t);
    if ([...w].length < 2) continue;
    const exact = boards.filter((b) => norm(b.name) === w);
    const hits = exact.length ? exact : boards.filter((b) => norm(b.name).includes(w));
    if (hits.length === 1) return { board: hits[0], tags: tags.filter((x) => x !== t) };
  }
  return { board: null, tags };
}

export interface PinFromLine extends Capture {
  boardId: string | null;
  boardName: string | null;
}

// The item a pin command makes, or null when it holds nothing to keep.
export function pinFromLine(rest: string, boards: BoardRef[]): PinFromLine | null {
  const c = parseCapture(rest);
  if (!c) return null;
  const { board, tags } = pickBoard(c.tags, boards);
  return { ...c, tags, boardId: board?.id ?? null, boardName: board?.name ?? null };
}

export const FILE_WINDOW_MS = 10 * 60 * 1000;

// For a file: the title (the words after "pin", if any), board and tags.
export function fileMeta(rest: string, boards: BoardRef[]): { title: string | null; tags: string[]; boardId: string | null; boardName: string | null } {
  const { text, tags } = splitTags(rest);
  const { board, tags: left } = pickBoard(tags, boards);
  const title = text.split(/\r?\n/).map((l) => l.trim()).find((l) => l) ?? null;
  return { title: title ? title.slice(0, 200) : null, tags: left, boardId: board?.id ?? null, boardName: board?.name ?? null };
}

// Whether "pin …" said after a file is about that file: not when it carries
// a link of its own.
export const pinIsForFile = (rest: string) => !/https?:\/\//i.test(rest);

export function fileSavedReply(m: { title: string; size: number | null; boardName: string | null; tags: string[] }, link: string): string {
  return [
    "เก็บไฟล์เข้า Pinora แล้ว",
    `ไฟล์: ${m.title}${m.size ? ` (${humanSize(m.size)})` : ""}`,
    `บอร์ด: ${m.boardName ?? "ไม่ได้ใส่บอร์ด"}`,
    ...(m.tags.length ? [`แท็ก: ${m.tags.map((t) => `#${t}`).join(" ")}`] : []),
    `เปิดดู/แก้ไข: ${link}`,
  ].join("\n");
}

export const PIN_USAGE =
  "พิมพ์ pin ตามด้วยลิงก์หรือข้อความ เช่น\n" +
  "pin https://example.com ชื่อระบบ #ระบบงาน\n" +
  "pin โน้ตสั้นๆ #ไอเดีย\n\n" +
  "#คำที่ตรงกับชื่อบอร์ด = เลือกบอร์ด · #คำอื่น = แท็ก\n\n" +
  "ไฟล์/รูป: ส่งไฟล์ แล้วกดตอบกลับไฟล์นั้นด้วย pin (หรือพิมพ์ pin ภายใน 10 นาที)\n" +
  "ไม่รับไฟล์ตาราง xls/xlsx/csv — เก็บเป็นลิงก์ไดรฟ์ภายในแทน";

export function pinSavedReply(p: PinFromLine, link: string): string {
  return [
    "เก็บเข้า Pinora แล้ว",
    `${KIND_LABEL[p.kind]}: ${p.title}`,
    `บอร์ด: ${p.boardName ?? "ไม่ได้ใส่บอร์ด"}`,
    ...(p.tags.length ? [`แท็ก: ${p.tags.map((t) => `#${t}`).join(" ")}`] : []),
    `เปิดดู/แก้ไข: ${link}`,
  ].join("\n");
}
