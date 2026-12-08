import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { STATEMENT_ACCOUNTS } from "@/lib/statementReconcile";
import { recordedFromLines } from "@/lib/statementFileMove";

export const dynamic = "force-dynamic";

// The transactions recorded from one upload's lines — what "บันทึกแล้ว N
// รายการ" counts, and what stands between the upload and deleting it. Listed
// so staff can see whose payments they are before deciding anything, rather
// than hunting for them on the รายการ tab by date and amount.
//
// ?account=413&sourceFile=<name>; leave sourceFile out for lines loaded
// before filenames were recorded.
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const account = params.get("account") ?? "";
  const sourceFile = params.get("sourceFile");
  if (!STATEMENT_ACCOUNTS[account]) {
    return NextResponse.json({ error: "ต้องระบุบัญชีของไฟล์" }, { status: 400 });
  }

  const lines = await prisma.statementLine.findMany({
    where: { account, sourceFile },
    select: { id: true, postedAt: true, amount: true, description: true },
  });
  const lineOf = new Map(lines.map((line) => [line.id, line]));
  const expenses = await prisma.expense.findMany({
    where: recordedFromLines(lines.map((line) => line.id)),
    select: {
      id: true,
      date: true,
      amount: true,
      category: true,
      description: true,
      memberNumber: true,
      memberFullName: true,
      statementLineId: true,
      splitFromLineId: true,
      asideFromLineId: true,
    },
  });

  const recordings = expenses
    .map((e) => {
      const lineId = e.statementLineId ?? e.splitFromLineId ?? e.asideFromLineId ?? "";
      const line = lineOf.get(lineId);
      return {
        id: e.id,
        lineId,
        // A share of a divided line is undone by undoing the whole split, not
        // by deleting one share, so the page offers that instead.
        kind: e.statementLineId ? "recorded" : e.splitFromLineId ? "split" : "aside",
        date: e.date.toISOString(),
        amount: e.amount,
        category: e.category,
        description: e.description,
        memberNumber: e.memberNumber,
        memberFullName: e.memberFullName,
        linePostedAt: line?.postedAt?.toISOString() ?? null,
        lineAmount: line?.amount ?? null,
        lineDescription: line?.description ?? null,
      };
    })
    .sort((a, b) => (a.linePostedAt ?? "").localeCompare(b.linePostedAt ?? "") || a.amount - b.amount);

  return NextResponse.json({ recordings });
}
