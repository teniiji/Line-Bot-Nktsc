// Pinora — the information department's shelf of links, notes and
// checklists. What used to be sent to a LINE chat with oneself so it could be
// found again goes on a board here instead, and can be searched.
//
// This file holds the parts with no database or browser in them: the board
// colours, the boards a new shelf starts with, the built-in checklist
// templates, reading what is typed into เก็บด่วน, and naming the next round
// of a monthly checklist.

import type { Prisma } from "@prisma/client";

export type PinKind = "link" | "note" | "checklist" | "file";
export const PIN_KINDS: PinKind[] = ["link", "note", "checklist", "file"];
export const KIND_LABEL: Record<PinKind, string> = { link: "ลิงก์", note: "โน้ต", checklist: "Checklist", file: "ไฟล์" };

// Each board's colour: a dot in the list and a line along the top of a
// pinned card. Distinct in lightness as well as hue, on the dark sidebar.
export const BOARD_COLORS: Record<string, string> = {
  teal: "#2BB3A3",
  amber: "#F2A541",
  sky: "#6BB4F0",
  violet: "#B79CF2",
  green: "#9AD27A",
  pink: "#E98BB0",
  gray: "#C9D2DC",
};
export const colorOf = (key: string | null | undefined) => BOARD_COLORS[key ?? ""] ?? BOARD_COLORS.gray;

// The boards an empty shelf is offered, as the design drew them.
export const DEFAULT_BOARDS: { name: string; color: string }[] = [
  { name: "ระบบงานและลิงก์", color: "teal" },
  { name: "รายการหักประจำเดือน", color: "amber" },
  { name: "LINE OA และบอต", color: "sky" },
  { name: "คู่มือ / SOP", color: "violet" },
  { name: "หน่วยงานและผู้ติดต่อ", color: "green" },
  { name: "สคริปต์และ Prompt", color: "pink" },
  { name: "ไอเดีย / ของที่อยากลอง", color: "gray" },
];

export interface StepDraft {
  title: string;
  hint: string | null;
}

// Checklists a new one can start from. The monthly deduction round follows
// the department's own order of work, each step naming the skill that does it.
export const CHECKLIST_TEMPLATES: { id: string; name: string; steps: StepDraft[] }[] = [
  {
    id: "deductions",
    name: "งานรายการหักประจำเดือน",
    steps: [
      { title: "ถามยอด สสค. ก่อนเริ่ม", hint: "ยอดที่ต้องใส่ในชีทสรุปของทุกไฟล์ · สกิล raikar-hak" },
      { title: "สร้างไฟล์รายการหักเดือนใหม่", hint: "ลบชีทไม่ได้/ผลหัก อัปเดตชีทสรุปและแบบฟอร์มส่งหน่วยงาน · สกิล raikar-hak" },
      { title: "ตรวจยอดกับ master", hint: "หาคนย้าย คนเข้าใหม่ที่ตกหล่น · สกิล raikar-hak-verify" },
      { title: "ส่งไฟล์ให้หน่วยงาน", hint: "Email และ LINE OA ตามฐานข้อมูลติดต่อ — ยืนยันยอดก่อนส่ง · สกิล send-raikar" },
      { title: "อัปเดตสถานะส่ง", hint: "เช็กหน่วยที่ยังไม่ได้ส่ง · ฐานข้อมูลติดต่อ" },
      { title: "รับผลหักไม่ได้จากหน่วยงาน", hint: "จัดรูปแบบไฟล์แต่ละหน่วยแล้วรวมเข้าไฟล์หลัก · สกิล mai-dai-unit-report" },
      { title: "เทียบ Statement 413 / 447", hint: "อัปเดตสถานะชำระ · สกิล statement-reconcile" },
      { title: "แจ้งสมาชิกที่หักไม่ได้ผ่าน LINE OA", hint: "เฉพาะรายที่ยืนยันแล้วว่าหักไม่ได้จริง · สกิล line-notify" },
    ],
  },
];

// ---- เก็บด่วน -----------------------------------------------------------------

export interface Capture {
  kind: "link" | "note";
  title: string;
  url: string | null;
  body: string | null;
  tags: string[];
}

