import { describe, expect, it } from "vitest";
import { MEMBER_LIST_REFUSAL, canOpenMemberData, checkFile, checkFileName, humanSize, storageName } from "../lib/pinoraFiles";

const bytes = (...xs: (number | string)[]) =>
  Uint8Array.from(xs.flatMap((x) => (typeof x === "string" ? [...x].map((c) => c.charCodeAt(0)) : [x])));
const zipWith = (inner: string) => bytes(0x50, 0x4b, 0x03, 0x04, 0, 0, "[Content_Types].xml", 0, inner, 0);

describe("checkFileName", () => {
  it("refuses every member-list format by name", () => {
    for (const n of ["รายการหัก เขต1.xlsx", "a.XLS", "x.csv", "y.ods", "z.xlsm"]) {
      expect(checkFileName(n)).toEqual({ ok: false, error: MEMBER_LIST_REFUSAL });
    }
  });
  it("refuses what it does not know", () => {
    expect(checkFileName("a.zip").ok).toBe(false);
    expect(checkFileName("noext").ok).toBe(false);
  });
  it("keeps documents and pictures", () => {
    expect(checkFileName("คู่มือ.PDF")).toEqual({ ok: true, ext: "pdf", contentType: "application/pdf" });
  });
});

describe("checkFile", () => {
  it("passes a file whose bytes match its name", () => {
    expect(checkFile("a.pdf", bytes("%PDF-1.7"), 100).ok).toBe(true);
    expect(checkFile("a.png", bytes(0x89, 0x50, 0x4e, 0x47, 1), 100).ok).toBe(true);
    expect(checkFile("a.jpg", bytes(0xff, 0xd8, 0xff, 0xe0), 100).ok).toBe(true);
    expect(checkFile("a.webp", bytes("RIFF", 0, 0, 0, 0, "WEBP"), 100).ok).toBe(true);
    expect(checkFile("a.docx", zipWith("word/document.xml"), 100).ok).toBe(true);
    expect(checkFile("note.txt", bytes("สวัสดี"), 100).ok).toBe(true);
  });
  it("refuses a file whose bytes are something else", () => {
    expect(checkFile("a.pdf", bytes(0x89, 0x50, 0x4e, 0x47), 100)).toEqual({ ok: false, error: "เนื้อไฟล์ไม่ใช่ .pdf ตามชื่อ" });
    expect(checkFile("a.txt", bytes("a", 0, "b"), 100).ok).toBe(false);
  });
  it("refuses a workbook renamed .docx", () => {
    expect(checkFile("a.docx", zipWith("xl/workbook.xml"), 100)).toEqual({ ok: false, error: MEMBER_LIST_REFUSAL });
  });
  it("refuses empty and oversize files", () => {
    expect(checkFile("a.pdf", new Uint8Array(), 100)).toEqual({ ok: false, error: "ไฟล์ว่าง" });
    const big = new Uint8Array(5 * 1024 * 1024);
    big.set(bytes("%PDF"));
    expect(checkFile("a.pdf", big, 4 * 1024 * 1024)).toEqual({ ok: false, error: "ไฟล์ใหญ่เกิน 4 MB" });
  });
});

it("storageName keeps Thai, drops path characters", () => {
  expect(storageName("../คู่มือ LINE OA (v2).pdf")).toBe("คู่มือ-LINE-OA-v2.pdf");
  expect(storageName("///.pdf")).toBe("file.pdf");
});

it("humanSize", () => {
  expect(humanSize(500)).toBe("500 B");
  expect(humanSize(2048)).toBe("2 KB");
  expect(humanSize(3.5 * 1024 * 1024)).toBe("3.5 MB");
});

describe("canOpenMemberData", () => {
  it("lets admins and staff given the right open it, never the shared account", () => {
    expect(canOpenMemberData({ kind: "staff", role: "admin", memberData: false })).toBe(true);
    expect(canOpenMemberData({ kind: "staff", role: "staff", memberData: true })).toBe(true);
    expect(canOpenMemberData({ kind: "staff", role: "staff", memberData: false })).toBe(false);
    expect(canOpenMemberData({ kind: "shared", role: "admin", memberData: true })).toBe(false);
    expect(canOpenMemberData(null)).toBe(false);
  });
});
