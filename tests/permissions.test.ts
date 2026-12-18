import { describe, expect, it } from "vitest";
import { apiAccess, decodePermissions, encodePermissions, parsePermissions, ruleFor, tabLevel } from "../lib/permissions";

const clerk = { daily: "edit", coverage: "view" } as const;

describe("apiAccess", () => {
  it("lets anyone with no permissions set do everything", () => {
    expect(apiAccess(null, "DELETE", "/api/deduction-rounds/x")).toEqual({ ok: true });
  });
  it("reads with view, writes with edit", () => {
    expect(apiAccess(clerk, "GET", "/api/coverage")).toEqual({ ok: true });
    const w = apiAccess(clerk, "PATCH", "/api/coverage/snapshots/1");
    expect(w.ok).toBe(false);
    expect(!w.ok && w.error).toMatch(/ไม่มีสิทธิ์บันทึกหรือแก้ไขในหน้า ประกันและหลักประกัน/);
    expect(apiAccess(clerk, "POST", "/api/statement-lines/1/record")).toEqual({ ok: true });
  });
  it("refuses a tab not given at all", () => {
    const r = apiAccess(clerk, "GET", "/api/deduction-rounds");
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/ไม่มีสิทธิ์ดูหน้า รายการหัก/);
  });
  it("lets a shared API be read from any tab that uses it, but written only from its own", () => {
    expect(apiAccess(clerk, "GET", "/api/enrollments?q=1")).toEqual({ ok: true });
    expect(apiAccess(clerk, "POST", "/api/enrollments").ok).toBe(false);
  });
  it("treats a POST that writes nothing as a read", () => {
    const viewer = { "carried-debts": "view", statement: "view" } as const;
    expect(apiAccess(viewer, "POST", "/api/default-notice")).toEqual({ ok: true });
    expect(apiAccess(viewer, "POST", "/api/statement-rounds/r1/sheet-preview")).toEqual({ ok: true });
    expect(apiAccess(viewer, "POST", "/api/statement-rounds/r1/members").ok).toBe(false);
  });
  it("leaves unlisted APIs open (sign-in, badges)", () => {
    expect(apiAccess({}, "GET", "/api/tab-badges")).toEqual({ ok: true });
    expect(apiAccess({}, "POST", "/api/auth/logout")).toEqual({ ok: true });
  });
  it("matches whole path segments only", () => {
    expect(ruleFor("/api/expenses-extra")).toBeNull();
    expect(ruleFor("/api/expenses/1")?.prefix).toBe("/api/expenses");
  });
});

describe("parsePermissions", () => {
  it("keeps known tabs and levels, drops none", () => {
    expect(parsePermissions({ daily: "edit", coverage: "view", pinora: "none" })).toEqual({ daily: "edit", coverage: "view" });
    expect(parsePermissions(null)).toBeNull();
  });
  it("refuses unknown tabs or levels", () => {
    expect(parsePermissions({ nope: "edit" })).toBeUndefined();
    expect(parsePermissions({ daily: "admin" })).toBeUndefined();
    expect(parsePermissions("x")).toBeUndefined();
  });
});

it("encodes for the session and back", () => {
  const s = encodePermissions({ daily: "edit", coverage: "view" });
  expect(s).toBe("daily:e,coverage:v");
  expect(decodePermissions(s)).toEqual({ daily: "edit", coverage: "view" });
  expect(decodePermissions("")).toEqual({});
  expect(decodePermissions(undefined)).toBeNull();
  expect(encodePermissions(null)).toBeNull();
});

it("tabLevel", () => {
  expect(tabLevel(null, "daily")).toBe("edit");
  expect(tabLevel(clerk, "coverage")).toBe("view");
  expect(tabLevel(clerk, "pinora")).toBe("none");
});

describe("parseStaffChange: tab permissions", () => {
  it("takes permissions, or null to allow every tab", async () => {
    const { parseStaffChange } = await import("../lib/staffRules");
    expect(parseStaffChange({ permissions: { daily: "edit" } })).toEqual({ permissions: { daily: "edit" } });
    expect(parseStaffChange({ permissions: null })).toEqual({ permissions: null });
    expect(parseStaffChange({ permissions: {} })).toEqual({ permissions: {} });
    expect(parseStaffChange({ permissions: { daily: "owner" } })).toBeNull();
  });
});

describe("session perms", () => {
  it("signs and reads back the tabs", async () => {
    const { signSession, verifySession } = await import("../lib/staffSession");
    const t = await signSession({ sid: "s", name: "n", role: "staff", perms: "daily:e", exp: 9e9 }, "x");
    expect((await verifySession(t, "x"))?.perms).toBe("daily:e");
  });
});
