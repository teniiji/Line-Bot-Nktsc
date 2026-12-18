import { describe, expect, it } from "vitest";
import {
  aliasKey,
  dropShortMonths,
  filesForPeriod,
  isDeductionWorkbook,
  notForUnits,
  isDispatchFolder,
  keysToRemember,
  matchFileNameToUnit,
  matchFolderFile,
  suggestUnitName,
} from "../lib/deductionFileMatch";

const units = ["โรงเรียนบ้านโนนสวรรค์", "โรงเรียนบ้านหนองบัว", "สพป.นค เขต 1"];

describe("matchFileNameToUnit", () => {
  it("matches an exact filename regardless of extension/case", () => {
    expect(matchFileNameToUnit("โรงเรียนบ้านโนนสวรรค์.xlsx", units)).toBe(
      "โรงเรียนบ้านโนนสวรรค์"
    );
    expect(matchFileNameToUnit("โรงเรียนบ้านโนนสวรรค์.XLS", units)).toBe(
      "โรงเรียนบ้านโนนสวรรค์"
    );
  });

  it("matches when the unit name is a prefix/suffix of the file name", () => {
    expect(matchFileNameToUnit("รายการหัก_โรงเรียนบ้านหนองบัว_0969.xlsx", units)).toBe(
      "โรงเรียนบ้านหนองบัว"
    );
  });

  it("tolerates extra spaces/underscores/dashes", () => {
    expect(matchFileNameToUnit("สพป.นค  เขต-1.xlsx", units)).toBe("สพป.นค เขต 1");
  });

  it("takes the unit the file's own name is exactly, over one that is only part of it", () => {
    const units2 = ["โรงเรียนบ้านโคก", "โรงเรียนบ้านโคกใหญ่"];
    expect(matchFileNameToUnit("โรงเรียนบ้านโคกใหญ่_เดือนกันยายน.xlsx", units2)).toBe("โรงเรียนบ้านโคกใหญ่");
  });

  it("refuses to guess when more than one unit could match", () => {
    const ambiguousUnits = ["โรงเรียนบ้านโคก", "บ้านโคกใหญ่"];
    expect(matchFileNameToUnit("โรงเรียนบ้านโคกใหญ่.xlsx", ambiguousUnits)).toBeNull();
  });

  it("does not put a longer-named recipient on a unit whose name it starts with", () => {
    const u = ["เทศบาล", "อบจ.หนองคาย"];
    expect(matchFileNameToUnit("รายการหัก เทศบาล เดือน ธันวาคม 2569.xlsx", u)).toBe("เทศบาล");
    for (const f of [
      "รายการหัก เทศบาลเมืองเลย เดือน ธันวาคม 2569.xlsx",
      "รายการหัก เทศบาล ต.ชาง เดือน ธันวาคม 2569.xlsx",
      "รายการหัก เทศบาลตำบลเซกา เดือน ธันวาคม 2569.xlsx",
      "รายการหัก เทศบาลพระพุทธบาท เดือน ธันวาคม 2569.xlsx",
    ]) {
      expect(matchFileNameToUnit(f, u)).toBeNull();
    }
  });

  it("still takes a unit's file with a fix or version noted on it", () => {
    expect(matchFileNameToUnit("รายการหัก เทศบาล เดือน ธันวาคม 2569 (แก้ไข).xlsx", ["เทศบาล"])).toBe("เทศบาล");
    expect(matchFileNameToUnit("รายการหัก เทศบาล ธันวาคม 2569 ใหม่ 2.xlsx", ["เทศบาล"])).toBe("เทศบาล");
  });

  it("returns null when nothing matches", () => {
    expect(matchFileNameToUnit("ไฟล์ไม่เกี่ยวข้อง.xlsx", units)).toBeNull();
  });
});


describe("aliasKey", () => {
  it("drops the month and year but keeps a เขต number", () => {
    expect(aliasKey("รายการหัก สพป นค เขต 2 เดือน สิงหาคม 2569.xlsx")).toBe(
      aliasKey("รายการหัก สพป นค เขต 2 เดือน กันยายน 2569.xlsx")
    );
    expect(aliasKey("รายการหัก สพป นค เขต 2 0969.xlsx")).not.toBe(aliasKey("รายการหัก สพป นค เขต 1 0969.xlsx"));
  });
});

