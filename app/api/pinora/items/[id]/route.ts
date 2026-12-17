import { NextRequest, NextResponse } from "next/server";
import { del } from "@vercel/blob";
import { prisma } from "@/lib/prisma";
import { itemFields, type PinKind } from "@/lib/pinora";
import { getItem } from "@/lib/pinoraStore";
import { LOCKED_ERROR, currentViewer } from "@/lib/pinoraAccess";

export const dynamic = "force-dynamic";

export async function GET(_request: NextRequest, { params }: { params: { id: string } }) {
  const item = await getItem(params.id);
  if (!item) return NextResponse.json({ error: "ไม่พบรายการนี้" }, { status: 404 });
  const { canOpen } = await currentViewer();
  if (item.memberData && !canOpen) return NextResponse.json({ error: LOCKED_ERROR }, { status: 403 });
  return NextResponse.json(item);
}

export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  const current = await prisma.pinItem.findUnique({ where: { id: params.id }, select: { kind: true, memberData: true } });
  if (!current) return NextResponse.json({ error: "ไม่พบรายการนี้" }, { status: 404 });
  const { canOpen } = await currentViewer();
  const f = itemFields(await request.json().catch(() => null), current.kind as PinKind);
  if ("error" in f) return NextResponse.json({ error: f.error }, { status: 400 });
  // Someone who may not open member data may still mark an item as holding
  // it, but may not touch one already marked — taking the mark off would
  // open it to them.
  if (current.memberData && !canOpen) return NextResponse.json({ error: LOCKED_ERROR }, { status: 403 });
  if (f.fields.boardId && !(await prisma.pinBoard.findUnique({ where: { id: f.fields.boardId }, select: { id: true } }))) {
    return NextResponse.json({ error: "ไม่พบบอร์ดนี้" }, { status: 404 });
  }
  await prisma.pinItem.update({ where: { id: params.id }, data: f.fields });
  if (f.fields.memberData && !canOpen) return NextResponse.json({ ok: true, locked: true });
  return NextResponse.json(await getItem(params.id));
}

export async function DELETE(_request: NextRequest, { params }: { params: { id: string } }) {
  const item = await prisma.pinItem.findUnique({ where: { id: params.id }, select: { memberData: true, fileKey: true } });
  if (!item) return NextResponse.json({ error: "ไม่พบรายการนี้" }, { status: 404 });
  const { canOpen } = await currentViewer();
  if (item.memberData && !canOpen) return NextResponse.json({ error: LOCKED_ERROR }, { status: 403 });
  await prisma.pinItem.delete({ where: { id: params.id } });
  // The stored file goes with its card. A file left behind is only space.
  if (item.fileKey && process.env.BLOB_READ_WRITE_TOKEN) {
    await del(item.fileKey).catch((err) => console.error("[pinora] blob delete failed", err));
  }
  return NextResponse.json({ ok: true });
}
