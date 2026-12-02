import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { matchSlipHints } from "@/lib/statementSlipHints";
import { countedElsewhere } from "@/lib/roundDoubleCount";
import { isStandIn, pairStandIns } from "@/lib/bridgeDedupe";
import { recordedOwnersForAccounts } from "@/lib/roundRecordings";
import { splitByBinding } from "@/lib/boundTransfers";
import { LINE_FINGERPRINT_PREFIX, ROUND_CLOSED_ERROR, countedAmount } from "@/lib/carriedDebt";
import { splitOriginsFor } from "@/lib/lineSplitStore";
import { isSetAsidePiece } from "@/lib/transferSetAside";
import { DEDUCTION_CATEGORY } from "@/lib/statementSlipHints";
import { memberNumberKey } from "@/lib/memberNumber";
import { periodOfDate } from "@/lib/deductionPeriod";
import { otherMonthRecordings, unbridgedRecordings } from "@/lib/unbridgedRecordings";
import { splitSharesOutside } from "@/lib/splitSharesOutside";
import { splitFingerprint } from "@/lib/unitPayer";
import { isUnitRemittance, unitRemittanceByMember } from "@/lib/unitRemittance";
import { summarizeStatementFiles } from "@/lib/roundStatementFiles";
import { transferOrigins, type Person } from "@/lib/transferOrigin";
import { createServerTimer } from "@/lib/serverTiming";

export const dynamic = "force-dynamic";

// Above this, the stage breakdown is also written to the Vercel log so a slow
// open can be looked at afterwards, not only by whoever had DevTools open.
const SLOW_LOG_MS = 2000;

