import { describe, expect, it } from "vitest";
import {
  keyBase,
  keyUnderAccount,
  moveSummary,
  overlapsAnotherAccount,
  planMove,
  removalProblem,
  type StatementUpload,
} from "../lib/statementUploads";

const upload = (over: Partial<StatementUpload> = {}): StatementUpload => ({
  account: "413",
  branch: "หนองคาย",
  sourceFile: "413Statement_0369.xlsx",
  lines: 1186,
  from: "2026-08-01T00:00:00.000Z",
  to: "2026-08-31T23:59:00.000Z",
  amount: 8579272.06,
  uploadedAt: "2026-09-01T02:30:00.000Z",
  recorded: 0,
  ...over,
});

describe("removalProblem", () => {
  it("lets an upload nobody has recorded from be removed", () => {
    expect(removalProblem(0)).toBeNull();
  });

  it("refuses while a payment is filed against one of its lines", () => {
    // Deleting the line leaves the transaction pointing at nothing: the
    // payment stops appearing against the money it paid, and nothing says so.
    const problem = removalProblem(3);
    expect(problem).toContain("3");
    expect(problem).toContain("รายการ");
  });
});

describe("overlapsAnotherAccount", () => {
  it("spots the same statement filed under both accounts", () => {
    // The shape a wrong-account upload leaves: the same days, the same number
    // of lines, two accounts.
    const mine = upload();
    const twin = upload({ account: "447", branch: "บึงกาฬ", sourceFile: "สำเนา.xlsx" });
    expect(overlapsAnotherAccount(mine, [mine, twin])).toBe(true);
    expect(overlapsAnotherAccount(twin, [mine, twin])).toBe(true);
  });

  it("leaves two accounts' own statements alone", () => {
    // Both accounts are exported for the same month every month. That is
    // normal, and the line counts are not equal.
    const a = upload();
    const b = upload({ account: "447", branch: "บึงกาฬ", lines: 133 });
    expect(overlapsAnotherAccount(a, [a, b])).toBe(false);
  });

  it("does not flag an upload against itself or its own account", () => {
    const a = upload();
    const b = upload({ sourceFile: "อีกไฟล์.xlsx" });
    expect(overlapsAnotherAccount(a, [a, b])).toBe(false);
  });

  it("needs the days to actually meet", () => {
    const a = upload();
    const b = upload({
      account: "447",
      branch: "บึงกาฬ",
      from: "2026-09-01T00:00:00.000Z",
      to: "2026-09-30T00:00:00.000Z",
    });
    expect(overlapsAnotherAccount(a, [a, b])).toBe(false);
  });

  it("says nothing about an upload with no dates to compare", () => {
    const a = upload({ from: null, to: null });
    expect(overlapsAnotherAccount(a, [a, upload({ account: "447" })])).toBe(false);
  });
});

// A daily line's fingerprint: account, then the line's own identity, with an
// ISO timestamp (single colons) inside.
const fp = (account: string, n = 1) => `${account}|2026-08-0${n}T03:15:00.000Z|TRF|500.00|1200.00|0`;

describe("keyUnderAccount", () => {
  it("swaps the account at the front of a line's fingerprint", () => {
    expect(keyUnderAccount(fp("413"), "413", "447")).toBe(fp("447"));
  });

  it("swaps it in every key built from that fingerprint", () => {
    // A round row bridged from the line, one member's share, a split piece,
    // and a hidden suggestion on a round row.
    expect(keyUnderAccount(`line:${fp("413")}`, "413", "447")).toBe(`line:${fp("447")}`);
    expect(keyUnderAccount(`line:${fp("413")}#14801`, "413", "447")).toBe(`line:${fp("447")}#14801`);
    expect(keyUnderAccount(`line:${fp("413")}::split:abc`, "413", "447")).toBe(`line:${fp("447")}::split:abc`);
    expect(keyUnderAccount(`t:round1|line:${fp("413")}`, "413", "447")).toBe(`t:round1|line:${fp("447")}`);
    expect(keyUnderAccount(`t:round1|${fp("413")}`, "413", "447")).toBe(`t:round1|${fp("447")}`);
  });

  it("leaves another account's keys alone", () => {
    expect(keyUnderAccount(fp("447"), "413", "447")).toBeNull();
    expect(keyUnderAccount("cash:r1:14801:uuid", "413", "447")).toBeNull();
    // "4130|…" is not account 413.
    expect(keyUnderAccount("4130|x", "413", "447")).toBeNull();
  });
});

describe("keyBase", () => {
  it("finds the fingerprint a derived key was built from", () => {
    expect(keyBase(`line:${fp("413")}`)).toBe(`line:${fp("413")}`);
    expect(keyBase(`line:${fp("413")}#14801`)).toBe(`line:${fp("413")}`);
    expect(keyBase(`line:${fp("413")}::aside:x`)).toBe(`line:${fp("413")}`);
    expect(keyBase(`t:round1|line:${fp("413")}`)).toBe(`line:${fp("413")}`);
    expect(keyBase(`t:round1|${fp("413")}::split:y`)).toBe(fp("413"));
  });
});

describe("planMove", () => {
  const row = (id: string, n: number, busy = false) => ({ id, fingerprint: fp("413", n), busy });

  it("moves lines the right account does not have", () => {
    const plan = planMove([row("a", 1, true), row("b", 2)], "413", "447", new Map());
    expect(plan.move).toEqual([
      { id: "a", fingerprint: fp("447", 1) },
      { id: "b", fingerprint: fp("447", 2) },
    ]);
    expect(plan.drop).toEqual([]);
    expect(plan.stuck).toEqual([]);
  });

  it("drops this upload's copy of a line the right account already has", () => {
    const taken = new Map([[fp("447", 1), { id: "right", busy: true }]]);
    const plan = planMove([row("a", 1)], "413", "447", taken);
    expect(plan).toEqual({ move: [], drop: ["a"], stuck: [] });
  });

  it("keeps the copy staff recorded from when the right account's copy is untouched", () => {
    // Uploaded wrong, recorded from, then uploaded right: the recording must
    // survive, so the right account's bare copy makes way.
    const taken = new Map([[fp("447", 1), { id: "right", busy: false }]]);
    const plan = planMove([row("a", 1, true)], "413", "447", taken);
    expect(plan).toEqual({ move: [{ id: "a", fingerprint: fp("447", 1) }], drop: ["right"], stuck: [] });
  });

  it("leaves a line alone when both copies have work on them", () => {
    const taken = new Map([[fp("447", 1), { id: "right", busy: true }]]);
    const plan = planMove([row("a", 1, true)], "413", "447", taken);
    expect(plan).toEqual({ move: [], drop: [], stuck: ["a"] });
  });
});

describe("moveSummary", () => {
  const none = { moved: 0, dropped: 0, stuck: 0, roundRowsMoved: 0, roundRowsDropped: 0, roundRowsStuck: 0 };

  it("says what moved and where", () => {
    expect(moveSummary({ ...none, moved: 1186 }, "447 บึงกาฬ")).toBe("ย้าย 1186 บรรทัดไปบัญชี 447 บึงกาฬ แล้ว");
  });

  it("says what could not move and what to do about it", () => {
    const text = moveSummary({ ...none, moved: 10, stuck: 2 }, "447 บึงกาฬ");
    expect(text).toContain("ย้ายไม่ได้ 2 บรรทัด");
    expect(text).toContain("กดย้ายอีกครั้ง");
  });
});
