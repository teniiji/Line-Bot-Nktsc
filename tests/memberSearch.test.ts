import { describe, expect, it } from "vitest";
import { looksLikeName } from "../lib/memberSearch";

describe("looksLikeName", () => {
  it("treats letters as a name to search", () => {
    for (const s of ["สม", "สมศรี ใจดี", "นาย ชาย", "John"]) expect(looksLikeName(s)).toBe(true);
  });
  it("leaves numbers, test accounts and a single letter alone", () => {
    for (const s of ["", "1", "27915", "010175", " 27915 ", "TEST9999", "test01", "ส"]) expect(looksLikeName(s)).toBe(false);
  });
});