export async function GET(
  _request: NextRequest,
  { params }: { params: { id: string } }
) {
  // Where the time goes on this route — see lib/serverTiming.ts. Read it in
  // DevTools › Network › Timing; opens slower than SLOW_LOG_MS also log it.
  const timer = createServerTimer();
  const round = await prisma.statementRound.findUnique({ where: { id: params.id } });
  timer.mark("round");
  if (!round) {
    return NextResponse.json({ error: "ไม่พบรอบนี้" }, { status: 404 });
  }

  const [members, transfers] = await Promise.all([
    prisma.statementMember.findMany({
      where: { roundId: round.id },
      orderBy: [{ unitName: "asc" }, { memberNumber: "asc" }],
    }),
    // Every transfer, not just the unmatched ones: staff need to reach an
    // individual payment to say "this was ซื้อหุ้น, not a deduction", and the
    // dangerous case is precisely one that did match a member.
    prisma.statementTransfer.findMany({
      where: { roundId: round.id },
      orderBy: { transferredAt: "desc" },
    }),
  ]);

  timer.mark("members_transfers");

  // A line whose whole amount went to a carried debt has been placed, just
  // not in this round — it is no longer anyone's work here.
  const unmatchedRows = transfers.filter(
    (t) => !t.memberNumber && !t.excludedReason && countedAmount(t) > 0.01
  );

  // Whether the daily page has already been told whose these are. Staff ring
  // round and record the payment there; the round has no way to hear about it
  // and goes on listing the account as unknown — see lib/recordedOwners.ts.
  const unknownAccounts = [...new Set(unmatchedRows.map((t) => t.accountNumber))];
  const recordedOwners = await recordedOwnersForAccounts(unknownAccounts);

  // Which of these accounts staff have already bound to a member. A binding
  // to somebody on this round's list would have matched the transfer, so
  // every one found here names a member the round has no row for — see
  // lib/boundTransfers.ts for why they must not stay under "ไม่พบเจ้าของ".
  const bindings = unknownAccounts.length
    ? await prisma.memberBankAccount.findMany({
        where: { accountNumber: { in: unknownAccounts } },
        select: { accountNumber: true, memberNumber: true, memberName: true },
      })
    : [];
  // A bound member number that is in no list at all is the shape of a typo,
  // and stays on the list of work rather than being taken as knowledge.
  const boundRoster = bindings.length
    ? await prisma.memberRoster.findMany({
        where: { memberNumber: { in: [...new Set(bindings.map((b) => b.memberNumber))] } },
        select: { memberNumber: true },
      })
    : [];
  timer.mark("owners_bindings");
  const inRoster = new Set(boundRoster.map((m) => m.memberNumber));
  const onRoundNumbers = new Set(members.map((m) => m.memberNumber));

  const { unknown, outsideRound } = splitByBinding(
    unmatchedRows.map((t) => ({
      ...t,
      recordedAs: recordedOwners.get(t.accountNumber) ?? null,
    })),
    new Map(
      bindings.map((row) => [
        row.accountNumber,
        {
          memberNumber: row.memberNumber,
          memberName: row.memberName,
          inRoster: inRoster.has(row.memberNumber) || onRoundNumbers.has(row.memberNumber),
        },
      ])
    )
  );
  const unmatched = unknown;

  // Every account the cooperative knows a member by: the one this round's
  // sheet gives, and every one the directory holds for them. A member with
  // no account number of their own is not necessarily somebody nobody has an
  // account for — where the directory knows more than one, the fill refuses
  // to choose (lib/accountHistory.ts) and the column stays blank. And one
  // whose sheet does give an account may well pay from another; staff asked
  // to see everyone with more than one, not only the blanks.
  //
  // Chunked, because a round seeded from the รายการหัก runs to thousands of
  // members.
  const allNumbers = members.map((m) => m.memberNumber);
  const CHUNK = 1000;
  const directoryOf = new Map<string, string[]>();
  for (let i = 0; i < allNumbers.length; i += CHUNK) {
    const found = await prisma.memberBankAccount.findMany({
      where: { memberNumber: { in: allNumbers.slice(i, i + CHUNK) } },
      select: { memberNumber: true, accountNumber: true },
    });
    for (const entry of found) {
      directoryOf.set(entry.memberNumber, [
        ...(directoryOf.get(entry.memberNumber) ?? []),
        entry.accountNumber,
      ]);
    }
  }
  timer.mark("account_directory");
  // What units passed on for each member, to set beside their deduction
  // result (lib/unitRemittance.ts).
  const remittedFor = unitRemittanceByMember(transfers);
  const membersWithAccounts = members.map((member) => ({
    ...member,
    unitRemittance: remittedFor.get(member.memberNumber) ?? 0,
    knownAccounts: [
      ...new Set([
        ...(member.accountNumber ? [member.accountNumber] : []),
        ...(directoryOf.get(member.memberNumber) ?? []),
      ]),
    ].sort(),
  }));

  // Still-owing first, then overpaid, then settled: a round runs to hundreds
  // of members and the ones staff opened this tab to chase should not be
  // below a screenful of people who already paid. Sorted here rather than in
  // the query because the ordering is by meaning, not alphabetical — "unpaid"
  // sorts last as a string.
  const STATUS_ORDER: Record<string, number> = { unpaid: 0, overpaid: 1, paid: 2 };
  membersWithAccounts.sort(
    (a, b) => (STATUS_ORDER[a.status] ?? 0) - (STATUS_ORDER[b.status] ?? 0)
  );

  const totals = members.reduce(
    (acc, m) => {
      acc.due += m.amountDue;
      acc.paid += m.amountPaid;
      return acc;
    },
    { due: 0, paid: 0 }
  );

  // Which statements this round was built from. Uploads accumulate, so
  // without this the only sign a file had been loaded was the totals moving,
  // and staff had no way to tell whether they had already dropped in the
  // second half of the month. Cash entries excluded: "account: cash" was
  // never a file, and belongs beside the transfers it sits among (see the
  // 💵 tag on the row itself), not in a list of Statement uploads.
  const loaded = summarizeStatementFiles(transfers);

  // Which of these transfers look like they were for something other than a
  // deduction, judged against the slips members filed through the bot.
  const memberNumbers = [...new Set(transfers.map((t) => t.memberNumber).filter(Boolean))] as string[];
  const slips =
    memberNumbers.length > 0
      ? await prisma.expense.findMany({
          where: { memberNumber: { in: memberNumbers } },
          select: { memberNumber: true, amount: true, date: true, category: true },
        })
      : [];
  timer.mark("slips");
  const hints = matchSlipHints(
    transfers.map((t) => ({
      id: t.id,
      memberNumber: t.memberNumber,
      amount: t.amount,
      transferredAt: t.transferredAt,
    })),
    slips.map((s) => ({
      memberNumber: s.memberNumber as string,
      amount: s.amount,
      date: s.date,
      category: s.category,
    }))
  );

  // The same bank line counting in another round as well. Loading one export
  // into two rounds is the obvious thing to do — September's file into August
  // for the late payers and into September for the current month — and it
  // marks everyone who paid once as having settled both. See
  // lib/roundDoubleCount.ts.
  const counts = (t: { memberNumber: string | null; excludedReason: string | null }) =>
    t.memberNumber !== null && t.excludedReason === null;
  const twins = await prisma.statementTransfer.findMany({
    where: {
      fingerprint: { in: transfers.map((t) => t.fingerprint) },
      roundId: { not: round.id },
    },
    select: { fingerprint: true, roundId: true, memberNumber: true, excludedReason: true },
  });
  const otherRounds = twins.length
    ? await prisma.statementRound.findMany({
        where: { id: { in: [...new Set(twins.map((t) => t.roundId))] } },
        select: { id: true, label: true },
      })
    : [];
  timer.mark("twins");
  const labelByRound = new Map(otherRounds.map((r) => [r.id, r.label]));
  const doubles = countedElsewhere(
    transfers.map((t) => ({ id: t.id, fingerprint: t.fingerprint, counts: counts(t) })),
    twins.map((t) => ({
      fingerprint: t.fingerprint,
      label: labelByRound.get(t.roundId) ?? t.roundId,
      counts: counts(t),
    }))
  );

  // The same payment under two fingerprints: a daily line staff counted in
  // one round (a "line:" stand-in) and the bank's own row for it uploaded into
  // another. New uploads set their copy aside (setAsideCountedInOtherRound);
  // this says so for any that came in before that, either way round.
  const crossSelect = {
    id: true,
    fingerprint: true,
    accountNumber: true,
    amount: true,
    transferredAt: true,
    memberNumber: true,
    manualMemberNumber: true,
    roundId: true,
  } as const;
  const myReal = transfers.filter((t) => counts(t) && !t.fingerprint.startsWith("line:") && t.accountNumber);
  const myStandIns = transfers.filter((t) => counts(t) && isStandIn(t.fingerprint) && t.accountNumber);
  const [standInsElsewhere, realElsewhere] = await Promise.all([
    myReal.length
      ? prisma.statementTransfer.findMany({
          where: {
            roundId: { not: round.id },
            manualMemberNumber: true,
            excludedReason: null,
            memberNumber: { not: null },
            fingerprint: { startsWith: "line:" },
            accountNumber: { in: [...new Set(myReal.map((t) => t.accountNumber))] },
          },
          select: crossSelect,
        })
      : Promise.resolve([]),
    myStandIns.length
      ? prisma.statementTransfer.findMany({
          where: {
            roundId: { not: round.id },
            excludedReason: null,
            memberNumber: { not: null },
            NOT: { fingerprint: { startsWith: "line:" } },
            accountNumber: { in: [...new Set(myStandIns.map((t) => t.accountNumber))] },
          },
          select: crossSelect,
        })
      : Promise.resolve([]),
  ]);
  timer.mark("cross_round");
  const crossPairs = [
    ...pairStandIns(standInsElsewhere, myReal).map(({ bridge, real }) => ({ id: real.id, roundId: bridge.roundId })),
    ...pairStandIns(myStandIns, realElsewhere).map(({ bridge, real }) => ({ id: bridge.id, roundId: real.roundId })),
  ];
  if (crossPairs.length) {
    const crossLabels = new Map(
      (
        await prisma.statementRound.findMany({
          where: { id: { in: [...new Set(crossPairs.map((p) => p.roundId))] } },
          select: { id: true, label: true },
        })
      ).map((r) => [r.id, r.label])
    );
    for (const { id, roundId } of crossPairs) {
      const label = crossLabels.get(roundId) ?? roundId;
      const have = doubles.get(id) ?? [];
      if (!have.includes(label)) doubles.set(id, [...have, label]);
    }
  }

  // Which unit a share came from, on rows that are only part of a bank line.
  const origins = await splitOriginsFor(round.id, transfers);
  timer.mark("split_origins");

  // Who a hand-placed transfer came from (lib/transferOrigin.ts): the account
  // holder, by this round's own list first and the directory second.
  const nameOnRound = new Map(members.map((m) => [memberNumberKey(m.memberNumber) ?? m.memberNumber, m.name]));
  const ownerOnRound = new Map<string, string>();
  for (const m of members) if (m.accountNumber && !ownerOnRound.has(m.accountNumber)) ownerOnRound.set(m.accountNumber, m.memberNumber);
  const handPlaced = transfers.filter((t) => t.manualMemberNumber);
  const lookupAccounts = [...new Set(handPlaced.map((t) => t.accountNumber).filter((a) => a && !ownerOnRound.has(a)))];
  const directory = lookupAccounts.length
    ? await prisma.memberBankAccount.findMany({
        where: { accountNumber: { in: lookupAccounts } },
        select: { accountNumber: true, memberNumber: true, memberName: true },
      })
    : [];
  const ownerInDirectory = new Map(directory.map((d) => [d.accountNumber, d]));
  const involved = new Set<string>();
  for (const t of handPlaced) if (t.memberNumber) involved.add(t.memberNumber);
  for (const d of directory) involved.add(d.memberNumber);
  const rosterNames = involved.size
    ? await prisma.memberRoster.findMany({
        where: { memberNumber: { in: [...involved].filter((n) => !nameOnRound.has(memberNumberKey(n) ?? n)) } },
        select: { memberNumber: true, memberName: true },
      })
    : [];
  timer.mark("names");
  const rosterName = new Map(rosterNames.map((r) => [memberNumberKey(r.memberNumber) ?? r.memberNumber, r.memberName]));
  const personOf = (memberNumber: string, fallbackName: string | null = null): Person => {
    const key = memberNumberKey(memberNumber) ?? memberNumber;
    return { memberNumber, name: nameOnRound.get(key) ?? rosterName.get(key) ?? fallbackName };
  };
  const transferOriginOf = transferOrigins(
    transfers.map((t) => ({
      id: t.id,
      fingerprint: t.fingerprint,
      memberNumber: t.memberNumber,
      accountNumber: t.accountNumber,
      amount: t.amount,
      manualMemberNumber: t.manualMemberNumber,
    })),
    (accountNumber) => {
      const onRound = ownerOnRound.get(accountNumber);
      if (onRound) return personOf(onRound);
      const found = ownerInDirectory.get(accountNumber);
      return found ? personOf(found.memberNumber, found.memberName) : null;
    },
    (memberNumber) => personOf(memberNumber)
  );

  // The daily-page line behind each row recorded from it whole, for moving a
  // recording made for the wrong member (lib/lineReassignStore.ts).
  const recordedRows = transfers.filter(
    (t) => t.fingerprint.startsWith("line:") && !t.fingerprint.includes("::") && !t.fingerprint.includes("#")
  );
  const wholeLines = recordedRows.length
    ? await prisma.statementLine.findMany({
        where: { fingerprint: { in: recordedRows.map((t) => t.fingerprint.slice("line:".length)) } },
        select: { id: true, account: true, fingerprint: true },
      })
    : [];
  timer.mark("whole_lines");
  const recordedLineOf = new Map(wholeLines.map((l) => [`${l.account}|line:${l.fingerprint}`, l.id]));

  const withHints = transfers.map((t) => ({
    id: t.id,
    memberNumber: t.memberNumber,
    accountNumber: t.accountNumber,
    amount: t.amount,
    transferredAt: t.transferredAt,
    branch: t.branch,
    description: t.description,
    excludedReason: t.excludedReason,
    reasonSource: t.reasonSource,
    manualMemberNumber: t.manualMemberNumber,
    carriedAmount: t.carriedAmount,
    slipHint: hints.get(t.id) ?? null,
    // Empty on all but the few lines being counted more than once.
    alsoCountedIn: doubles.get(t.id) ?? [],
    splitFrom: origins.get(t.id) ?? null,
    // The part staff cut out of another row ("ตัดยอดออก"), which can be put back.
    setAside: isSetAsidePiece(t.fingerprint),
    unitRemittance: isUnitRemittance(t),
    recordedLineId: recordedLineOf.get(`${t.account}|${t.fingerprint}`) ?? null,
    origin: transferOriginOf.get(t.id) ?? null,
  }));

  const excluded = withHints.filter((t) => t.excludedReason);

  // Money filed on the เงินเข้าประจำวัน page as this month's deduction that the
  // round never took in — see lib/unbridgedRecordings.ts. Shown, not counted.
  const roundNumberByKey = new Map<string, string>();
  for (const m of members) {
    const key = memberNumberKey(m.memberNumber);
    if (key) roundNumberByKey.set(key, m.memberNumber);
  }
  const memberKeys = [...roundNumberByKey.keys()];
  const recordings: { id: string; memberNumber: string | null; amount: number; createdAt: Date; statementLineId: string | null }[] = [];
  for (let i = 0; i < memberKeys.length; i += CHUNK) {
    recordings.push(
      ...(await prisma.expense.findMany({
        where: {
          category: DEDUCTION_CATEGORY,
          statementLineId: { not: null },
          memberNumber: { in: memberKeys.slice(i, i + CHUNK) },
        },
        select: { id: true, memberNumber: true, amount: true, createdAt: true, statementLineId: true },
      }))
    );
  }
  const recordedLines = recordings.length
    ? await prisma.statementLine.findMany({
        where: { id: { in: recordings.map((r) => r.statementLineId as string) } },
        select: { id: true, postedAt: true, fingerprint: true, senderAccount: true },
      })
    : [];
  const lineById = new Map(recordedLines.map((l) => [l.id, l]));
  // What of each line already pays a carried debt from the daily page — the
  // usual answer for a member already settled here who still owes an
  // earlier month (31132: ⚠️ ค้างข้ามเดือน ฿700 beside a ✅ หักได้ครบ row).
  const carriedOfLine = new Map<string, number>();
  if (recordedLines.length) {
    const payments = await prisma.carriedDebtPayment.groupBy({
      by: ["fingerprint"],
      where: {
        roundId: null,
        fingerprint: { in: recordedLines.map((l) => `${LINE_FINGERPRINT_PREFIX}${l.fingerprint}`) },
      },
      _sum: { amount: true },
    });
    for (const p of payments) {
      if (p.fingerprint) carriedOfLine.set(p.fingerprint, p._sum.amount ?? 0);
    }
  }
  timer.mark("recordings");
  const recordingRows = recordings.flatMap((r) => {
    const line = lineById.get(r.statementLineId as string);
    const memberNumber = roundNumberByKey.get(memberNumberKey(r.memberNumber) ?? "");
    if (!line || !memberNumber) return [];
    return [
      {
        expenseId: r.id,
        memberNumber,
        amount: r.amount,
        postedAt: line.postedAt,
        createdAt: r.createdAt,
        lineFingerprint: line.fingerprint,
        senderAccount: line.senderAccount,
        lineId: line.id,
        carried: carriedOfLine.get(`${LINE_FINGERPRINT_PREFIX}${line.fingerprint}`) ?? 0,
        // The same month rule the record route bridges by: a payment belongs
        // to the round whose period its own bank date falls in.
        period: periodOfDate(line.postedAt ?? r.createdAt),
      },
    ];
  });
  const roundTransferRefs = transfers.map((t) => ({
    fingerprint: t.fingerprint,
    accountNumber: t.accountNumber,
    amount: t.amount,
    transferredAt: t.transferredAt,
  }));
  const sameMonth = unbridgedRecordings(
    recordingRows.filter((r) => r.period === round.period),
    roundTransferRefs
  );
  // Paid in another month: listed with the round that counts it, if any —
  // unless that is this round, where it already shows as a transfer.
  const notHere = new Set(
    unbridgedRecordings(
      recordingRows.filter((r) => r.period !== round.period),
      roundTransferRefs
    ).map((r) => r.lineId)
  );
  const otherRows = recordingRows.filter((r) => r.period !== round.period && notHere.has(r.lineId));
  const otherSenders = [...new Set(otherRows.map((r) => r.senderAccount).filter(Boolean))] as string[];
  const [otherBridged, otherReal] = otherRows.length
    ? await Promise.all([
        prisma.statementTransfer.findMany({
          where: { fingerprint: { in: otherRows.map((r) => `line:${r.lineFingerprint}`) } },
          select: { fingerprint: true, roundId: true },
        }),
        otherSenders.length
          ? prisma.statementTransfer.findMany({
              where: { accountNumber: { in: otherSenders }, manualMemberNumber: false },
              select: {
                fingerprint: true,
                accountNumber: true,
                amount: true,
                transferredAt: true,
                roundId: true,
              },
            })
          : Promise.resolve([]),
      ])
    : [[], []];
  const otherRoundIds = [...new Set([...otherBridged, ...otherReal].map((t) => t.roundId))];
  const otherRoundLabel = new Map(
    (otherRoundIds.length
      ? await prisma.statementRound.findMany({
          where: { id: { in: otherRoundIds } },
          select: { id: true, label: true },
        })
      : []
    ).map((r) => [r.id, r.label])
  );
  timer.mark("other_month");
  const otherMonth = otherMonthRecordings(
    otherRows,
    otherBridged.map((t) => ({ fingerprint: t.fingerprint, roundLabel: otherRoundLabel.get(t.roundId) ?? "" })),
    otherReal.map((t) => ({
      fingerprint: t.fingerprint,
      accountNumber: t.accountNumber,
      amount: t.amount,
      transferredAt: t.transferredAt,
      roundLabel: otherRoundLabel.get(t.roundId) ?? "",
    }))
  );
  // Shares of a unit's lump transfer divided on the daily page that this
  // round does not hold — see lib/splitSharesOutside.ts.
  const shareSpellings = [...new Set([...memberKeys, ...roundNumberByKey.values()])];
  // The chunks do not depend on each other, so they go out together rather
  // than one after another — a round's members spelled both ways is ~15 of
  // them. A split row matches exactly one spelling, so no row comes back twice.
  const spellingChunks: string[][] = [];
  for (let i = 0; i < shareSpellings.length; i += CHUNK) {
    spellingChunks.push(shareSpellings.slice(i, i + CHUNK));
  }
  const splitRows = (
    await Promise.all(
      spellingChunks.map((chunk) =>
        prisma.statementLineSplit.findMany({ where: { memberNumber: { in: chunk } } })
      )
    )
  ).flat();
  timer.mark("shares_rows");
  const splitLines = splitRows.length
    ? await prisma.statementLine.findMany({
        where: { id: { in: [...new Set(splitRows.map((r) => r.lineId))] } },
        select: { id: true, fingerprint: true, postedAt: true, amount: true },
      })
    : [];
  timer.mark("shares_lines");
  const splitLineById = new Map(splitLines.map((l) => [l.id, l]));
  const shares = splitRows.flatMap((r) => {
    const line = splitLineById.get(r.lineId);
    const roundMemberNumber = roundNumberByKey.get(memberNumberKey(r.memberNumber) ?? "");
    if (!line || !roundMemberNumber) return [];
    return [
      {
        splitId: r.id,
        lineId: line.id,
        lineFingerprint: line.fingerprint,
        memberNumber: r.memberNumber,
        roundMemberNumber,
        amount: r.amount,
        postedAt: line.postedAt,
        createdAt: r.createdAt,
        payerName: r.payerName,
        lineAmount: line.amount,
      },
    ];
  });
  const sharePlaced = shares.length
    ? await prisma.statementTransfer.findMany({
        where: { fingerprint: { in: shares.map((s) => splitFingerprint(s.lineFingerprint, s.memberNumber)) } },
        select: { fingerprint: true, roundId: true },
      })
    : [];
  timer.mark("shares_placed");
  const shareRoundIds = [...new Set(sharePlaced.map((p) => p.roundId).filter((id) => !otherRoundLabel.has(id)))];
  if (shareRoundIds.length) {
    for (const r of await prisma.statementRound.findMany({
      where: { id: { in: shareRoundIds } },
      select: { id: true, label: true },
    })) {
      otherRoundLabel.set(r.id, r.label);
    }
  }
  // Named by their unit where the division did not give it a name.
  const payerNames = new Map(
    (
      await prisma.unitPayer.findMany({
        where: { id: { in: [...new Set(splitRows.map((r) => r.payerId).filter(Boolean))] as string[] } },
        select: { id: true, name: true },
      })
    ).map((p) => [p.id, p.name])
  );
  timer.mark("shares_payers");
  // By id, not splitRows.find per share: both lists run to thousands on a
  // late-year round, and the scan grew with every month of unit splits.
  const splitRowById = new Map(splitRows.map((r) => [r.id, r]));
  for (const share of shares) {
    const row = splitRowById.get(share.splitId);
    if (!share.payerName && row?.payerId) share.payerName = payerNames.get(row.payerId) ?? null;
  }
  timer.mark("shares_build");
  const outsideShares = splitSharesOutside(
    shares,
    sharePlaced,
    round.id,
    (id) => otherRoundLabel.get(id) ?? ""
  );
  // This month's money staff counted in an earlier round instead — chosen
  // when it was recorded (30047). Says where it went rather than offering to
  // count it here as well.
  const sameMonthFps = sameMonth.map((r) => `line:${recordingRows.find((x) => x.lineId === r.lineId)?.lineFingerprint}`);
  const elsewhere = sameMonthFps.length
    ? await prisma.statementTransfer.findMany({
        where: { fingerprint: { in: sameMonthFps }, roundId: { not: round.id } },
        select: { fingerprint: true, roundId: true },
      })
    : [];
  if (elsewhere.length) {
    const labels = new Map(
      (
        await prisma.statementRound.findMany({
          where: { id: { in: [...new Set(elsewhere.map((t) => t.roundId))] } },
          select: { id: true, label: true },
        })
      ).map((r) => [r.id, r.label])
    );
    const holderOf = new Map(elsewhere.map((t) => [t.fingerprint, labels.get(t.roundId) ?? ""]));
    sameMonth.forEach((r, i) => {
      const holder = holderOf.get(sameMonthFps[i]);
      if (holder !== undefined) {
        sameMonth[i] = { ...r, otherPeriod: round.period, countedIn: holder, available: 0 };
      }
    });
  }
  timer.mark("elsewhere");
  const recordedOutside = [...sameMonth, ...otherMonth, ...outsideShares];
  // Parts staff booked under another category (lib/recordingAside.ts).
  const asideRows = recordedOutside.length
    ? await prisma.expense.findMany({
        where: { asideFromLineId: { in: recordedOutside.map((r) => r.lineId) } },
        select: { id: true, amount: true, category: true, asideFromLineId: true },
        orderBy: { createdAt: "asc" },
      })
    : [];
  timer.mark("asides");
  const recordedOutsideWithAsides = recordedOutside.map((r) => ({
    ...r,
    asides: asideRows
      .filter((a) => a.asideFromLineId === r.lineId)
      .map((a) => ({ id: a.id, amount: a.amount, category: a.category })),
  }));

  timer.mark("assemble");

  const body = JSON.stringify({
    round,
    data: membersWithAccounts,
    unmatched,
    // Money whose owner staff have already written down, kept apart from the
    // money nobody has placed: the list of work has to shrink as the work is
    // done, or pressing บันทึก reads as having done nothing.
    outsideRound,
    outsideRoundTotal:
      Math.round(outsideRound.reduce((sum, t) => sum + countedAmount(t), 0) * 100) / 100,
    transfers: withHints,
    recordedOutside: recordedOutsideWithAsides,
    excluded,
    excludedTotal:
      Math.round(excluded.reduce((sum, t) => sum + t.amount, 0) * 100) / 100,
    statements: loaded,
    totals: {
      ...totals,
      outstanding: Math.round((totals.due - totals.paid) * 100) / 100,
    },
  });
  timer.mark("json");

  if (timer.totalMs() > SLOW_LOG_MS) {
    console.warn(
      `[statement-rounds GET] ${round.label}: ${Math.round(timer.totalMs())}ms, ` +
        `${members.length} members, ${transfers.length} transfers, ${Math.round(body.length / 1024)}KB — ${timer.summary()}`
    );
  }

  return new NextResponse(body, {
    headers: {
      "Content-Type": "application/json",
      "Server-Timing": timer.header(),
    },
  });
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: { id: string } }
) {
  // A closed round is where its carried debts came from; deleting it would
  // leave them, and any payments toward them, pointing at nothing.
  const round = await prisma.statementRound.findUnique({
    where: { id: params.id },
    select: { closedAt: true },
  });
  if (round?.closedAt) {
    return NextResponse.json({ error: ROUND_CLOSED_ERROR }, { status: 409 });
  }
  // Nor an open round some of whose money pays a carried debt: the payment
  // finds its bank line by this round's id, and a round created again from
  // the same statement would count that money a second time.
  const carriedFromHere = await prisma.carriedDebtPayment.count({
    where: { roundId: params.id },
  });
  if (carriedFromHere > 0) {
    return NextResponse.json(
      {
        error:
          `ลบรอบนี้ไม่ได้ — มียอดจากรอบนี้ ${carriedFromHere} รายการที่ย้ายไปชำระข้ามเดือนแล้ว ` +
          `ต้องลบรายการชำระเหล่านั้นที่แถบ "ชำระข้ามเดือน" ก่อน`,
      },
      { status: 409 }
    );
  }

  // The member and transfer rows are this round's working data, not history
  // worth keeping on its own — both are rebuilt by re-uploading the two
  // sheets, so they go with the round rather than being orphaned.
  await prisma.$transaction([
    prisma.statementMember.deleteMany({ where: { roundId: params.id } }),
    prisma.statementTransfer.deleteMany({ where: { roundId: params.id } }),
    prisma.statementRound.deleteMany({ where: { id: params.id } }),
  ]);

  return NextResponse.json({ ok: true });
}
