// Pinora's rows as the dashboard reads them (lib/pinora.ts has the rules).
// Server code only.

import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { matchContext, searchWhere, type PinKind } from "./pinora";

const LIST_BODY = 300;

export interface PinListItem {
  id: string;
  boardId: string | null;
  kind: PinKind;
  title: string;
  url: string | null;
  // Cut short in a list; whole from GET /api/pinora/items/[id].
  body: string | null;
  tags: string[];
  pinned: boolean;
  createdByName: string | null;
  createdAt: string;
  updatedAt: string;
  stepCount: number;
  doneCount: number;
  // Where the search words were found, when there was a search.
  context: string | null;
}

export async function listItems(opts: {
  boardId?: string | null;
  q?: string;
  kind?: PinKind | null;
  pinned?: boolean;
  take?: number;
}): Promise<PinListItem[]> {
  const where: Prisma.PinItemWhereInput = {
    ...(opts.boardId ? { boardId: opts.boardId } : {}),
    ...(opts.kind ? { kind: opts.kind } : {}),
    ...(opts.pinned ? { pinned: true } : {}),
    ...(opts.q?.trim() ? searchWhere(opts.q) : {}),
  };
  const rows = await prisma.pinItem.findMany({
    where,
    orderBy: opts.q?.trim() ? [{ pinned: "desc" }, { updatedAt: "desc" }] : [{ createdAt: "desc" }],
    take: Math.min(Math.max(opts.take ?? 60, 1), 200),
    include: { steps: { select: { position: true, title: true, hint: true, done: true }, orderBy: { position: "asc" } } },
  });
  return rows.map((r) => ({
    id: r.id,
    boardId: r.boardId,
    kind: r.kind as PinKind,
    title: r.title,
    url: r.url,
    body: r.body && r.body.length > LIST_BODY ? `${r.body.slice(0, LIST_BODY)}…` : r.body,
    tags: r.tags,
    pinned: r.pinned,
    createdByName: r.createdByName,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    stepCount: r.steps.length,
    doneCount: r.steps.filter((s) => s.done).length,
    context: opts.q?.trim() ? matchContext(r, opts.q) : null,
  }));
}

export async function getItem(id: string) {
  return prisma.pinItem.findUnique({ where: { id }, include: { steps: { orderBy: { position: "asc" } }, board: true } });
}
