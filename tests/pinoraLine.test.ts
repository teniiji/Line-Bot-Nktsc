import { describe, expect, it } from "vitest";
import { parsePinCommand, pickBoard, pinFromLine, pinSavedReply } from "../lib/pinoraLine";

const boards = [
  { id: "b1", name: "ระบบงานและลิงก์" },
  { id: "b2", name: "รายการหักประจำเดือน" },
  { id: "b3", name: "LINE OA และบอต" },
  { id: "b4", name: "คู่มือ / SOP" },
  { id: "b5", name: "ไอเดีย / ของที่อยากลอง" },
];

describe("parsePinCommand", () => {
  it("takes pin or ปักหมุด at the start, any case", () => {
    expect(parsePinCommand("pin https://x.example")).toBe("https://x.example");
    expect(parsePinCommand("  PIN\nโน้ต")).toBe("โน้ต");
    expect(parsePinCommand("ปักหมุด ลิงก์นี้")).toBe("ลิงก์นี้");
    expect(parsePinCommand("pin")).toBe("");
  });
  it("leaves every other message alone", () => {
    expect(parsePinCommand("pinned แล้ว")).toBeNull();
    expect(parsePinCommand("ลืม pin บัตร")).toBeNull();
    expect(parsePinCommand("spin")).toBeNull();
    expect(parsePinCommand("")).toBeNull();
  });
});

describe("pickBoard", () => {
  it("puts the item on the board a #word names, and keeps the rest as tags", () => {
    expect(pickBoard(["ตรวจสอบ", "รายการหัก"], boards)).toEqual({ board: boards[1], tags: ["ตรวจสอบ"] });
  });
  it("matches ignoring spaces, slashes and case", () => {
    expect(pickBoard(["sop"], boards).board).toEqual(boards[3]);
    expect(pickBoard(["lineoa"], boards).board).toEqual(boards[2]);
  });
  it("prefers a board whose whole name is the word", () => {
    const more = [...boards, { id: "b6", name: "ไอเดีย" }];
    expect(pickBoard(["ไอเดีย"], more).board?.id).toBe("b6");
  });
  it("takes no board when a word fits several or none", () => {
    expect(pickBoard(["และ"], boards)).toEqual({ board: null, tags: ["และ"] });
    expect(pickBoard(["อื่นๆ"], boards)).toEqual({ board: null, tags: ["อื่นๆ"] });
    expect(pickBoard(["ก"], boards).board).toBeNull();
  });
});

it("pinFromLine makes the item, its board and its tags", () => {
  expect(pinFromLine("https://led.example.com ระบบตรวจสอบล้มละลาย #ระบบงาน #ตรวจสอบ", boards)).toEqual({
    kind: "link",
    title: "ระบบตรวจสอบล้มละลาย",
    url: "https://led.example.com/",
    body: null,
    tags: ["ตรวจสอบ"],
    boardId: "b1",
    boardName: "ระบบงานและลิงก์",
  });
  expect(pinFromLine("", boards)).toBeNull();
  expect(pinFromLine("#ไอเดีย", boards)).toBeNull();
});

it("pinSavedReply says what was kept and where", () => {
  const p = pinFromLine("โหมด Stealth เสี่ยง #ไอเดีย #steel", boards)!;
  expect(pinSavedReply(p, "https://app/?tab=pinora&pin=1")).toBe(
    "เก็บเข้า Pinora แล้ว\nโน้ต: โหมด Stealth เสี่ยง\nบอร์ด: ไอเดีย / ของที่อยากลอง\nแท็ก: #steel\nเปิดดู/แก้ไข: https://app/?tab=pinora&pin=1"
  );
});
