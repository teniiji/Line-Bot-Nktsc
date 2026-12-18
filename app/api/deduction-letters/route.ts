import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkLetterInput } from "@/lib/deductionLetter";
import { listLetters } from "@/lib/deductionLetterStore";

export const dynamic = "force-dynamic";

// The หนังสือขอความอนุเคราะห์หักเงิน kept for every month (lib/deductionLetter.ts).
export async function GET() {
  return NextResponse.json({ data: await listLetters() });
}

// A letter added by hand, at the end. body: { recipient, body, account, rows }
export async function POST(request: NextRequest) {
  const checked = checkLetterInput(await request.json().catch(() => null));
  if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 });
  const last = await prisma.deductionLetter.aggregate({ _max: { position: true } });
  const letter = await prisma.deductionLetter.create({
    data: { ...checked.letter, position: (last._max.position ?? 0) + 1 },
  });
  return NextResponse.json(letter, { status: 201 });
}
