import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { itemFields, type PinKind } from "@/lib/pinora";
import { getItem } from "@/lib/pinoraStore";

export const dynamic = "force-dynamic";

export async function GET(_request: NextRequest, { params }: { params: { id: string } }) {
  const item = await getItem(params.id);
  if (!item) return NextResponse.json({ error: "ไม่พบรายการนี้" }, { status: 404 });
  return NextResponse.json(item);
}

export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  const current = await prisma.pinItem.findUnique({ where: { id: params.id }, select: { kind: true } });
  if (!current) return NextResponse.json({ error: "ไม่พบรายการนี้" }, { status: 404 });
  const f = itemFields(await request.json().catch(() => null), current.kind as PinKind);
  if ("error" in f) return NextResponse.json({ error: f.error }, { status: 400 });
  if (f.fields.boardId && !(await prisma.pinBoard.findUnique({ where: { id: f.fields.boardId }, select: { id: true } }))) {
    return NextResponse.json({ error: "ไม่พบบอร์ดนี้" }, { status: 404 });
  }
  await prisma.pinItem.update({ where: { id: params.id }, data: f.fields });
  return NextResponse.json(await getItem(params.id));
}

export async function DELETE(_request: NextRequest, { params }: { params: { id: string } }) {
  try {
    await prisma.pinItem.delete({ where: { id: params.id } });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "ไม่พบรายการนี้" }, { status: 404 });
  }
}
