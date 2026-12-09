import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { memberNumberKey } from "@/lib/memberNumber";
import { outstandingAtClose } from "@/lib/carriedDebt";
import type { ShareDebtContract } from "@/lib/shareDebt";
import { guarantorsOf } from "@/lib/guarantorImport";
import { buildLetters, noticeProblems, periodOrder, shortMonthLabel, type NoticeInput } from "@/lib/defaultNotice";
import { lettersDocx } from "@/lib/defaultNoticeDocx";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const round2 = (n: number) => Math.round(n * 100) / 100;

// GET ?member=29830 — what the system knows for a member's default notice:
// the months they still owe (the open rounds' หักไม่ได้ and the carried debts
// of closed ones) and their loan contracts from the latest share-and-debt
// report. The contract numbers and dates as written on paper, and the
// guarantors, come from the main program and are filled in on the form.
// A contract's loan group from its prefix, for a contract only the main
// program's list knows: ฉฉ/ฉก/AT are ฉุกเฉิน in the report, พอ พิเศษ, the
// rest สามัญ.
function contractTypeOf(contractNo: string): ShareDebtContract["type"] {
  if (/^(ฉฉ|ฉก|AT)/i.test(contractNo)) return "emergency";
  if (/^พอ/.test(contractNo)) return "special";
  return "ordinary";
}

export async function GET(request: NextRequest) {
  const memberNumber = memberNumberKey(request.nextUrl.searchParams.get("member") ?? "");
  if (!memberNumber) return NextResponse.json({ error: "เลขสมาชิกไม่ถูกต้อง" }, { status: 400 });

  const openRounds = await prisma.statementRound.findMany({ where: { closedAt: null }, select: { id: true, period: true } });
  const openPeriod = new Map(openRounds.map((r) => [r.id, r.period]));
  const [roster, openMembers, carried, report] = await Promise.all([
    prisma.memberRoster.findUnique({ where: { memberNumber }, select: { memberName: true, unitName: true } }),
    prisma.statementMember.findMany({
      where: { memberNumber, roundId: { in: openRounds.map((r) => r.id) } },
      select: { roundId: true, deductionResult: true, status: true, amountDue: true, amountPaid: true },
    }),
    prisma.carriedDebt.findMany({
      where: { memberNumber, status: "unpaid" },
      select: { sourceRoundId: true, amount: true, amountPaid: true },
    }),
    prisma.shareDebtReport.findFirst({ orderBy: [{ asOf: "desc" }, { createdAt: "desc" }], select: { id: true, label: true, asOf: true } }),
  ]);

  const sourceRounds = carried.length
    ? await prisma.statementRound.findMany({
        where: { id: { in: carried.map((c) => c.sourceRoundId) } },
        select: { id: true, period: true },
      })
    : [];
  const periodOf = new Map(sourceRounds.map((r) => [r.id, r.period]));

  const months = [
    ...openMembers
      .map((m) => ({ period: openPeriod.get(m.roundId) ?? "", amount: outstandingAtClose(m), source: "round" as const }))
      .filter((m) => m.amount > 0),
    ...carried
      .map((c) => ({ period: periodOf.get(c.sourceRoundId) ?? "", amount: round2(c.amount - c.amountPaid), source: "carried" as const }))
      .filter((m) => m.amount > 0 && m.period),
  ]
    .sort((a, b) => periodOrder(a.period) - periodOrder(b.period))
    .map((m) => ({ ...m, label: shortMonthLabel(m.period) }));

  const entry = report
    ? await prisma.shareDebtEntry.findUnique({
        where: { reportId_memberNumber: { reportId: report.id, memberNumber } },
        select: { memberName: true, contracts: true, debt: true },
      })
    : null;

  // The main program's contract list (หนี้คงเหลือ.xlsx) gives each contract
  // its approval date and amount; for a member the report does not have,
  // it gives the contracts themselves.
  const reported = entry && Array.isArray(entry.contracts) ? (entry.contracts as unknown as ShareDebtContract[]) : [];
  const listed = await prisma.loanContract.findMany({
    where: reported.length
      ? { contractNo: { in: reported.flatMap((c) => (c.contractNo ? [c.contractNo] : [])) } }
      : { memberNumber, balance: { gt: 0 } },
    orderBy: { approvedAt: "asc" },
  });
  const contracts: ShareDebtContract[] = reported.length
    ? reported
    : listed.map((c) => ({
        type: contractTypeOf(c.contractNo),
        contractNo: c.contractNo,
        installment: null,
        payment: null,
        balance: c.balance ?? 0,
      }));
  const contractDetails = listed.map((c) => ({
    contractNo: c.contractNo,
    approvedAt: c.approvedAt?.toISOString().slice(0, 10) ?? null,
    approvedAmount: c.approvedAmount,
    balance: c.balance,
  }));
  const contractImport = await prisma.contractImport.findFirst({
    orderBy: { createdAt: "desc" },
    select: { fileName: true, createdAt: true },
  });

  // Their guarantors, from the main program's list (คนค้ำประกันสัญญา.xlsx).
  const contractNos = contracts.flatMap((c) => (c.contractNo ? [c.contractNo] : []));
  const [guarantorRows, guarantorImport] = await Promise.all([
    contractNos.length ? prisma.loanGuarantor.findMany({ where: { contractNo: { in: contractNos } } }) : [],
    prisma.guarantorImport.findFirst({ orderBy: { createdAt: "desc" }, select: { fileName: true, createdAt: true } }),
  ]);
  const { guarantors, shareSecured } = guarantorsOf(memberNumber, contractNos, guarantorRows);

  return NextResponse.json({
    memberNumber,
    name: roster?.memberName ?? entry?.memberName ?? null,
    unitName: roster?.unitName ?? null,
    report: report ? { label: report.label, asOf: report.asOf } : null,
    // As the report stored them (lib/shareDebt.ts checked them on import).
    contracts,
    contractDetails,
    contractImport,
    // The report had no line for this member: the contracts and balances are
    // the contract list's.
    contractsFromList: !reported.length && contracts.length > 0,
    months,
    guarantors,
    shareSecured,
    guarantorImport,
  });
}

// POST — the form's contents (NoticeInput); returns the letters as one Word
// file: the borrower's, then one per group of guarantors.
export async function POST(request: NextRequest) {
  const input = (await request.json().catch(() => null)) as NoticeInput | null;
  if (!input || !Array.isArray(input.contracts) || !Array.isArray(input.months) || !Array.isArray(input.guarantors)) {
    return NextResponse.json({ error: "ข้อมูลไม่ครบ" }, { status: 400 });
  }
  const problems = noticeProblems(input);
  if (problems.length) return NextResponse.json({ error: problems.join(" · ") }, { status: 400 });

  const docx = await lettersDocx(buildLetters(input));
  const name = `แจ้งผิดนัด_${input.memberNumber}_${input.borrowerName}`.replace(/[\\/:*?"<>|]+/g, " ").trim();
  return new NextResponse(new Uint8Array(docx), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="default-notice.docx"; filename*=UTF-8''${encodeURIComponent(name)}.docx`,
    },
  });
}
