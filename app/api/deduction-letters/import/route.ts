import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { guessSources, type ImportedRow } from "@/lib/deductionLetter";
import { roundFiles } from "@/lib/deductionLetterStore";

export const dynamic = "force-dynamic";

const MAX_LETTERS = 500;
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

// Last month's letters, as the browser read them from the Word file staff
// kept by hand (lib/deductionLetterImport.ts), replacing the letters kept
// here. With the round of that same month, each row is matched to the unit
// whose file — or line of a file's สรุป page — it was made from, by amount
// (guessSources); a row that cannot be
// is left for staff to choose. body: { letters: ImportedLetter[], roundId? }
export async function POST(request: NextRequest) {
  const b = (await request.json().catch(() => null)) as { letters?: unknown; roundId?: unknown } | null;
  if (!b || !Array.isArray(b.letters) || b.letters.length === 0) {
    return NextResponse.json({ error: "ไม่พบหนังสือในไฟล์" }, { status: 400 });
  }
  if (b.letters.length > MAX_LETTERS) return NextResponse.json({ error: "หนังสือมากเกินไป" }, { status: 400 });

  const letters = (b.letters as Record<string, unknown>[]).map((l) => ({
    recipient: text(l?.recipient, 300),
    body: text(l?.body, 3000),
    account: text(l?.account, 100),
    rows: (Array.isArray(l?.rows) ? (l.rows as Record<string, unknown>[]) : [])
      .slice(0, 20)
      .map((r): ImportedRow => ({
        label: text(r?.label, 100),
        amount: typeof r?.amount === "number" && Number.isFinite(r.amount) ? r.amount : null,
      })),
  }));
  const bad = letters.findIndex((l) => !l.recipient || !l.body || l.rows.length === 0);
  if (bad >= 0) return NextResponse.json({ error: `หนังสือฉบับที่ ${bad + 1} อ่านไม่ครบ (เรียน / ข้อความ / ตาราง)` }, { status: 400 });

  const files = typeof b.roundId === "string" && b.roundId ? await roundFiles(b.roundId) : [];
  const taken = new Set<string>();
  let matched = 0;
  let rowCount = 0;
  const data = letters.map((l, i) => {
    const sources = guessSources(l.rows, files, taken);
    rowCount += l.rows.length;
    matched += sources.filter((s) => s.units.length + s.lines.length > 0).length;
    return {
      position: i + 1,
      recipient: l.recipient,
      body: l.body,
      account: l.account || "413-1-00127-6",
      rows: l.rows.map((r, j) => ({ label: r.label, units: sources[j]?.units ?? [], lines: sources[j]?.lines ?? [] })),
    };
  });

  await prisma.$transaction([prisma.deductionLetter.deleteMany({}), prisma.deductionLetter.createMany({ data })]);
  return NextResponse.json({ letters: data.length, rows: rowCount, matched });
}
