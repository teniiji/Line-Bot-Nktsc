import { describe, expect, it } from "vitest";
import { badgeWindow } from "../lib/tabBadges";
import { groupBadge } from "../lib/tabBadges";

describe("badgeWindow", () => {
  it("counts the last seven days, today included, on the cooperative's clock", () => {
    // 2026-12-02 01:00 Bangkok is still 2026-12-01 in UTC.
    const now = new Date("2026-12-01T18:00:00.000Z");
    const w = badgeWindow(now);
    expect(w.transactionsFrom.toISOString()).toBe("2026-11-26T00:00:00.000Z");
    expect(w.loggedFrom.toISOString()).toBe("2026-11-24T18:00:00.000Z");
  });
});

describe("groupBadge", () => {
  const tab = (badge: { count: number; tone: "red" | "amber"; title: string } | null) => ({ id: "x", label: "x", content: null, badge });

  it("shows failures first: the red count when any tab has one", () => {
    expect(
      groupBadge([tab({ count: 3, tone: "amber", title: "รอยืนยัน" }), tab({ count: 2, tone: "red", title: "ส่งไม่สำเร็จ" })])
    ).toEqual({ count: 2, tone: "red", title: "ส่งไม่สำเร็จ" });
  });

  it("adds up amber counts, and shows nothing when there is nothing", () => {
    expect(groupBadge([tab({ count: 3, tone: "amber", title: "a" }), tab({ count: 1, tone: "amber", title: "b" })])).toMatchObject({
      count: 4,
      tone: "amber",
    });
    expect(groupBadge([tab(null), tab({ count: 0, tone: "red", title: "x" })])).toBeNull();
  });
});
