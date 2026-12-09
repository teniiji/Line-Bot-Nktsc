import { describe, expect, it } from "vitest";
import { applyEnrollments, type EnrollmentEvent } from "../lib/coverageEnrollments";
import type { CoverageInput } from "../lib/coverage";

const fileDate = new Date("2026-10-31T00:00:00Z");
const member = (n: string, over: Partial<CoverageInput> = {}): CoverageInput => ({
  memberNumber: n, memberName: `สมาชิก ${n}`, unitName: "หน่วย", gender: null, age: 60, sharePeriods: 100,
  shares: 100000, debt: 50000, insuredSum: 0, premium: 0, premiumDeducted: null,
  hasSok: false, hasScs: false, hasSst: false, hasSsk: false, relativeCount: 0, relativeFees: 0,
  debtStatus: null, undeducted: null, ...over,
});
const ev = (n: string, product: string, action: string, date: string, over: Partial<EnrollmentEvent> = {}): EnrollmentEvent => ({
  memberNumber: n, memberName: `ใหม่ ${n}`, unitName: null, age: 40, product, action, status: "pending",
  applicationDate: new Date(`${date}T00:00:00Z`), insuredSum: null, annualPremium: null, ...over,
});

describe("the file with the applications made since", () => {
  it("adds an association and a life policy from the application date", () => {
    const [m] = applyEnrollments(
      [member("1")],
      [ev("1", "sok", "enroll", "2026-11-26"), ev("1", "life", "enroll", "2026-11-27", { insuredSum: 1000000, annualPremium: 9600 })],
      fileDate
    );
    expect(m.hasSok).toBe(true);
    expect(m.insuredSum).toBe(1000000);
    expect(m.changes.map((c) => c.product)).toEqual(["sok", "life"]);
  });

  it("ignores rejected applications and those the file already holds", () => {
    const [m] = applyEnrollments(
      [member("1")],
      [ev("1", "sok", "enroll", "2026-11-26", { status: "rejected" }), ev("1", "scs", "enroll", "2026-10-01")],
      fileDate
    );
    expect(m.hasSok).toBe(false);
    expect(m.hasScs).toBe(false);
    expect(m.changes).toHaveLength(0);
  });

  it("applies a cancellation after an application", () => {
    const [m] = applyEnrollments(
      [member("1", { hasSst: true, relativeCount: 1 })],
      [ev("1", "sst", "cancel", "2026-11-20"), ev("1", "relative", "cancel", "2026-11-21"), ev("1", "relative", "cancel", "2026-11-22")],
      fileDate
    );
    expect(m.hasSst).toBe(false);
    expect(m.relativeCount).toBe(0);
  });

  it("brings in a member the file does not hold, marked as such", () => {
    const rows = applyEnrollments([member("1")], [ev("9", "ssk", "enroll", "2026-11-26"), ev("8", "sok", "cancel", "2026-11-26")], fileDate);
    const added = rows.find((r) => r.memberNumber === "9")!;
    expect(added.notInFile).toBe(true);
    expect(added.hasSsk).toBe(true);
    expect(added.debt).toBeNull();
    expect(rows.find((r) => r.memberNumber === "8")).toBeUndefined();
  });
});

// สสอค. ตุลาคม 69 recorded in December, after the 31 Oct file was loaded.
describe("applications recorded after the file was loaded", () => {
  const loadedAt = new Date("2026-12-01T00:00:00Z");
  const late = { createdAt: new Date("2026-12-09T02:10:00Z"), status: "approved" };

  it("counts an association applied for before the file's date but recorded after it was loaded", () => {
    const [m] = applyEnrollments([member("29830")], [ev("29830", "sok", "enroll", "2026-10-16", late)], fileDate, loadedAt);
    expect(m.hasSok).toBe(true);
    expect(m.changes).toHaveLength(1);
  });

  it("adds a member the file does not have at all", () => {
    const rows = applyEnrollments([], [ev("29830", "sok", "enroll", "2026-10-16", late), ev("29830", "scs", "enroll", "2026-10-16", late)], fileDate, loadedAt);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ memberNumber: "29830", hasSok: true, hasScs: true, notInFile: true });
  });

  it("still leaves out what was recorded before the file was loaded, and a late relative", () => {
    const early = { createdAt: new Date("2026-11-20T00:00:00Z") };
    const [m] = applyEnrollments(
      [member("1", { relativeCount: 1 })],
      [ev("1", "scs", "enroll", "2026-10-01", early), ev("1", "relative", "enroll", "2026-10-20", late)],
      fileDate,
      loadedAt
    );
    // The file may already count that relative; counting it again would be twice.
    expect(m).toMatchObject({ hasScs: false, relativeCount: 1 });
  });

  it("changes nothing the file already shows", () => {
    const [m] = applyEnrollments([member("1", { hasSok: true })], [ev("1", "sok", "enroll", "2026-10-16", late)], fileDate, loadedAt);
    expect(m.hasSok).toBe(true);
  });

  it("does not count a rejected one", () => {
    const [m] = applyEnrollments([member("1")], [ev("1", "sok", "enroll", "2026-10-16", { ...late, status: "rejected" })], fileDate, loadedAt);
    expect(m.hasSok).toBe(false);
  });
});
