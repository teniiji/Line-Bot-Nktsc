// Taking an uploaded statement back out.
//
// Every other action on the daily page is either additive or reversible by
// repeating it. An upload is neither: loaded under the wrong account, it
// writes a second set of lines that collides with nothing, and the days it
// covers count their money twice — see lib/statementAccountMixup.ts for the
// slip that causes it.
//
// So removal exists. The one thing it must not do quietly is strand a
// payment.

// One upload, as the dashboard lists it.
export interface StatementUpload {
  account: string;
  branch: string;
  // Null for lines loaded before filenames were recorded.
  sourceFile: string | null;
  lines: number;
  from: string | null;
  to: string | null;
  amount: number;
  // When the file's lines were last added. A re-upload of lines already
  // stored adds none, so this is the upload that last brought something new.
  uploadedAt: string | null;
  // Transactions staff recorded from this upload's lines. Deleting is
  // refused while there are any; moving keeps them attached.
  recorded: number;
}

// Why this upload cannot be removed. Null when it can.
//
// A transaction filed from one of these lines points at it by id. Delete the
// line and the transaction survives, pointing at nothing: the daily view
// drops the dangling link, the payment stops appearing against the money it
// paid, and the unique index that stops the same line being recorded twice no
// longer covers it. None of that announces itself.
//
// Refused rather than cascaded, because deleting somebody's recorded payment
// is a different decision from tidying up a bad upload, and should be made
// where payments are shown.
export function removalProblem(recordedCount: number): string | null {
  if (recordedCount > 0) {
    return (
      `ลบไม่ได้ เพราะมี ${recordedCount} รายการที่เจ้าหน้าที่บันทึกไว้จากบรรทัดในไฟล์นี้ — ` +
      'ถ้าจะลบไฟล์ ให้ลบรายการเหล่านั้นที่แท็บ "รายการ" ก่อน'
    );
  }
  return null;
}

// Two uploads of the same days under different accounts: the shape a
// wrong-account upload leaves behind, named so the list can point at it
// instead of leaving staff to spot it.
//
// Compared on the days covered rather than on the file name, because the same
// export saved twice is often renamed, and a statement is what it covers.
export function overlapsAnotherAccount(
  upload: StatementUpload,
  all: StatementUpload[]
): boolean {
  const { from, to } = upload;
  if (!from || !to) return false;
  return all.some(
    (other) =>
      other.account !== upload.account &&
      other.from !== null &&
      other.to !== null &&
      // Any shared day at all. Two accounts genuinely covering the same days
      // is normal; what is not normal is the pair also being the same size,
      // which is what the count here is for.
      other.from <= to &&
      from <= other.to &&
      other.lines === upload.lines
  );
}

// ---------------------------------------------------------------------------
// Moving an upload to the account it belongs to.
//
// Deleting a wrongly filed upload is refused as soon as staff have recorded
// anything from it — and by the time anyone notices the wrong account, they
// usually have. Moving keeps every line's row, and so its id, which is what
// recorded transactions, chosen payers, splits and sender names point at:
// only the account, branch and fingerprint change.
//
// The fingerprint changes because it starts with the account
// (statementLineFingerprint). Left alone, the next upload of the same file
// under the right account would not recognise these lines and would load
// them a second time. And it is copied into other rows that identify the
// line by it — a round's bridged transfer ("line:<fp>", "line:<fp>#<member>",
// "line:<fp>::…"), a carried-debt payment, a hidden suggestion
// ("t:<round>|line:<fp>") — so those move with it, or they would point at a
// line that no longer exists.

// A fingerprint, or a key built from one, as it would read under another
// account. Null when the key is not one of `from`'s.
export function keyUnderAccount(key: string, from: string, to: string): string | null {
  const head = key.match(/^t:[^|]*\|/)?.[0] ?? "";
  let rest = key.slice(head.length);
  const line = rest.startsWith("line:") ? "line:" : "";
  rest = rest.slice(line.length);
  if (!rest.startsWith(`${from}|`)) return null;
  return `${head}${line}${to}|${rest.slice(from.length + 1)}`;
}

