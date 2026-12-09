// The coverage tab's picture of today: the yearly file, with the applications
// and cancellations recorded since (lib/enrollment.ts) laid over it.
//
// An application counts from its application date, as the cooperative
// decided, so a pending one counts too; a rejected one does not. Those made
// after the file's date are applied — the file already holds the rest — and
// so are those recorded after the file was loaded, whatever their date (see
// lateRecorded below). Applied in date order, so an application then a
// cancellation leaves the member out.

import type { CoverageInput } from "./coverage";

export interface EnrollmentEvent {
  memberNumber: string;
  memberName: string | null;
  unitName: string | null;
  age: number | null;
  product: string;
  action: string;
  status: string;
  applicationDate: Date;
  insuredSum: number | null;
  annualPremium: number | null;
  // When it was recorded here. Absent on callers that do not need it.
  createdAt?: Date;
}

// An association's list arrives weeks after its round: สสอค. ตุลาคม 69 came
// in December, after the yearly file (as of 31 Oct) had been loaded — and
// that file did not have those members, its own data being older still. By
// application date alone they were "before the file", so the file was taken
// to hold them, and 29830's สสอค. never reached คำนวณก่อนกู้.
//
// What is recorded after the file was loaded is something the file could
// not have been told about, so it is applied too — but only where applying
// it again changes nothing if the file did have it after all: an
// association or life policy held or not held. A relative is a count, and
// one the file already counted would be counted twice; those still go by
// date alone.
export function lateRecorded(e: EnrollmentEvent, loadedAt: Date | null): boolean {
  return !!loadedAt && !!e.createdAt && e.createdAt.getTime() > loadedAt.getTime() && e.product !== "relative";
}

// What happened to a member since the file, shown beside them.
export interface CoverageChange {
  product: string;
  action: string;
  status: string;
  date: string;
}

export type WithChanges<T> = T & {
  changes: CoverageChange[];
  // Not in the yearly file at all: their shares and debt are unknown until
  // the next file.
  notInFile: boolean;
};

const ASSOC_FLAG = { sok: "hasSok", scs: "hasScs", sst: "hasSst", ssk: "hasSsk" } as const;

export function applyEnrollments(
  members: CoverageInput[],
  events: EnrollmentEvent[],
  since: Date,
  // When the yearly file was loaded (CoverageSnapshot.createdAt).
  loadedAt: Date | null = null
): WithChanges<CoverageInput>[] {
  const byMember = new Map<string, WithChanges<CoverageInput>>(
    members.map((m) => [m.memberNumber, { ...m, changes: [], notInFile: false }])
  );

  const applicable = events
    .filter(
      (e) => e.status !== "rejected" && (e.applicationDate.getTime() > since.getTime() || lateRecorded(e, loadedAt))
    )
    .sort((a, b) => a.applicationDate.getTime() - b.applicationDate.getTime());

  for (const e of applicable) {
    let m = byMember.get(e.memberNumber);
    if (!m) {
      // A cancellation for someone the file does not hold changes nothing.
      if (e.action !== "enroll") continue;
      m = {
        memberNumber: e.memberNumber,
        memberName: e.memberName,
        unitName: e.unitName,
        gender: null,
        age: e.age,
        sharePeriods: null,
        shares: 0,
        debt: null,
        insuredSum: 0,
        premium: 0,
        premiumDeducted: null,
        hasSok: false,
        hasScs: false,
        hasSst: false,
        hasSsk: false,
        relativeCount: 0,
        relativeFees: 0,
        debtStatus: "ยังไม่มีในไฟล์ประกัน (สมัครใหม่)",
        undeducted: null,
        changes: [],
        notInFile: true,
      };
      byMember.set(e.memberNumber, m);
    }

    const enroll = e.action === "enroll";
    if (e.product === "life") {
      if (enroll && m.insuredSum === 0) {
        m.insuredSum = e.insuredSum ?? 0;
        m.premium = e.annualPremium ?? 0;
        m.premiumDeducted = null;
      } else if (!enroll) {
        m.insuredSum = 0;
        m.premium = 0;
        m.premiumDeducted = null;
      }
    } else if (e.product in ASSOC_FLAG) {
      m[ASSOC_FLAG[e.product as keyof typeof ASSOC_FLAG]] = enroll;
    } else if (e.product === "relative") {
      m.relativeCount = Math.max(0, m.relativeCount + (enroll ? 1 : -1));
    }
    m.changes.push({ product: e.product, action: e.action, status: e.status, date: e.applicationDate.toISOString() });
  }

  return [...byMember.values()];
}
