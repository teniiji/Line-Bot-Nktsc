import { describe, expect, it } from "vitest";
import { fileMeta, fileSavedReply, parsePinCommand, pickBoard, pinFromLine, pinIsForFile, pinSavedReply } from "../lib/pinoraLine";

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


describe("pinning a file from LINE", () => {
  it("reads the title, board and tags said with the pin", () => {
    expect(fileMeta(" คู่มือ LINE OA ฉบับใหม่ #lineoa #คู่มือใหม่", boards)).toEqual({
      title: "คู่มือ LINE OA ฉบับใหม่",
      tags: ["คู่มือใหม่"],
      boardId: "b3",
      boardName: "LINE OA และบอต",
    });
    expect(fileMeta("", boards)).toEqual({ title: null, tags: [], boardId: null, boardName: null });
    expect(fileMeta("#sop", boards)).toEqual({ title: null, tags: [], boardId: "b4", boardName: "คู่มือ / SOP" });
  });
  it("leaves a pin with its own link to be a link", () => {
    expect(pinIsForFile("#sop")).toBe(true);
    expect(pinIsForFile("ดูที่ https://x.example")).toBe(false);
  });
  it("says what file was kept", () => {
    expect(fileSavedReply({ title: "คู่มือ", size: 2048, boardName: null, tags: ["a"] }, "L")).toBe(
      "เก็บไฟล์เข้า Pinora แล้ว\nไฟล์: คู่มือ (2 KB)\nบอร์ด: ไม่ได้ใส่บอร์ด\nแท็ก: #a\nเปิดดู/แก้ไข: L"
    );
  });
});