// The fingerprint a derived key was built from: the key without a
// dismissal's "t:<round>|" in front and without a member's "#…" or a split's
// "::…" behind. Statement fingerprints hold ISO timestamps, so a single
// colon is part of them; neither "#" nor "::" ever is.
export function keyBase(key: string): string {
  const rest = key.replace(/^t:[^|]*\|/, "");
  const cut = [rest.indexOf("#"), rest.indexOf("::")].filter((i) => i >= 0);
  return cut.length ? rest.slice(0, Math.min(...cut)) : rest;
}

export interface MoveCandidate {
  id: string;
  fingerprint: string;
  // Anything at all hangs off this row: a recorded transaction, a payer,
  // a split, a round row bridged from it, a payment, a hidden suggestion.
  busy: boolean;
}

export interface MovePlan {
  // Rows that take the new account, under these fingerprints.
  move: { id: string; fingerprint: string }[];
  // Rows to delete: this upload's copy of a line the right account already
  // holds when nothing hangs off it, or the right account's copy when
  // nothing hangs off that one and this upload's copy is the one staff
  // worked from (it then moves into its place).
  drop: string[];
  // Lines both accounts hold and staff have worked on both copies of.
  // Which one to keep is a person's call, so these stay where they are and
  // are reported.
  stuck: string[];
}

// What moving these rows to `to` does to each, given what `to` already
// holds under the fingerprints they would take.
//
// A line the right account already has is one that was uploaded both ways —
// the wrong file and then the right one. Moving it as it is would collide
// with that copy, so one of the two goes: whichever has nothing hanging off
// it, preferring to keep the copy that was right all along.
export function planMove(
  rows: MoveCandidate[],
  from: string,
  to: string,
  taken: Map<string, { id: string; busy: boolean }>
): MovePlan {
  const plan: MovePlan = { move: [], drop: [], stuck: [] };
  for (const row of rows) {
    const fingerprint = keyUnderAccount(row.fingerprint, from, to);
    const twin = fingerprint === null ? undefined : taken.get(fingerprint);
    if (fingerprint === null) plan.stuck.push(row.id);
    else if (!twin) plan.move.push({ id: row.id, fingerprint });
    else if (!row.busy) plan.drop.push(row.id);
    else if (!twin.busy) {
      plan.drop.push(twin.id);
      plan.move.push({ id: row.id, fingerprint });
    } else plan.stuck.push(row.id);
  }
  return plan;
}

// What the move did, for the message beside the button.
export interface MoveOutcome {
  moved: number;
  dropped: number;
  stuck: number;
  roundRowsMoved: number;
  roundRowsDropped: number;
  roundRowsStuck: number;
}

export function moveSummary(outcome: MoveOutcome, toLabel: string): string {
  const parts: string[] = [];
  if (outcome.moved > 0) parts.push(`ย้าย ${outcome.moved} บรรทัดไปบัญชี ${toLabel} แล้ว`);
  if (outcome.dropped > 0) {
    parts.push(`ตัดบรรทัดซ้ำออก ${outcome.dropped} บรรทัด (บัญชี ${toLabel} มีอยู่แล้ว)`);
  }
  if (outcome.roundRowsMoved + outcome.roundRowsDropped > 0) {
    parts.push(`แก้บัญชีในรอบหักไม่ได้ ${outcome.roundRowsMoved + outcome.roundRowsDropped} แถว`);
  }
  if (outcome.stuck + outcome.roundRowsStuck > 0) {
    parts.push(
      `ย้ายไม่ได้ ${outcome.stuck + outcome.roundRowsStuck} บรรทัด — บัญชี ${toLabel} มีบรรทัดเดียวกันอยู่แล้ว ` +
        "และมีรายการที่บันทึกไว้ทั้งสองฝั่ง ต้องลบรายการฝั่งที่ผิดที่แท็บ \"รายการ\" ก่อน แล้วกดย้ายอีกครั้ง"
    );
  }
  return parts.join(" · ") || "ไม่มีอะไรต้องย้าย";
}
