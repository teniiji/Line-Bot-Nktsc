import { describe, expect, it } from "vitest";
import { signSession, verifySession, type StaffSession } from "../lib/staffSession";
import { blockedChange, parseStaffChange } from "../lib/staffRules";
import { safeNext } from "../lib/lineLogin";
import { changedFields } from "../lib/auditDiff";
import { actorFromHeaders } from "../lib/actor";
import { basicAuthEnabled, lineLoginEnabled } from "../lib/authConfig";

const SECRET = "test-secret-0123456789";
const session: StaffSession = { sid: "s1", name: "สมศรี ใจดี", role: "staff", exp: 2_000_000_000 };

describe("staff session token", () => {
  it("round-trips, Thai name included", async () => {
    const token = await signSession(session, SECRET);
    expect(await verifySession(token, SECRET, 1_900_000_000)).toEqual(session);
  });

  it("refuses a token signed with another secret, altered, or expired", async () => {
    const token = await signSession(session, SECRET);
    expect(await verifySession(token, "other-secret", 1_900_000_000)).toBeNull();
    const [body, sig] = token.split(".");
    const admin = Buffer.from(JSON.stringify({ ...session, role: "admin" })).toString("base64url");
    expect(await verifySession(`${admin}.${sig}`, SECRET, 1_900_000_000)).toBeNull();
    expect(await verifySession(`${body}.${sig}x`, SECRET, 1_900_000_000)).toBeNull();
    expect(await verifySession(token, SECRET, 2_000_000_000)).toBeNull();
    expect(await verifySession("", SECRET)).toBeNull();
    expect(await verifySession(token, undefined)).toBeNull();
  });
});

describe("staff changes", () => {
  it("accepts only known statuses and roles", () => {
    expect(parseStaffChange({ status: "active" })).toEqual({ status: "active" });
    expect(parseStaffChange({ role: "admin" })).toEqual({ role: "admin" });
    expect(parseStaffChange({ status: "pending" })).toBeNull();
    expect(parseStaffChange({ role: "owner" })).toBeNull();
    expect(parseStaffChange({})).toBeNull();
  });

  it("keeps at least one active admin once the shared account is off", () => {
    const admin = { status: "active", role: "admin" };
    expect(blockedChange({ target: admin, change: { status: "disabled" }, otherActiveAdmins: 0, sharedAccountOn: false })).toMatch(/ผู้ดูแลระบบ/);
    expect(blockedChange({ target: admin, change: { role: "staff" }, otherActiveAdmins: 0, sharedAccountOn: false })).not.toBeNull();
    expect(blockedChange({ target: admin, change: { role: "staff" }, otherActiveAdmins: 1, sharedAccountOn: false })).toBeNull();
    expect(blockedChange({ target: admin, change: { status: "disabled" }, otherActiveAdmins: 0, sharedAccountOn: true })).toBeNull();
    expect(blockedChange({ target: { status: "active", role: "staff" }, change: { status: "disabled" }, otherActiveAdmins: 0, sharedAccountOn: false })).toBeNull();
  });
});

describe("safeNext", () => {
  it("returns to a path on this site only", () => {
    expect(safeNext("/?tab=statement")).toBe("/?tab=statement");
    expect(safeNext("https://evil.example")).toBe("/");
    expect(safeNext("//evil.example")).toBe("/");
    expect(safeNext("/\\evil.example")).toBe("/");
    expect(safeNext(null)).toBe("/");
  });
});

describe("changedFields", () => {
  it("lists what changed, not the bookkeeping", () => {
    expect(
      changedFields(
        { id: "a", memberNumber: "10152", note: null, updatedAt: "1" },
        { id: "a", memberNumber: "10175", note: "ย้าย", updatedAt: "2" }
      )
    ).toEqual([
      { field: "memberNumber", before: "10152", after: "10175" },
      { field: "note", before: null, after: "ย้าย" },
    ]);
    expect(changedFields(null, { id: "a" })).toEqual([{ field: "id", before: null, after: "a" }]);
  });
});

