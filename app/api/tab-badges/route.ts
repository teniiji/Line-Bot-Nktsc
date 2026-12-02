import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { BADGE_WINDOW_DAYS, badgeWindow, type TabBadgeCounts } from "@/lib/tabBadges";

export const dynamic = "force-dynamic";

// The counts behind the numbers on the dashboard's tabs (lib/tabBadges.ts).
export async function GET() {
  const { transactionsFrom, loggedFrom } = badgeWindow();
  const [unverifiedTransactions, failedServiceRequests] = await Promise.all([
    prisma.expense.count({ where: { memberVerified: false, date: { gte: transactionsFrom } } }),
    prisma.serviceRequestLog.count({
      where: { status: { in: ["failed", "unconfigured"] }, createdAt: { gte: loggedFrom } },
    }),
  ]);
  const body: TabBadgeCounts = { unverifiedTransactions, failedServiceRequests, windowDays: BADGE_WINDOW_DAYS };
  return NextResponse.json(body);
}