const URL_RE = /https?:\/\/[^\s<>"']+/i;
// A tag is # and a word: Thai, Latin, digits, _ - / . (so #รายการหัก, #sop-2570).
const TAG_RE = /(^|\s)#([\p{L}\p{M}\p{N}_\-/.]+)/gu;
export const MAX_TITLE = 200;
export const MAX_BODY = 20000;
export const MAX_TAGS = 10;

// A link may only be http or https: a javascript: or data: link on a card
// would run in the dashboard when clicked.
export function cleanUrl(raw: string | null | undefined): string | null {
  const s = (raw ?? "").trim();
  if (!s) return null;
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

export function cleanTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  const out: string[] = [];
  for (const t of tags) {
    const s = String(t ?? "").trim().replace(/^#+/, "").slice(0, 40);
    if (s && !out.includes(s)) out.push(s);
    if (out.length === MAX_TAGS) break;
  }
  return out;
}

// The #words taken out of a text, and the text without them.
export function splitTags(text: string): { text: string; tags: string[] } {
  const tags: string[] = [];
  const rest = text.replace(TAG_RE, (_m, lead: string, tag: string) => {
    tags.push(tag);
    return lead;
  });
  return { text: rest, tags: cleanTags(tags) };
}

// What was typed or pasted into เก็บด่วน: a link (with words around it as its
// title) or a note (its first line the title, the rest the body). #words
// anywhere become tags — the same syntax the LINE pin command will take.
export function parseCapture(text: string): Capture | null {
  const tags: string[] = [];
  const withoutTags = text.replace(TAG_RE, (_m, lead: string, tag: string) => {
    tags.push(tag);
    return lead;
  });
  const urlMatch = withoutTags.match(URL_RE);
  const url = urlMatch ? cleanUrl(urlMatch[0].replace(/[),.]+$/, "")) : null;
  if (url) {
    const rest = withoutTags.replace(urlMatch![0], " ").replace(/\s+/g, " ").trim();
    const host = new URL(url).host.replace(/^www\./, "");
    return { kind: "link", title: (rest || host).slice(0, MAX_TITLE), url, body: null, tags: cleanTags(tags) };
  }
  const lines = withoutTags.split(/\r?\n/).map((l) => l.trim());
  const first = lines.findIndex((l) => l);
  if (first < 0) return null;
  const body = lines.slice(first + 1).join("\n").trim();
  return { kind: "note", title: lines[first].slice(0, MAX_TITLE), url: null, body: body ? body.slice(0, MAX_BODY) : null, tags: cleanTags(tags) };
}

// ---- The next round of a checklist -------------------------------------------

export const THAI_MONTHS = [
  "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
  "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม",
];

// "ส่งรายการหัก เดือนมกราคม 2570" → "ส่งรายการหัก เดือนกุมภาพันธ์ 2570";
// ธันวาคม 2570 → มกราคม 2571. A title naming no month gets " (รอบใหม่)".
export function nextRoundTitle(title: string): string {
  const re = new RegExp(`(${THAI_MONTHS.join("|")})(\\s*)(\\d{4})?`);
  const m = title.match(re);
  if (!m) return `${title} (รอบใหม่)`.slice(0, MAX_TITLE);
  const i = THAI_MONTHS.indexOf(m[1]);
  const wraps = i === 11;
  const month = THAI_MONTHS[(i + 1) % 12];
  const year = m[3] ? String(Number(m[3]) + (wraps ? 1 : 0)) : "";
  return title.replace(re, `${month}${year ? (m[2] || " ") + year : ""}`);
}

// A monthly checklist titled for the month it is opened in.
export function titleForMonth(name: string, date: Date): string {
  return `${name} เดือน${THAI_MONTHS[date.getMonth()]} ${date.getFullYear() + 543}`;
}

// ---- Search ---------------------------------------------------------------------

// Every item whose title, link, note, tags or checklist steps hold the words
// (each word somewhere, any order). The shelf is hundreds of rows, not
// millions: ILIKE over them is instant and needs no extension.
// Someone who may not open items marked มีข้อมูลสมาชิก finds those by their
// title alone: what is inside them must not show through a search.
export function searchWhere(q: string, canOpenMemberData = true): Prisma.PinItemWhereInput {
  const words = q.trim().split(/\s+/).filter(Boolean).slice(0, 6);
  if (!canOpenMemberData) {
    return {
      OR: [
        { AND: [{ memberData: false }, searchWhere(q)] },
        { AND: [{ memberData: true }, ...words.map((w) => ({ title: { contains: w, mode: "insensitive" as const } }))] },
      ],
    };
  }
  return {
    AND: words.map((w) => {
      const tag = w.replace(/^#/, "");
      return {
        OR: [
          { title: { contains: w, mode: "insensitive" as const } },
          { url: { contains: w, mode: "insensitive" as const } },
          { body: { contains: w, mode: "insensitive" as const } },
          { tags: { has: tag } },
          { steps: { some: { OR: [{ title: { contains: w, mode: "insensitive" as const } }, { hint: { contains: w, mode: "insensitive" as const } }] } } },
        ],
      };
    }),
  };
}

// Where a search word was found, for the line under a result: the step that
// matched, else the start of the note around the word.
export function matchContext(
  item: { body: string | null; url: string | null; steps?: { position: number; title: string; hint: string | null }[] },
  q: string
): string | null {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  const hit = (s: string | null | undefined) => !!s && words.some((w) => s.toLowerCase().includes(w));
  const step = item.steps?.find((s) => hit(s.title) || hit(s.hint));
  if (step) return `ขั้นที่ ${step.position + 1}: ${step.title}`;
  if (item.body && hit(item.body)) {
    const lower = item.body.toLowerCase();
    const at = Math.min(...words.map((w) => lower.indexOf(w)).filter((i) => i >= 0));
    const start = Math.max(0, at - 30);
    return (start > 0 ? "…" : "") + item.body.slice(start, start + 90).replace(/\s+/g, " ");
  }
  return null;
}

// ---- Input from the dashboard -----------------------------------------------------

export interface ItemFields {
  title?: string;
  url?: string | null;
  body?: string | null;
  tags?: string[];
  pinned?: boolean;
  memberData?: boolean;
  boardId?: string | null;
}

// The fields of a create or an edit, checked. A field left out stays as it
// is; an error (in Thai) when one is given but unusable.
export function itemFields(input: unknown, kind: PinKind | null): { fields: ItemFields } | { error: string } {
  const b = (input ?? {}) as Record<string, unknown>;
  const fields: ItemFields = {};
  if (b.title !== undefined) {
    const t = String(b.title ?? "").replace(/\s+/g, " ").trim();
    if (!t) return { error: "ต้องมีชื่อรายการ" };
    fields.title = t.slice(0, MAX_TITLE);
  }
  if (b.url !== undefined) {
    if (b.url === null || String(b.url).trim() === "") {
      if (kind === "link") return { error: "ลิงก์ต้องมี URL" };
      fields.url = null;
    } else {
      const u = cleanUrl(String(b.url));
      if (!u) return { error: "ลิงก์ต้องขึ้นต้นด้วย http:// หรือ https://" };
      fields.url = u;
    }
  }
  if (b.body !== undefined) {
    const s = b.body == null ? "" : String(b.body).trim();
    fields.body = s ? s.slice(0, MAX_BODY) : null;
  }
  if (b.tags !== undefined) fields.tags = cleanTags(b.tags);
  if (b.pinned !== undefined) fields.pinned = b.pinned === true;
  if (b.memberData !== undefined) fields.memberData = b.memberData === true;
  if (b.boardId !== undefined) fields.boardId = typeof b.boardId === "string" && b.boardId ? b.boardId : null;
  return { fields };
}

export function boardFields(input: unknown): { name?: string; color?: string; position?: number } | { error: string } {
  const b = (input ?? {}) as Record<string, unknown>;
  const out: { name?: string; color?: string; position?: number } = {};
  if (b.name !== undefined) {
    const n = String(b.name ?? "").replace(/\s+/g, " ").trim();
    if (!n) return { error: "ต้องมีชื่อบอร์ด" };
    out.name = n.slice(0, 60);
  }
  if (b.color !== undefined) {
    if (typeof b.color !== "string" || !(b.color in BOARD_COLORS)) return { error: "ไม่รู้จักสีนี้" };
    out.color = b.color;
  }
  if (b.position !== undefined) {
    const p = Number(b.position);
    if (!Number.isInteger(p) || p < 0) return { error: "ลำดับไม่ถูกต้อง" };
    out.position = p;
  }
  return out;
}