describe("actorFromHeaders", () => {
  const h = (o: Record<string, string>) => ({ get: (n: string) => o[n] ?? null });
  it("reads the actor the middleware named", () => {
    expect(
      actorFromHeaders(
        h({
          "x-nktsc-actor-kind": "staff",
          "x-nktsc-actor-id": "s1",
          "x-nktsc-actor-name": encodeURIComponent("สมศรี"),
          "x-nktsc-actor-role": "admin",
          "x-nktsc-request": "DELETE /api/member-bank-accounts/x",
        })
      )
    ).toEqual({ kind: "staff", id: "s1", name: "สมศรี", role: "admin", request: "DELETE /api/member-bank-accounts/x", perms: null });
    expect(actorFromHeaders(h({}))).toBeNull();
    expect(actorFromHeaders(h({ "x-nktsc-actor-kind": "root" }))).toBeNull();
  });
});

describe("auth config", () => {
  it("turns LINE Login on only with all three settings, and the shared account off on request", () => {
    expect(lineLoginEnabled({ LINE_LOGIN_CHANNEL_ID: "1", LINE_LOGIN_CHANNEL_SECRET: "s", SESSION_SECRET: "x" })).toBe(true);
    expect(lineLoginEnabled({ LINE_LOGIN_CHANNEL_ID: "1", LINE_LOGIN_CHANNEL_SECRET: "s" })).toBe(false);
    expect(basicAuthEnabled({ DASHBOARD_USER: "u", DASHBOARD_PASSWORD: "p" })).toBe(true);
    expect(basicAuthEnabled({ DASHBOARD_USER: "u", DASHBOARD_PASSWORD: "p", DASHBOARD_BASIC_AUTH: "off" })).toBe(false);
  });
});

import { auditSummary } from "../lib/auditDiff";

describe("auditSummary", () => {
  it("names the row for an add or delete, and the fields for an edit", () => {
    expect(auditSummary({ action: "delete", count: null, recordId: "x", before: { id: "x", memberNumber: "10152", accountNumber: "9825072199" }, after: null })).toBe(
      "สมาชิก 10152 · บัญชี 9825072199"
    );
    expect(
      auditSummary({ action: "update", count: null, recordId: "x", before: { status: "unpaid", amountPaid: 0 }, after: { status: "paid", amountPaid: 500 } })
    ).toBe("แก้ status, amountPaid");
    expect(auditSummary({ action: "deleteMany", count: 3, recordId: null, before: null, after: null })).toBe("");
  });
});

import { isLineInAppBrowser, isMobileBrowser, liffUrl } from "../lib/lineLogin";

describe("signing in from a phone", () => {
  const lineIos = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.10.0";
  const lineAndroid = "Mozilla/5.0 (Linux; Android 14; SM-A546E Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/125.0 Mobile Safari/537.36 Line/14.10.1/IAB";
  const chromeAndroid = "Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Mobile Safari/537.36";
  const desktop = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36";

  it("knows the LINE app's own browser", () => {
    expect(isLineInAppBrowser(lineIos)).toBe(true);
    expect(isLineInAppBrowser(lineAndroid)).toBe(true);
    expect(isLineInAppBrowser(chromeAndroid)).toBe(false);
    expect(isLineInAppBrowser(desktop)).toBe(false);
    expect(isLineInAppBrowser(null)).toBe(false);
  });

  it("knows a phone browser", () => {
    expect(isMobileBrowser(chromeAndroid)).toBe(true);
    expect(isMobileBrowser(desktop)).toBe(false);
  });

  it("uses only a liff.line.me address", () => {
    expect(liffUrl({ LINE_LIFF_URL: "https://liff.line.me/2001234567-AbCdEfGh" })).toBe("https://liff.line.me/2001234567-AbCdEfGh");
    expect(liffUrl({ LINE_LIFF_URL: "https://evil.example/x" })).toBeNull();
    expect(liffUrl({})).toBeNull();
  });
});

describe("parseStaffChange: Pinora member data", () => {
  it("takes a true or false right to open member data, alone or with another change", () => {
    expect(parseStaffChange({ pinoraMemberData: true })).toEqual({ pinoraMemberData: true });
    expect(parseStaffChange({ pinoraMemberData: false })).toEqual({ pinoraMemberData: false });
    expect(parseStaffChange({ status: "active", pinoraMemberData: true })).toEqual({ status: "active", pinoraMemberData: true });
    expect(parseStaffChange({ pinoraMemberData: "yes" })).toBeNull();
  });
});
