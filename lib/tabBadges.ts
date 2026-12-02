// The numbers on the dashboard's tabs: work waiting on staff, counted where
// it is cheap to count — a COUNT over a few days of rows, never a round's
// worth of reconciliation. Only the last few days count, so a backlog nobody
// is going to clear does not sit on the tab for good.

import { cooperativeToday, dayStart, shiftDay } from "./cooperativeClock";

export const BADGE_WINDOW_DAYS = 7;

export interface TabBadgeCounts {
  // Transactions whose member number did not match the roster: the review queue.
  unverifiedTransactions: number;
  // Service requests the bot could not forward to an officer.
  failedServiceRequests: number;
  windowDays: number;
}

// Where the window starts, for each kind of date the two tables keep:
// a transaction's date is the cooperative's wall clock stored as UTC, a log
// row's createdAt a real instant.
export function badgeWindow(now: Date = new Date()) {
  const firstDay = shiftDay(cooperativeToday(now), -(BADGE_WINDOW_DAYS - 1));
  return {
    transactionsFrom: dayStart(firstDay)!,
    loggedFrom: new Date(now.getTime() - BADGE_WINDOW_DAYS * 24 * 60 * 60 * 1000),
  };
}

export interface TabBadge {
  count: number;
  // red: something failed and needs fixing; amber: a queue waiting on staff.
  tone: "red" | "amber";
  // What the number counts, for the tooltip and screen readers.
  title: string;
}

// A group's badge, shown on the group while it is closed: the red count if
// any tab in it has failures, else the amber queues added up.
export function groupBadge(tabs: { badge?: TabBadge | null }[]): TabBadge | null {
  const badges = tabs.map((t) => t.badge).filter((b): b is TabBadge => !!b && b.count > 0);
  if (!badges.length) return null;
  const red = badges.filter((b) => b.tone === "red");
  const pick = red.length ? red : badges;
  return { count: pick.reduce((s, b) => s + b.count, 0), tone: pick[0].tone, title: pick.map((b) => b.title).join(" · ") };
}
