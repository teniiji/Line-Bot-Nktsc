import { describe, expect, it } from "vitest";
import { normalizeUnitName, unitNameProblem } from "../lib/unitRename";

describe("unit names", () => {
  it("collapses and trims spaces", () => {
    expect(normalizeUnitName("  ร.ร.บ้าน   ศรีพนา ")).toBe("ร.ร.บ้าน ศรีพนา");
    expect(normalizeUnitName(42)).toBe("");
  });
  it("refuses an empty or overlong name", () => {
    expect(unitNameProblem("")).toBe("ต้องระบุชื่อหน่วยงาน");
    expect(unitNameProblem("ก")).toBe("ต้องระบุชื่อหน่วยงาน");
    expect(unitNameProblem("ก".repeat(201))).toBe("ชื่อหน่วยงานยาวเกินไป");
    expect(unitNameProblem("ศรีพนา")).toBeNull();
  });
});