describe("folder uploads", () => {
  const unitNames = ["สพป.นค เขต 1", "สพป.นค เขต 2", "อบต.พระบาทนาสิงห์", "ตจว1"];

  it("keeps only this round's month folder when there is one", () => {
    const files = [
      { path: "รายการหัก/ตจว1/0869/a.xlsx" },
      { path: "รายการหัก/ตจว1/0969/a.xlsx" },
      { path: "รายการหัก/สพป.นค เขต 1/0969/b.xlsx" },
    ];
    expect(filesForPeriod(files, "0969").map((f) => f.path)).toEqual([
      "รายการหัก/ตจว1/0969/a.xlsx",
      "รายการหัก/สพป.นค เขต 1/0969/b.xlsx",
    ]);
    // No month folders at all: everything chosen is this month's.
    expect(filesForPeriod([{ path: "x.xlsx" }], "0969")).toHaveLength(1);
  });

  it("skips Excel's lock files and anything that is not a workbook", () => {
    expect(isDeductionWorkbook("ตจว1.xlsx")).toBe(true);
    expect(isDeductionWorkbook("~$ตจว1.xlsx")).toBe(false);
    expect(isDeductionWorkbook("หนังสือนำส่ง.pdf")).toBe(false);
  });

  it("names the unit by its folder when the file name does not", () => {
    const match = matchFolderFile("รายการหัก/อบต.พระบาทนาสิงห์/0969/รายการหัก 0969.xlsx", unitNames, new Map());
    expect(match).toMatchObject({ unitName: "อบต.พระบาทนาสิงห์", via: "folder" });
  });

  it("prefers the file name to memory, and memory to the folder", () => {
    expect(matchFolderFile("ตจว1/0969/สพป.นค เขต 2.xlsx", unitNames, new Map()).unitName).toBe("สพป.นค เขต 2");
    // Remembered for another unit, but the file names its own.
    const stale = new Map([[aliasKey("สพป.นค เขต 2"), "ตจว1"]]);
    expect(matchFolderFile("x/0969/สพป.นค เขต 2.xlsx", unitNames, stale)).toMatchObject({
      unitName: "สพป.นค เขต 2",
      via: "file",
    });
    const remembered = new Map([[aliasKey("ไฟล์จากคุณสมศรี"), "ตจว1"]]);
    expect(matchFolderFile("ไฟล์จากคุณสมศรี/0969/อะไรก็ได้.xlsx", unitNames, remembered)).toMatchObject({
      unitName: "ตจว1",
      via: "remembered",
    });
  });

  it("matches each file under a ส่งเขต folder by its own name, not the folder's", () => {
    const units = [...unitNames, "ตจว3"];
    // ศึกษาธิการเลย goes straight to that agency: not ตจว3's, and offered as a new unit.
    const match = matchFolderFile("รายการหัก/ส่งเขต ตจว3/0969/รายการหัก ศึกษาธิการเลย 0969.xlsx", units, new Map());
    expect(match).toMatchObject({ unitName: null, via: null });
    expect(match.keys).not.toContain(aliasKey("ส่งเขต ตจว3"));
    // An alias saved before this rule no longer pulls the file onto ตจว3.
    const stale = new Map([[aliasKey("ส่งเขต ตจว3"), "ตจว3"]]);
    expect(matchFolderFile("ส่งเขต ตจว3/0969/ศึกษาธิการเลย.xlsx", units, stale).unitName).toBeNull();
    // A file there that names a listed unit still finds it.
    expect(matchFolderFile("ส่งเขต ตจว3/0969/ตจว3.xlsx", units, new Map()).unitName).toBe("ตจว3");
    expect(matchFolderFile("ส่งเขต ตจว3/0969/สพป.นค เขต 1.xlsx", units, new Map()).unitName).toBe("สพป.นค เขต 1");
  });

  it("tells an errand folder from a unit named ส่งเสริม…", () => {
    expect(isDispatchFolder("ส่งเขต ตจว3")).toBe(true);
    expect(isDispatchFolder("ส่ง เขต ตจว3")).toBe(true);
    expect(isDispatchFolder("ส่งให้ ตจว3")).toBe(true);
    expect(isDispatchFolder("ส่งเสริมการปกครองท้องถิ่น")).toBe(false);
    expect(isDispatchFolder("ตจว3")).toBe(false);
  });

  it("ignores a remembered unit that is not in this round", () => {
    const remembered = new Map([[aliasKey("เก่า"), "หน่วยที่ยุบไปแล้ว"]]);
    expect(matchFolderFile("เก่า/0969/x.xlsx", unitNames, remembered).unitName).toBeNull();
  });

  it("remembers only names that point at one unit", () => {
    const rows = [
      { unitName: "ตจว1", keys: ["รายการหัก ตจว1", "ตจว1"] },
      { unitName: "สพป.นค เขต 1", keys: ["รายการหัก", "สพป.นค เขต 1"] },
      // The same file name for two units says nothing about either.
      { unitName: "สพป.นค เขต 2", keys: ["ไฟล์หน่วยงาน", "เขต 2 นค"] },
      { unitName: "อบต.พระบาทนาสิงห์", keys: ["ไฟล์หน่วยงาน", "อบต พระบาท"] },
      // A name an unmatched file also carries is not safe to remember.
      { unitName: null, keys: ["อบต พระบาท"] },
    ];
    const keys = keysToRemember(rows).map((r) => `${r.key}=${r.unitName}`).sort();
    expect(keys).toEqual(
      ["รายการหัก ตจว1=ตจว1", "ตจว1=ตจว1", "สพป.นค เขต 1=สพป.นค เขต 1", "เขต 2 นค=สพป.นค เขต 2"].sort()
    );
  });
});

