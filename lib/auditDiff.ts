// Reading the audit log: which fields a change touched, and the Thai names
// staff know the tables and operations by.

export const AUDIT_MODEL_LABELS: Record<string, string> = {
  MemberBankAccount: "ทะเบียนเลขบัญชี",
  DeductionRound: "รอบรายการหัก",
  DeductionUnitFile: "ไฟล์รายการหักรายหน่วย",
  DeductionFileAlias: "ชื่อไฟล์ ↔ หน่วยงาน",
  DeductionLetter: "หนังสือแจ้งรายการหัก",
  CarriedDebt: "หนี้ยกมา",
  CarriedDebtPayment: "การชำระหนี้ยกมา",
  CarriedDebtDismissal: "ตัดรายการที่ไม่ใช่ของหนี้ยกมา",
  StaffUser: "เจ้าหน้าที่",
  PinBoard: "Pinora: บอร์ด",
  PinItem: "Pinora: ลิงก์/โน้ต/Checklist",
};

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  create: "เพิ่ม",
  createMany: "เพิ่มหลายรายการ",
  createManyAndReturn: "เพิ่มหลายรายการ",
  update: "แก้ไข",
  updateMany: "แก้หลายรายการ",
  upsert: "บันทึก",
  delete: "ลบ",
  deleteMany: "ลบหลายรายการ",
  openLink: "เปิดลิงก์",
  openFile: "เปิดไฟล์",
};

// Bookkeeping columns that change on every write and say nothing.
const IGNORED = new Set(["updatedAt"]);

export interface FieldChange {
  field: string;
  before: unknown;
  after: unknown;
}

// The fields that differ between the row before and after. A row created
// lists everything it was created with; a row deleted, everything it had.
export function changedFields(before: unknown, after: unknown): FieldChange[] {
  const b = before && typeof before === "object" ? (before as Record<string, unknown>) : {};
  const a = after && typeof after === "object" ? (after as Record<string, unknown>) : {};
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((k) => !IGNORED.has(k));
  return keys
    .filter((k) => JSON.stringify(b[k] ?? null) !== JSON.stringify(a[k] ?? null))
    .map((k) => ({ field: k, before: b[k] ?? null, after: a[k] ?? null }));
}

// The fields that say which row it was, in the order staff read them.
const IDENTIFYING: [string, string][] = [
  ["memberNumber", "สมาชิก"],
  ["accountNumber", "บัญชี"],
  ["name", ""],
  ["displayName", ""],
  ["label", ""],
  ["unitName", ""],
  ["sourceLabel", ""],
  ["amount", "ยอด"],
  ["key", ""],
  ["code", ""],
];

// One line saying which row a change was about: for an edit the fields it
// changed, otherwise the row's own identifying fields.
export function auditSummary(e: { action: string; before: unknown; after: unknown; count: number | null; recordId: string | null }): string {
  if (e.count != null) return "";
  if (e.action === "update") {
    const fields = changedFields(e.before, e.after).map((f) => f.field);
    if (fields.length) return `แก้ ${fields.slice(0, 4).join(", ")}${fields.length > 4 ? ` และอีก ${fields.length - 4}` : ""}`;
  }
  const row = (e.after ?? e.before) as Record<string, unknown> | null;
  if (row && typeof row === "object") {
    const parts = IDENTIFYING.filter(([k]) => row[k] != null && row[k] !== "").map(([k, label]) =>
      `${label ? `${label} ` : ""}${typeof row[k] === "number" ? (row[k] as number).toLocaleString("th-TH") : String(row[k])}`
    );
    if (parts.length) return parts.slice(0, 4).join(" · ");
  }
  return e.recordId ?? "—";
}
