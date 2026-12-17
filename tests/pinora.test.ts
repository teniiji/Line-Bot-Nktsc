import { describe, expect, it } from "vitest";
import {
  boardFields,
  cleanTags,
  cleanUrl,
  itemFields,
  matchContext,
  nextRoundTitle,
  parseCapture,
  searchWhere,
  titleForMonth,
} from "../lib/pinora";

describe("parseCapture", () => {
  it("takes a bare link with its host as the title", () => {
    expect(parseCapture("https://www.line-bot-nktsc.vercel.app/?tab=coverage")).toEqual({
      kind: "link",
      title: "line-bot-nktsc.vercel.app",
      url: "https://www.line-bot-nktsc.vercel.app/?tab=coverage",
      body: null,
      tags: [],
    });
  });

  it("uses the words around a link as its title and #words as tags", () => {
    expect(parseCapture("ระบบตรวจสอบล้มละลาย https://led.example.com/search #ระบบงาน #ตรวจสอบ")).toEqual({
      kind: "link",
      title: "ระบบตรวจสอบล้มละลาย",
      url: "https://led.example.com/search",
      body: null,
      tags: ["ระบบงาน", "ตรวจสอบ"],
    });
  });

  it("drops punctuation stuck to the end of a link", () => {
    expect(parseCapture("ดูที่ (https://example.com/a).")?.url).toBe("https://example.com/a");
  });

  it("makes a note of plain text: first line the title, the rest the body", () => {
    expect(parseCapture("\nSteel Browser — ยังไม่ใช้\nโหมด Stealth เสี่ยงทำให้ LINE OA ถูกระงับ\nใช้ API เดิมต่อ #ไอเดีย")).toEqual({
      kind: "note",
      title: "Steel Browser — ยังไม่ใช้",
      url: null,
      body: "โหมด Stealth เสี่ยงทำให้ LINE OA ถูกระงับ\nใช้ API เดิมต่อ",
      tags: ["ไอเดีย"],
    });
  });

  it("does not take a # inside a word as a tag", () => {
    expect(parseCapture("ข้อ C#7 ยังค้าง")?.tags).toEqual([]);
  });

  it("returns nothing for blank input or tags alone", () => {
    expect(parseCapture("   ")).toBeNull();
    expect(parseCapture("#ไอเดีย")).toBeNull();
  });

  it("never keeps a link that is not http or https", () => {
    expect(parseCapture("javascript:alert(1)")?.kind).toBe("note");
    expect(cleanUrl("javascript:alert(1)")).toBeNull();
    expect(cleanUrl("data:text/html,hi")).toBeNull();
    expect(cleanUrl("ftp://x")).toBeNull();
    expect(cleanUrl(" https://ok.example/ ")).toBe("https://ok.example/");
  });
});

describe("cleanTags", () => {
  it("trims, drops # and repeats, and keeps ten", () => {
    expect(cleanTags([" #a", "a", "", "b"])).toEqual(["a", "b"]);
    expect(cleanTags(Array.from({ length: 15 }, (_, i) => `t${i}`))).toHaveLength(10);
    expect(cleanTags("a")).toEqual([]);
  });
});

describe("nextRoundTitle", () => {
  it("moves the month on", () => {
    expect(nextRoundTitle("ส่งรายการหัก เดือนมกราคม 2570")).toBe("ส่งรายการหัก เดือนกุมภาพันธ์ 2570");
  });
  it("moves December into the next year", () => {
    expect(nextRoundTitle("งานรายการหักประจำเดือน เดือนธันวาคม 2570")).toBe("งานรายการหักประจำเดือน เดือนมกราคม 2571");
  });
  it("moves a month without a year", () => {
    expect(nextRoundTitle("ปิดบัญชีมีนาคม")).toBe("ปิดบัญชีเมษายน");
  });
  it("marks a title with no month", () => {
    expect(nextRoundTitle("ตรวจเครื่องพิมพ์")).toBe("ตรวจเครื่องพิมพ์ (รอบใหม่)");
  });
});

it("titleForMonth names the month and the Buddhist year", () => {
  expect(titleForMonth("งานรายการหักประจำเดือน", new Date(2026, 11, 17))).toBe("งานรายการหักประจำเดือน เดือนธันวาคม 2569");
});

describe("search", () => {
  it("needs every word, each in any field", () => {
    const w = searchWhere("  หักไม่ได้  #sop ");
    expect(w.AND).toHaveLength(2);
    const tagClause = (w.AND as { OR: Record<string, unknown>[] }[])[1].OR.find((c) => "tags" in c);
    expect(tagClause).toEqual({ tags: { has: "sop" } });
  });

  it("says which step or part of the note matched", () => {
    const steps = [
      { position: 0, title: "ถามยอด สสค.", hint: null },
      { position: 5, title: "รับผลหักไม่ได้จากหน่วยงาน", hint: null },
    ];
    expect(matchContext({ body: null, url: null, steps }, "หักไม่ได้")).toBe("ขั้นที่ 6: รับผลหักไม่ได้จากหน่วยงาน");
    const body = "ก".repeat(50) + " ใช้ตอนเทียบ TR fr กับรายการหักไม่ได้";
    expect(matchContext({ body, url: null }, "TR")).toMatch(/^…ก+ ใช้ตอนเทียบ TR fr/);
    expect(matchContext({ body: "ไม่มีคำ", url: null }, "หัก")).toBeNull();
  });
});


describe("itemFields", () => {
  it("cleans what it is given and leaves the rest out", () => {
    expect(itemFields({ title: "  a   b ", tags: ["#x"], pinned: true, boardId: "" }, "note")).toEqual({
      fields: { title: "a b", tags: ["x"], pinned: true, boardId: null },
    });
  });
  it("refuses an empty title, a bad link, and a link item without one", () => {
    expect(itemFields({ title: " " }, "note")).toEqual({ error: "ต้องมีชื่อรายการ" });
    expect(itemFields({ url: "javascript:x" }, "link")).toEqual({ error: "ลิงก์ต้องขึ้นต้นด้วย http:// หรือ https://" });
    expect(itemFields({ url: "" }, "link")).toEqual({ error: "ลิงก์ต้องมี URL" });
    expect(itemFields({ url: "" }, "note")).toEqual({ fields: { url: null } });
  });
});

it("boardFields knows the colours", () => {
  expect(boardFields({ name: " งาน ", color: "teal" })).toEqual({ name: "งาน", color: "teal" });
  expect(boardFields({ color: "red" })).toEqual({ error: "ไม่รู้จักสีนี้" });
  expect(boardFields({ name: "" })).toEqual({ error: "ต้องมีชื่อบอร์ด" });
});

describe("search with member data locked", () => {
  it("finds a member-data item by its title only", () => {
    const w = searchWhere("หัก", false) as { OR: { AND: unknown[] }[] };
    expect(w.OR).toHaveLength(2);
    expect(w.OR[0].AND[0]).toEqual({ memberData: false });
    expect(w.OR[1].AND).toEqual([{ memberData: true }, { title: { contains: "หัก", mode: "insensitive" } }]);
  });
});
