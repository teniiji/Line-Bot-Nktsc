import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkLetterInput } from "@/lib/deductionLetter";

export const dynamic = "force-dynamic";

// Editing one letter: who it is to, its paragraph, account and rows.
export async function PUT(request: NextRequest, { params }: { params: { id: string } }) {
  const checked = checkLetterInput(await request.json().catch(() => null));
  if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 });
  try {
    return NextResponse.json(await prisma.deductionLetter.update({ where: { id: params.id }, data: checked.letter }));
  } catch {
    return NextResponse.json({ error: "ไม่พบหนังสือฉบับนี้" }, { status: 404 });
  }
}

export async function DELETE(_request: NextRequest, { params }: { params: { id: string } }) {
  try {
    await prisma.deductionLetter.delete({ where: { id: params.id } });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "ไม่พบหนังสือฉบับนี้" }, { status: 404 });
  }
}