describe("suggestUnitName", () => {
  it("keeps the agency and drops what every file carries", () => {
    expect(suggestUnitName("รายการหัก ศึกษาธิการเลย เดือน ตุลาคม 2569.xlsx")).toBe("ศึกษาธิการเลย");
    expect(suggestUnitName("รายการหัก_สพป_นค_เขต_2_1069.xlsx")).toBe("สพป นค เขต 2");
    expect(suggestUnitName("อบต.พระบาทนาสิงห์.xls")).toBe("อบต.พระบาทนาสิงห์");
  });
});

describe("notForUnits", () => {
  it("skips results, totals and bank statements", () => {
    expect(notForUnits("รายการหัก บำนาญ บึงกาฬ เดือน ธันวาคม 2569_ไม่ได้.xlsx")).toBe("ผลหักไม่ได้");
    expect(notForUnits("1269_รวม_ไม่ได้.xlsx")).toBe("ผลหักไม่ได้");
    expect(notForUnits("1269_รวม.xlsx")).toBe("ไฟล์รวม");
    expect(notForUnits("รวม 1269.xlsx")).toBe("ไฟล์รวม");
    expect(notForUnits("413-12-14-1.xls")).toBe("Statement ธนาคาร");
    expect(notForUnits("413-12-15.xls")).toBe("Statement ธนาคาร");
    expect(notForUnits("447Statement.xls")).toBe("Statement ธนาคาร");
  });
  it("keeps every unit's own file", () => {
    for (const n of [
      "รายการหัก บำนาญ บึงกาฬ เดือน ธันวาคม 2569.xlsx",
      "ตจว1.xlsx",
      "1269.xlsx",
      "รวมใจ.xlsx",
      "ร.ร.ชุมชนรวมมิตร.xlsx",
      "สพป นค เขต 1.xls",
    ]) {
      expect(notForUnits(n)).toBeNull();
    }
  });
});

describe("a recipient named after a unit, in another unit's folder", () => {
  it("is offered as a new unit, not put on the folder's unit or the shorter name", () => {
    const u = ["เทศบาล", "อบจ"];
    expect(matchFolderFile("1รายการหัก/อบจ/1269/รายการหัก เทศบาล ต.ชาง เดือน ธันวาคม 2569.xlsx", u, new Map())).toMatchObject({ unitName: null, via: null });
    expect(matchFolderFile("1รายการหัก/เทศบาล/1269/รายการหัก เทศบาล เดือน ธันวาคม 2569.xlsx", u, new Map())).toMatchObject({ unitName: "เทศบาล", via: "file" });
    // A choice made for it before still holds.
    const remembered = new Map([[aliasKey("รายการหัก เทศบาลเมืองเลย เดือน ธันวาคม 2569.xlsx"), "อบจ"]]);
    expect(matchFolderFile("x/1269/รายการหัก เทศบาลเมืองเลย เดือน มกราคม 2570.xlsx", u, remembered)).toMatchObject({ unitName: "อบจ", via: "remembered" });
  });
});

describe("short month names", () => {
  it("drops ธค, พ.ย. and the like from a suggested unit name", () => {
    expect(suggestUnitName("รายการหัก ร.ร.พรเจริญวิทยา ธค 2569.xlsx")).toBe("ร.ร.พรเจริญวิทยา");
    expect(suggestUnitName("รายการหัก ร.ร.พรเจริญวิทยา พ.ย.69.xlsx")).toBe("ร.ร.พรเจริญวิทยา");
    expect(suggestUnitName("รายการหัก_ร.ร.พรเจริญวิทยา_ธ.ค._2569.xlsx")).toBe("ร.ร.พรเจริญวิทยา");
  });
  it("gives one month's file the same key as the next", () => {
    expect(aliasKey("รายการหัก ร.ร.พรเจริญวิทยา ธค 2569.xlsx")).toBe(aliasKey("รายการหัก ร.ร.พรเจริญวิทยา มค 2570.xlsx"));
  });
  it("leaves the same letters inside a word alone", () => {
    expect(dropShortMonths("สพป นค เขต 1")).toBe("สพป นค เขต 1");
    expect(dropShortMonths("กองทุนสคร")).toBe("กองทุนสคร");
    expect(dropShortMonths("ธกส สาขา")).toBe("ธกส สาขา");
    expect(dropShortMonths("ส.ค.123")).toBe("ส.ค.123");
  });
});
