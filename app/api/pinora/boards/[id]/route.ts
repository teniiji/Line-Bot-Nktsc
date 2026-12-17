import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { boardFields } from "@/lib/pinora";

export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  const f = boardFields(await request.json().catch(() => null));
  if ("error" in f) return NextResponse.json({ error: f.error }, { status: 400 });
  try {
    return NextResponse.json(await prisma.pinBoard.update({ where: { id: params.id }, data: f }));
  } catch {
    return NextResponse.json({ error: "ไม่พบบอร์ดนี้" }, { status: 404 });
  }
}

// The board goes; its items stay, under ทั้งหมด.
export async function DELETE(_request: NextRequest, { params }: { params: { id: string } }) {
  try {
    await prisma.pinBoard.delete({ where: { id: params.id } });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "ไม่พบบอร์ดนี้" }, { status: 404 });
  }
}
