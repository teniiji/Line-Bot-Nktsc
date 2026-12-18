import { Prisma, PrismaClient } from "@prisma/client";
import { currentActor } from "./actor";

// The tables staff change by hand from the dashboard, where "who changed
// this, and when?" matters: the bank-account register, the deduction rounds
// and their unit files, the carried debts and their payments, the staff list
// itself, and Pinora's boards and items. Every write to them made while
// handling a signed-in request leaves a row in AuditLog, with the row before
// and after. Writes with no one behind them (the LINE webhook, scripts) are
// not logged.
export const AUDITED_MODELS = new Set<string>([
  "MemberBankAccount",
  "DeductionRound",
  "DeductionUnitFile",
  "DeductionFileAlias",
  "DeductionLetter",
  "CarriedDebt",
  "CarriedDebtPayment",
  "CarriedDebtDismissal",
  "StaffUser",
  // Pinora (lib/pinora.ts): who added, edited, moved or removed a link or note.
  "PinBoard",
  "PinItem",
]);

const WRITES = new Set([
  "create",
  "createMany",
  "createManyAndReturn",
  "update",
  "updateMany",
  "upsert",
  "delete",
  "deleteMany",
]);

const MAX_TEXT = 500;

// A row as JSON the log can keep: long text cut short, decimals as strings.
function snapshot(value: unknown): Prisma.InputJsonValue | undefined {
  if (value == null) return undefined;
  return JSON.parse(
    JSON.stringify(value, (_k, v) => (typeof v === "string" && v.length > MAX_TEXT ? `${v.slice(0, MAX_TEXT)}…` : v))
  );
}

const delegateName = (model: string) => model.charAt(0).toLowerCase() + model.slice(1);

function recordIdOf(row: unknown, where: unknown): string | null {
  for (const source of [row, where]) {
    if (source && typeof source === "object") {
      const r = source as Record<string, unknown>;
      for (const k of ["id", "key", "code"]) if (typeof r[k] === "string") return r[k] as string;
    }
  }
  return null;
}

function createClient() {
  const base = new PrismaClient();
  return base.$extends({
    name: "audit-log",
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (!AUDITED_MODELS.has(model) || !WRITES.has(operation)) return query(args);
          const actor = await currentActor();
          if (!actor) return query(args);

          const a = (args ?? {}) as { where?: unknown; data?: unknown };
          let before: unknown = null;
          if ((operation === "update" || operation === "delete" || operation === "upsert") && a.where) {
            const delegate = (base as unknown as Record<string, { findUnique: (q: unknown) => Promise<unknown> }>)[delegateName(model)];
            before = await delegate.findUnique({ where: a.where }).catch(() => null);
          }

          const result = await query(args);

          try {
            const bulk = operation.endsWith("Many") || operation === "createManyAndReturn";
            const count = bulk
              ? Array.isArray(result)
                ? result.length
                : ((result as { count?: number })?.count ?? null)
              : null;
            await base.auditLog.create({
              data: {
                actorKind: actor.kind,
                actorId: actor.id,
                actorName: actor.name,
                method: actor.request?.split(" ")[0] ?? null,
                path: actor.request?.split(" ").slice(1).join(" ") ?? null,
                model,
                action: operation,
                recordId: bulk ? null : recordIdOf(result, a.where),
                count,
                // A bulk change keeps what it matched and what it set, not
                // every row: an import can be thousands.
                before: snapshot(bulk ? (a.where ? { where: a.where } : null) : before),
                after: snapshot(bulk ? (operation === "updateMany" ? { data: a.data } : null) : operation === "delete" ? null : result),
              },
            });
          } catch (err) {
            // The change itself went through; a log that could not be written
            // must not turn it into an error for the member of staff.
            console.error("audit log write failed", model, operation, err);
          }
          return result;
        },
      },
    },
  });
}

type Client = ReturnType<typeof createClient>;

const globalForPrisma = globalThis as unknown as {
  prisma: Client | undefined;
};

export const prisma = globalForPrisma.prisma ?? createClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
