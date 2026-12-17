// Pinora from LINE: in the one group chosen for it (LineGroup.pinora), a
// message starting "pin" is saved to Pinora and the bot answers with a link
// to it. In every other group, and for anything else said in this one, the
// bot stays silent as it always has.
//
//   pin https://led.example.com ระบบตรวจสอบล้มละลาย #ระบบงาน #ตรวจสอบ
//
// A #word that names one board puts the item on that board (#รายการหัก →
// รายการหักประจำเดือน); the other #words are tags. Files and pictures are not
// taken yet: Pinora's attachments, and the rule that keeps member data out of
// them, are the next phase.

import { parseCapture, KIND_LABEL, type Capture } from "./pinora";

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

export const PIN_USAGE =
  "พิมพ์ pin ตามด้วยลิงก์หรือข้อความ เช่น\n" +
  "pin https://example.com ชื่อระบบ #ระบบงาน\n" +
  "pin โน้ตสั้นๆ #ไอเดีย\n\n" +
  "#คำที่ตรงกับชื่อบอร์ด = เลือกบอร์ด · #คำอื่น = แท็ก\n" +
  "ยังรับไฟล์และรูปไม่ได้";

export function pinSavedReply(p: PinFromLine, link: string): string {
  return [
    "เก็บเข้า Pinora แล้ว",
    `${KIND_LABEL[p.kind]}: ${p.title}`,
    `บอร์ด: ${p.boardName ?? "ไม่ได้ใส่บอร์ด"}`,
    ...(p.tags.length ? [`แท็ก: ${p.tags.map((t) => `#${t}`).join(" ")}`] : []),
    `เปิดดู/แก้ไข: ${link}`,
  ].join("\n");
}
