import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

// The group chats the bot is in, and which one takes "pin …" for Pinora.
export async function GET() {
  const groups = await prisma.lineGroup.findMany({
    where: { leftAt: null, kind: "group" },
    orderBy: { lastSeenAt: "desc" },
    select: { id: true, name: true, note: true, pinora: true },
  });
  return NextResponse.json({ groups, current: groups.find((g) => g.pinora)?.id ?? null });
}

// { id } makes that group the Pinora group — the only one; { id: null } turns
// pin off everywhere.
export async function PUT(request: NextRequest) {
  const b = (await request.json().catch(() => null)) as { id?: unknown } | null;
  const id = typeof b?.id === "string" && b.id ? b.id : null;
  if (id) {
    const g = await prisma.lineGroup.findUnique({ where: { id }, select: { kind: true, leftAt: true } });
    if (!g || g.kind !== "group" || g.leftAt) return NextResponse.json({ error: "ไม่พบกลุ่มนี้ หรือบอตไม่อยู่ในกลุ่มแล้ว" }, { status: 404 });
  }
  await prisma.$transaction([
    prisma.lineGroup.updateMany({ where: { pinora: true, ...(id ? { NOT: { id } } : {}) }, data: { pinora: false } }),
    ...(id ? [prisma.lineGroup.update({ where: { id }, data: { pinora: true } })] : []),
  ]);
  return NextResponse.json({ ok: true, current: id });
}
