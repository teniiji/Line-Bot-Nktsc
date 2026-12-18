// What each member of staff may use: per dashboard tab, ไม่เห็น (none), ดู
// อย่างเดียว (view) or แก้ไขได้ (edit). Set by an admin on the staff page
// (StaffUser.permissions). Admins and the shared account may do everything;
// a member of staff with no permissions set may too, as before this existed.
//
// The rules are checked twice: the dashboard hides the tabs a person may not
// see, and the middleware refuses their API calls — any call to a tab's
// APIs they may not see, and any write to a tab they may only view. The
// middleware reads them from the session (lib/staffSession.ts), so a change
// reaches the API at the member's next sign-in, like a change of role; the
// tabs shown follow the change at once.
//
// No database or Next.js here: the Edge middleware imports this.

export type AccessLevel = "none" | "view" | "edit";
export const ACCESS_LEVELS: AccessLevel[] = ["none", "view", "edit"];
export const ACCESS_LABEL: Record<AccessLevel, string> = { none: "ไม่เห็น", view: "ดูอย่างเดียว", edit: "แก้ไขได้" };

// The dashboard's tabs, in its order (components/Dashboard.tsx).
export const PERMISSION_TABS: { id: string; label: string; group: string }[] = [
  { id: "daily", label: "เงินเข้าประจำวัน", group: "การเงิน" },
  { id: "transactions", label: "ธุรกรรม", group: "การเงิน" },
  { id: "statement", label: "เทียบ Statement", group: "การเงิน" },
  { id: "carried-debts", label: "ชำระข้ามเดือน", group: "การเงิน" },
  { id: "deductions", label: "รายการหัก", group: "รายการหักและผ่อนชำระ" },
  { id: "loan-schedule", label: "ตารางผ่อนชำระ", group: "รายการหักและผ่อนชำระ" },
  { id: "coverage", label: "ประกันและหลักประกัน", group: "ประกัน" },
  { id: "enrollment", label: "สมัครประกัน/ฌาปนกิจ", group: "ประกัน" },
  { id: "service-requests", label: "คำขอบริการ", group: "บอทและตั้งค่า" },
  { id: "settings", label: "ตั้งค่าระบบ", group: "บอทและตั้งค่า" },
  { id: "bot-conversations", label: "บทสนทนาบอท", group: "บอทและตั้งค่า" },
  { id: "pinora", label: "Pinora", group: "สารสนเทศ" },
];
const TAB_IDS = new Set(PERMISSION_TABS.map((t) => t.id));

// A tab id → level. A tab left out is "none"; null (nothing set) is
// everything editable.
export type Permissions = Record<string, AccessLevel>;

// Which tabs' APIs each path serves: reading needs view on one of `read`,
// writing needs edit on one of `write` (default: the same tabs). The longest
// matching prefix wins. A path listed nowhere is open to anyone signed in.
interface ApiRule {
  prefix: string;
  read: string[];
  write?: string[];
}
export const API_RULES: ApiRule[] = [
  { prefix: "/api/daily-reconcile", read: ["daily"] },
  { prefix: "/api/expenses", read: ["daily", "transactions"] },
  { prefix: "/api/member-deposits", read: ["transactions"] },
  { prefix: "/api/pending-transactions", read: ["transactions"] },
  { prefix: "/api/statement-lines", read: ["daily", "transactions", "statement"] },
  { prefix: "/api/statement-rounds", read: ["statement", "carried-debts"] },
  { prefix: "/api/carried-debts", read: ["carried-debts", "statement"] },
  { prefix: "/api/default-notice", read: ["carried-debts"] },
  { prefix: "/api/loan-contracts", read: ["carried-debts"] },
  { prefix: "/api/loan-guarantors", read: ["carried-debts"] },
  { prefix: "/api/unit-payers", read: ["daily", "statement", "settings"] },
  { prefix: "/api/member-bank-accounts", read: ["daily", "statement", "settings"] },
  { prefix: "/api/member-roster", read: ["daily", "carried-debts", "settings"], write: ["settings"] },
  { prefix: "/api/control-units", read: ["statement", "settings"], write: ["settings"] },
  { prefix: "/api/deduction-rounds", read: ["deductions"] },
  { prefix: "/api/deduction-letters", read: ["deductions"] },
  { prefix: "/api/organization-units", read: ["deductions", "settings"] },
  { prefix: "/api/coverage", read: ["coverage", "enrollment"], write: ["coverage"] },
  { prefix: "/api/enrollments", read: ["enrollment", "coverage", "daily", "carried-debts"], write: ["enrollment"] },
  { prefix: "/api/service-requests", read: ["service-requests"] },
  { prefix: "/api/bot-conversations", read: ["bot-conversations"] },
  { prefix: "/api/staff-handoffs", read: ["bot-conversations"] },
  { prefix: "/api/pinora", read: ["pinora"] },
  { prefix: "/api/feature-flags", read: ["settings"] },
  { prefix: "/api/line-users", read: ["settings"] },
  { prefix: "/api/test-data", read: ["settings"] },
  { prefix: "/api/line-groups", read: ["settings", "deductions"], write: ["settings"] },
  { prefix: "/api/responsible-contacts", read: ["settings"] },
  { prefix: "/api/department-contacts", read: ["settings"] },
  { prefix: "/api/knowledge", read: ["settings"] },
  { prefix: "/api/form-links", read: ["settings"] },
  { prefix: "/api/out-of-province-members", read: ["settings"] },
  { prefix: "/api/audit-log", read: ["settings"] },
];

