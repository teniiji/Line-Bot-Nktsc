// What an admin may do to a member of staff's account.

import { parsePermissions, type Permissions } from "./permissions";

export type StaffStatus = "pending" | "active" | "disabled";
export type StaffRole = "staff" | "admin";

export interface StaffChange {
  status?: StaffStatus;
  role?: StaffRole;
  // May open Pinora items marked มีข้อมูลสมาชิก.
  pinoraMemberData?: boolean;
  // The tabs they may see or edit; null: every tab (lib/permissions.ts).
  permissions?: Permissions | null;
}

export function parseStaffChange(body: unknown): StaffChange | null {
  const b = (body ?? {}) as Record<string, unknown>;
  const change: StaffChange = {};
  if (b.status !== undefined) {
    if (b.status !== "active" && b.status !== "disabled") return null;
    change.status = b.status;
  }
  if (b.role !== undefined) {
    if (b.role !== "staff" && b.role !== "admin") return null;
    change.role = b.role;
  }
  if (b.pinoraMemberData !== undefined) {
    if (typeof b.pinoraMemberData !== "boolean") return null;
    change.pinoraMemberData = b.pinoraMemberData;
  }
  if (b.permissions !== undefined) {
    const p = parsePermissions(b.permissions);
    if (p === undefined) return null;
    change.permissions = p;
  }
  return change.status || change.role || change.pinoraMemberData !== undefined || change.permissions !== undefined ? change : null;
}

// Refuses the change that would leave nobody able to approve staff: the
// last active admin losing admin or being disabled, once the shared account
// is gone. A reason in Thai, or null when the change may go ahead.
export function blockedChange(p: {
  target: { status: string; role: string };
  change: StaffChange;
  otherActiveAdmins: number;
  sharedAccountOn: boolean;
}): string | null {
  const wasActiveAdmin = p.target.status === "active" && p.target.role === "admin";
  const staysActiveAdmin = (p.change.status ?? p.target.status) === "active" && (p.change.role ?? p.target.role) === "admin";
  if (wasActiveAdmin && !staysActiveAdmin && p.otherActiveAdmins === 0 && !p.sharedAccountOn) {
    return "ต้องมีผู้ดูแลระบบที่ใช้งานอยู่อย่างน้อย 1 คน — ตั้งคนอื่นเป็นผู้ดูแลก่อน";
  }
  return null;
}
