import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { DEFAULT_BOARDS, boardFields } from "@/lib/pinora";

export const dynamic = "force-dynamic";

// The boards, in order, each with how many items it holds.
export async function GET() {
  const [boards, total] = await Promise.all([
    prisma.pinBoard.findMany({ orderBy: [{ position: "asc" }, { createdAt: "asc" }], include: { _count: { select: { items: true } } } }),
    prisma.pinItem.count(),
  ]);
  return NextResponse.json({
    boards: boards.map((b) => ({ id: b.id, name: b.name, color: b.color, position: b.position, count: b._count.items })),
    total,
  });
}

// A new board; or, with { defaults: true } on a shelf that has none, the
// boards the design starts with.
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  if (body?.defaults === true) {
    if ((await prisma.pinBoard.count()) > 0) return NextResponse.json({ error: "มีบอร์ดอยู่แล้ว" }, { status: 409 });
    await prisma.pinBoard.createMany({ data: DEFAULT_BOARDS.map((b, i) => ({ ...b, position: i })) });
    return NextResponse.json({ ok: true }, { status: 201 });
  }
  const f = boardFields(body);
  if ("error" in f) return NextResponse.json({ error: f.error }, { status: 400 });
  if (!f.name) return NextResponse.json({ error: "ต้องมีชื่อบอร์ด" }, { status: 400 });
  const last = await prisma.pinBoard.aggregate({ _max: { position: true } });
  const board = await prisma.pinBoard.create({
    data: { name: f.name, color: f.color ?? "teal", position: (last._max.position ?? -1) + 1 },
  });
  return NextResponse.json(board, { status: 201 });
}