// POSTs that write nothing — they make a document or read a file — and so
// need only view: the default-notice letter, the column guess before a sheet
// is uploaded, and the month's deduction letters.
const READ_ONLY_POSTS: RegExp[] = [
  /^\/api\/default-notice$/,
  /^\/api\/statement-rounds\/[^/]+\/sheet-preview$/,
  // The month's หนังสือขอความอนุเคราะห์หักเงิน as a Word file.
  /^\/api\/deduction-rounds\/[^/]+\/letters$/,
];

const levelOf = (p: Permissions, tab: string): AccessLevel => p[tab] ?? "none";
const rank: Record<AccessLevel, number> = { none: 0, view: 1, edit: 2 };

export function ruleFor(path: string): ApiRule | null {
  let best: ApiRule | null = null;
  for (const r of API_RULES) {
    if ((path === r.prefix || path.startsWith(`${r.prefix}/`)) && (!best || r.prefix.length > best.prefix.length)) best = r;
  }
  return best;
}

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

// Whether an API call is allowed, and if not a reason in Thai. Permissions
// null means no limits.
export function apiAccess(perms: Permissions | null, method: string, path: string): { ok: true } | { ok: false; error: string } {
  if (!perms) return { ok: true };
  const rule = ruleFor(path);
  if (!rule) return { ok: true };
  const m = method.toUpperCase();
  const write = !READ_METHODS.has(m) && !(m === "POST" && READ_ONLY_POSTS.some((r) => r.test(path)));
  const tabs = write ? rule.write ?? rule.read : rule.read;
  const need = write ? "edit" : "view";
  if (tabs.some((t) => rank[levelOf(perms, t)] >= rank[need])) return { ok: true };
  const names = tabs.map((t) => PERMISSION_TABS.find((x) => x.id === t)?.label ?? t).join(" / ");
  return {
    ok: false,
    error: write ? `ไม่มีสิทธิ์บันทึกหรือแก้ไขในหน้า ${names} — ขอสิทธิ์จากผู้ดูแลระบบ` : `ไม่มีสิทธิ์ดูหน้า ${names} — ขอสิทธิ์จากผู้ดูแลระบบ`,
  };
}

// Permissions as sent by the staff page, checked: only known tabs and
// levels; null clears them (everything editable).
export function parsePermissions(input: unknown): Permissions | null | undefined {
  if (input === null) return null;
  if (!input || typeof input !== "object" || Array.isArray(input)) return undefined;
  const out: Permissions = {};
  for (const [tab, level] of Object.entries(input as Record<string, unknown>)) {
    if (!TAB_IDS.has(tab) || !ACCESS_LEVELS.includes(level as AccessLevel)) return undefined;
    if (level !== "none") out[tab] = level as AccessLevel;
  }
  return out;
}

// Compact form for the session cookie: "daily:e,coverage:v".
export function encodePermissions(p: Permissions | null): string | null {
  if (!p) return null;
  return Object.entries(p)
    .filter(([, l]) => l !== "none")
    .map(([t, l]) => `${t}:${l === "edit" ? "e" : "v"}`)
    .join(",");
}

export function decodePermissions(s: string | null | undefined): Permissions | null {
  if (s === null || s === undefined) return null;
  const out: Permissions = {};
  for (const part of s.split(",").filter(Boolean)) {
    const [t, l] = part.split(":");
    if (TAB_IDS.has(t) && (l === "e" || l === "v")) out[t] = l === "e" ? "edit" : "view";
  }
  return out;
}

// What a person may do on one tab. Admins (and null permissions) edit all.
export function tabLevel(perms: Permissions | null, tab: string): AccessLevel {
  return perms ? levelOf(perms, tab) : "edit";
}
