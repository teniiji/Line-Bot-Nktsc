import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { accountProblem, defaultLetterDate, makeLetters, rowAmounts } from "@/lib/deductionLetter";
import { deductionLettersDocx } from "@/lib/deductionLetterDocx";
import { listLetters, roundFiles } from "@/lib/deductionLetterStore";
import { describeDeductionPeriod } from "@/lib/deductionPeriod";

export const dynamic = "force-dynamic";

// GET — every letter with this round's amounts for its rows
// (lib/deductionLetter.ts rowAmounts), for staff to check and fill in.
export async function GET(_request: NextRequest, { params }: { params: { id: string } }) {
  const round = await prisma.deductionRound.findUnique({ where: { id: params.id } });
  if (!round) return NextResponse.json({ error: "ไม่พบรอบนี้" }, { status: 404 });
  const [letters, files] = await Promise.all([listLetters(), roundFiles(round.id)]);
  return NextResponse.json({
    round: { id: round.id, period: round.period, label: describeDeductionPeriod(round.period) || round.label },
    defaultLetterDate: defaultLetterDate(round.period),
    units: files.map((f) => f.unitName).sort((a, b) => a.localeCompare(b, "th")),
    // Every line of the round's สรุป pages, to choose a row's source from.
    lines: files
      .flatMap((f) =>
        f.summary.flatMap((l) => l.amounts.map((amount, col) => ({ unit: f.unitName, key: l.key, label: l.label, col, many: l.amounts.length > 1, amount })))
      )
      .sort((a, b) => a.unit.localeCompare(b.unit, "th")),
    letters: letters.map((l) => ({ ...l, accountProblem: accountProblem(l.account), amounts: rowAmounts(l, files) })),
  });
}

// POST — the letters as one Word file. body: { firstNumber, letterDate,
// payDay, signerName, signerTitle, letters: [{ id, amounts: number[] }] } in
// the order to print, with the amounts staff checked or typed.
export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const round = await prisma.deductionRound.findUnique({ where: { id: params.id } });
  if (!round) return NextResponse.json({ error: "ไม่พบรอบนี้" }, { status: 404 });
  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b || !Array.isArray(b.letters)) return NextResponse.json({ error: "ข้อมูลไม่ถูกต้อง" }, { status: 400 });

  const kept = new Map((await listLetters()).map((l) => [l.id, l]));
  const chosen: { recipient: string; body: string; account: string; rows: { label: string; amount: number }[] }[] = [];
  for (const item of b.letters as { id?: unknown; amounts?: unknown }[]) {
    const letter = typeof item?.id === "string" ? kept.get(item.id) : undefined;
    if (!letter) return NextResponse.json({ error: "หนังสือบางฉบับถูกลบไปแล้ว — โหลดหน้าใหม่" }, { status: 409 });
    const amounts = Array.isArray(item.amounts) ? item.amounts : [];
    if (amounts.length !== letter.rows.length || amounts.some((a) => typeof a !== "number")) {
      return NextResponse.json({ error: `${letter.recipient}: ใส่ยอดให้ครบทุกแถว` }, { status: 400 });
    }
    chosen.push({ recipient: letter.recipient, body: letter.body, account: letter.account, rows: letter.rows.map((r, i) => ({ label: r.label, amount: amounts[i] as number })) });
  }

  const made = makeLetters({
    period: round.period,
    firstNumber: Number(b.firstNumber),
    letterDate: String(b.letterDate ?? ""),
    payDay: Number(b.payDay),
    signerName: String(b.signerName ?? ""),
    signerTitle: String(b.signerTitle ?? ""),
    letters: chosen,
  });
  if (!made.ok) return NextResponse.json({ error: made.error }, { status: 400 });

  const docx = await deductionLettersDocx(made.letters);
  const name = `หนังสือขอความอนุเคราะห์หักเงิน_${round.period}.docx`;
  return new NextResponse(new Uint8Array(docx), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="letters_${round.period}.docx"; filename*=UTF-8''${encodeURIComponent(name)}`,
    },
  });
}
