import { describe, expect, it } from "vitest";
import { isTestMemberNumber } from "../lib/testData";
import { maskPhone } from "../lib/identityFormat";

describe("isTestMemberNumber", () => {
  it("lets through only test accounts", () => {
    for (const n of ["TEST9999", "test01", " TEST-A ", "TEST"]) expect(isTestMemberNumber(n)).toBe(true);
  });

  it("refuses real member numbers, however they are written", () => {
    for (const n of ["27915", "010175", "", "9999TEST", "TES T1", "TEST 27915", "27915TEST"]) expect(isTestMemberNumber(n)).toBe(false);
  });
});

describe("maskPhone", () => {
  it("keeps the prefix and the last four digits", () => {
    expect(maskPhone("0931234923")).toBe("093-xxx-4923");
    expect(maskPhone("093-123-4923")).toBe("093-xxx-4923");
    expect(maskPhone("021234567")).toBe("021-xxx-4567");
  });

  it("hides a number too short to mask, and passes nothing through", () => {
    expect(maskPhone("12345")).toBe("xxx");
    expect(maskPhone(null)).toBeNull();
    expect(maskPhone("")).toBeNull();
  });
});
