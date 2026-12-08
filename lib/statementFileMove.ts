import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { STATEMENT_ACCOUNTS } from "@/lib/statementReconcile";
import { recomputeRoundPayments } from "@/lib/statementRecompute";
import {
  keyBase,
  keyUnderAccount,
  planMove,
  type MoveCandidate,
  type MoveOutcome,
} from "@/lib/statementUploads";

// Database side of moving an upload to the account it belongs to — see
// lib/statementUploads.ts for why it moves rather than deletes, and what has
// to move with it.

export class FileMoveError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

const LINE = "line:";

// Every transaction recorded from these lines, in any of the three ways a
// transaction points at a line.
export function recordedFromLines(ids: string[]): Prisma.ExpenseWhereInput {
  return {
    OR: [
      { statementLineId: { in: ids } },
      { splitFromLineId: { in: ids } },
      { asideFromLineId: { in: ids } },
    ],
  };
}

export async function moveStatementFile(
  from: string,
  sourceFile: string | null,
  to: string
): Promise<MoveOutcome> {
  const branch = STATEMENT_ACCOUNTS[to];
  if (!STATEMENT_ACCOUNTS[from] || !branch) {
    throw new FileMoveError("ต้องระบุบัญชีต้นทางและปลายทาง (413 หรือ 447)", 400);
  }
  if (from === to) throw new FileMoveError("ไฟล์นี้อยู่ในบัญชีนี้อยู่แล้ว", 400);

  const lines = await prisma.statementLine.findMany({
    where: { account: from, sourceFile },
    select: { id: true, fingerprint: true },
  });
  const roundRows = await prisma.statementTransfer.findMany({
    where: { account: from, sourceFile, NOT: { fingerprint: { startsWith: LINE } } },
    select: { roundId: true },
    distinct: ["roundId"],
  });
  if (lines.length === 0 && roundRows.length === 0) {
    throw new FileMoveError("ไม่พบไฟล์นี้ในบัญชีที่ระบุ — อาจถูกย้ายหรือลบไปแล้ว ลองโหลดหน้านี้ใหม่", 404);
  }

  // --- The daily lines ------------------------------------------------------

  const wanted = lines.flatMap((line) => keyUnderAccount(line.fingerprint, from, to) ?? []);
  const twins = await prisma.statementLine.findMany({
    where: { account: to, fingerprint: { in: wanted } },
    select: { id: true, fingerprint: true },
  });
  const ids = [...lines, ...twins].map((line) => line.id);

  // Everything that identifies a line by its fingerprint rather than its id.
  const keyed = [{ startsWith: `${LINE}${from}|` }, { startsWith: `${LINE}${to}|` }];
  const [expenses, payers, splits, senders, bridged, payments, dismissals] = await Promise.all([
    prisma.expense.findMany({
      where: recordedFromLines(ids),
      select: { statementLineId: true, splitFromLineId: true, asideFromLineId: true },
    }),
    prisma.statementLinePayer.findMany({ where: { lineId: { in: ids } }, select: { lineId: true } }),
    prisma.statementLineSplit.findMany({ where: { lineId: { in: ids } }, select: { lineId: true } }),
    prisma.senderName.findMany({ where: { lineId: { in: ids } }, select: { lineId: true } }),
    prisma.statementTransfer.findMany({
      where: { OR: keyed.map((fingerprint) => ({ fingerprint })) },
      select: { id: true, roundId: true, fingerprint: true },
    }),
    prisma.carriedDebtPayment.findMany({
      where: { OR: keyed.map((fingerprint) => ({ fingerprint })) },
      select: { id: true, fingerprint: true },
    }),
    prisma.carriedDebtDismissal.findMany({
      where: { OR: [{ sourceKey: { contains: `${LINE}${from}|` } }, { sourceKey: { contains: `${LINE}${to}|` } }] },
      select: { id: true, sourceKey: true },
    }),
  ]);

  const usedIds = new Set<string>();
  for (const e of expenses) {
    for (const id of [e.statementLineId, e.splitFromLineId, e.asideFromLineId]) if (id) usedIds.add(id);
  }
  for (const row of [...payers, ...splits, ...senders]) if (row.lineId) usedIds.add(row.lineId);
  const usedKeys = new Set<string>(
    [
      ...bridged.map((r) => r.fingerprint),
      ...payments.map((r) => r.fingerprint ?? ""),
      ...dismissals.map((r) => r.sourceKey),
    ].map(keyBase)
  );
  const busy = (line: { id: string; fingerprint: string }) =>
    usedIds.has(line.id) || usedKeys.has(`${LINE}${line.fingerprint}`);

  const plan = planMove(
    lines.map((line): MoveCandidate => ({ ...line, busy: busy(line) })),
    from,
    to,
    new Map(twins.map((twin) => [twin.fingerprint, { id: twin.id, busy: busy(twin) }]))
  );
  const movedBases = new Set(
    lines.filter((line) => plan.move.some((m) => m.id === line.id)).map((l) => `${LINE}${l.fingerprint}`)
  );
  const follows = (key: string | null) => key !== null && movedBases.has(keyBase(key));

  // --- The round's own rows from the same file -------------------------------
  //
  // A file uploaded on a หักไม่ได้ round writes TR fr rows there as well as
  // daily lines, under the same wrong account.

  const roundIds = roundRows.map((r) => r.roundId);
  const inRounds = roundIds.length
    ? await prisma.statementTransfer.findMany({
        where: {
          roundId: { in: roundIds },
          OR: [{ fingerprint: { startsWith: `${from}|` } }, { fingerprint: { startsWith: `${to}|` } }],
        },
        select: {
          id: true,
          roundId: true,
          fingerprint: true,
          account: true,
          sourceFile: true,
          manualMemberNumber: true,
          excludedReason: true,
          carriedAmount: true,
        },
      })
    : [];
  const [roundPayments, roundDismissals] = roundIds.length
    ? await Promise.all([
        prisma.carriedDebtPayment.findMany({
          where: { roundId: { in: roundIds }, OR: [{ fingerprint: { startsWith: `${from}|` } }, { fingerprint: { startsWith: `${to}|` } }] },
          select: { id: true, roundId: true, fingerprint: true },
        }),
        prisma.carriedDebtDismissal.findMany({
          where: { OR: roundIds.map((id) => ({ sourceKey: { startsWith: `t:${id}|` } })) },
          select: { id: true, sourceKey: true },
        }),
      ])
    : [[], []];
  const roundUsed = new Set<string>([
    ...roundPayments.map((p) => `${p.roundId}|${keyBase(p.fingerprint ?? "")}`),
    ...roundDismissals.map((d) => `${d.sourceKey.match(/^t:([^|]*)\|/)?.[1]}|${keyBase(d.sourceKey)}`),
    // A split or set-aside piece hangs off its base row.
    ...inRounds.filter((r) => keyBase(r.fingerprint) !== r.fingerprint).map((r) => `${r.roundId}|${keyBase(r.fingerprint)}`),
  ]);
  const roundBusy = (r: (typeof inRounds)[number]) =>
    r.manualMemberNumber ||
    r.excludedReason !== null ||
    r.carriedAmount > 0 ||
    roundUsed.has(`${r.roundId}|${r.fingerprint}`);

  const roundMove: { id: string }[] = [];
  // "<roundId>|<fingerprint>" of every round row that moves.
  const roundMoved = new Set<string>();
  const roundDrop: string[] = [];
  let roundStuck = 0;
  for (const roundId of roundIds) {
    const here = inRounds.filter((r) => r.roundId === roundId);
    const bases = here.filter(
      (r) => r.account === from && r.sourceFile === sourceFile && keyBase(r.fingerprint) === r.fingerprint
    );
    const taken = new Map(
      here
        .filter((r) => r.account === to && keyBase(r.fingerprint) === r.fingerprint)
        .map((r) => [r.fingerprint, { id: r.id, busy: roundBusy(r) }])
    );
    const p = planMove(
      bases.map((r) => ({ id: r.id, fingerprint: r.fingerprint, busy: roundBusy(r) })),
      from,
      to,
      taken
    );
    roundDrop.push(...p.drop);
    roundStuck += p.stuck.length;
    const moving = new Set(bases.filter((b) => p.move.some((m) => m.id === b.id)).map((b) => b.fingerprint));
    // The base rows and every piece cut from them.
    roundMove.push(...here.filter((r) => r.account === from && moving.has(keyBase(r.fingerprint))));
    for (const key of moving) roundMoved.add(`${roundId}|${key}`);
  }
  const roundFollows = (roundId: string | null, key: string | null) =>
    roundId !== null && key !== null && roundMoved.has(`${roundId}|${keyBase(key)}`);

  // --- Writing it -----------------------------------------------------------

  const lineMoves = plan.move.map((m) => m.id);
  const toRewrite = <T extends { id: string }>(rows: T[], keyOf: (row: T) => string | null, keep: (row: T) => boolean) =>
    rows.flatMap((row) => {
      const key = keyOf(row);
      const next = key === null || !keep(row) ? null : keyUnderAccount(key, from, to);
      return next === null ? [] : [{ id: row.id, key: next }];
    });
  const bridgedMoves = toRewrite(bridged, (r) => r.fingerprint, (r) => follows(r.fingerprint));
  const paymentMoves = [
    ...toRewrite(payments, (r) => r.fingerprint, (r) => follows(r.fingerprint)),
    ...toRewrite(
      roundPayments,
      (r) => r.fingerprint,
      (r) => roundFollows(r.roundId, r.fingerprint)
    ),
  ];
  const dismissalMoves = [
    ...toRewrite(dismissals, (r) => r.sourceKey, (r) => follows(r.sourceKey)),
    ...toRewrite(
      roundDismissals,
      (r) => r.sourceKey,
      (r) => roundFollows(r.sourceKey.match(/^t:([^|]*)\|/)?.[1] ?? null, r.sourceKey)
    ),
  ];

  await prisma.$transaction(
    async (tx) => {
      // Duplicates first: a twin dropped from the right account frees the
      // fingerprint the moved line takes.
      if (plan.drop.length) await tx.statementLine.deleteMany({ where: { id: { in: plan.drop } } });
      if (roundDrop.length) await tx.statementTransfer.deleteMany({ where: { id: { in: roundDrop } } });

      // In bulk: a file is hundreds of lines. Every key here starts with
      // "<from>|", so swapping that prefix is keyUnderAccount.
      const cut = from.length + 1;
      if (lineMoves.length) {
        await tx.$executeRaw`
          UPDATE "StatementLine"
          SET "account" = ${to}, "branch" = ${branch}, "fingerprint" = ${to} || substr("fingerprint", ${cut}::int)
          WHERE "id" = ANY(${lineMoves}::text[]) AND "account" = ${from}`;
      }
      const roundMoveIds = roundMove.map((r) => r.id);
      if (roundMoveIds.length) {
        await tx.$executeRaw`
          UPDATE "StatementTransfer"
          SET "account" = ${to}, "branch" = ${branch}, "fingerprint" = ${to} || substr("fingerprint", ${cut}::int)
          WHERE "id" = ANY(${roundMoveIds}::text[]) AND "account" = ${from}`;
      }
      for (const r of bridgedMoves) {
        await tx.statementTransfer.update({ where: { id: r.id }, data: { fingerprint: r.key, account: to, branch } });
      }
      for (const r of paymentMoves) {
        await tx.carriedDebtPayment.update({ where: { id: r.id }, data: { fingerprint: r.key } });
      }
      for (const r of dismissalMoves) {
        await tx.carriedDebtDismissal.update({ where: { id: r.id }, data: { sourceKey: r.key } });
      }
    },
    { timeout: 60_000 }
  );

  // Removing a duplicate round row changes what the round counts.
  const touched = new Set<string>([
    ...inRounds.filter((r) => roundDrop.includes(r.id) || roundMove.some((m) => m.id === r.id)).map((r) => r.roundId),
    ...bridged.filter((r) => bridgedMoves.some((m) => m.id === r.id)).map((r) => r.roundId),
  ]);
  for (const roundId of touched) await recomputeRoundPayments(roundId);

  return {
    moved: plan.move.length,
    dropped: plan.drop.length,
    stuck: plan.stuck.length,
    roundRowsMoved: roundMove.length,
    roundRowsDropped: roundDrop.length,
    roundRowsStuck: roundStuck,
  };
}
