import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { cleanTags } from "@/lib/pinora";
import { MAX_WEB_FILE } from "@/lib/pinoraFiles";
import { storePinFile } from "@/lib/pinoraFileStore";
import { currentViewer } from "@/lib/pinoraAccess";

export const runtime = "nodejs";

// A file from the dashboard: multipart with file, boardId?, title?, tags?
// (space-separated) and noMemberData=1 — the member of staff saying the file
// holds no member data, which the page asks for before sending it.
export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !(file instanceof File)) return NextResponse.json({ error: "ไม่พบไฟล์ที่ส่งมา" }, { status: 400 });
  if (form.get("noMemberData") !== "1") {
    return NextResponse.json({ error: "ต้องยืนยันก่อนว่าไฟล์นี้ไม่มีข้อมูลสมาชิก" }, { status: 400 });
  }
  const boardId = String(form.get("boardId") ?? "") || null;
  if (boardId && !(await prisma.pinBoard.findUnique({ where: { id: boardId }, select: { id: true } }))) {
    return NextResponse.json({ error: "ไม่พบบอร์ดนี้" }, { status: 404 });
  }
  const { actor } = await currentViewer();
  const result = await storePinFile({
    bytes: new Uint8Array(await file.arrayBuffer()),
    name: file.name,
    max: MAX_WEB_FILE,
    title: String(form.get("title") ?? ""),
    boardId,
    tags: cleanTags(String(form.get("tags") ?? "").split(/[\s,]+/).filter(Boolean)),
    createdById: actor?.id ?? null,
    createdByName: actor?.name ?? null,
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json(result, { status: 201 });
}
