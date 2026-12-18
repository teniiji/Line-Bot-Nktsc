import type { DeductionHint } from "./deductionMatch";

export interface Expense {
  id: string;
  amount: number;
  category: string;
  description: string | null;
  date: string;
  createdAt: string;
  memberFullName: string | null;
  memberNumber: string | null;
  memberVerified: boolean;
  loanType: string | null;
  depositAccountNumber: string | null;
  slipSenderName: string | null;
  senderNameMismatch: boolean;
  // Outcome of the staff notification push for this transaction. "muted"
  // means staff deliberately turned that department's notifications off
  // (dept_notify_* flag), so it isn't a problem to flag.
  forwardStatus: "forwarded" | "failed" | "unconfigured" | "muted";
  forwardedTo: string | null;
  // Why the push failed, when it did — see lib/pushError.ts. Null unless the
  // forward failed.
  forwardError: string | null;
  user: { displayName: string | null; nickname: string | null } | null;
}

export interface ExpenseSummary {
  // The cooperative's today, within whatever the filters allow.
  today?: {
    date: string;
    total: number;
    count: number;
    byCategory: { category: string; total: number; count: number }[];
  };
  total: number;
  thisMonth: number;
  topCategory: string | null;
  byCategory: { category: string; total: number }[];
  monthlyTrend: { month: string; total: number }[];
}

export interface LineUser {
  id: string;
  displayName: string | null;
  nickname: string | null;
  // Set once a member has gone through report_transaction's identity step
  // (submit_member_info) — null for anyone who has only ever asked a
  // general question. unitName is never null on LineUser itself (it isn't
  // a column there); the API joins it in from MemberRoster by
  // memberNumber, so it's null both when memberNumber is unknown and when
  // MemberRoster has no unitName recorded for that member.
  fullName: string | null;
  memberNumber: string | null;
  unitName: string | null;
  // The roster's own spelling of this member's name, joined in by
  // memberNumber the same way unitName is. Kept apart from fullName rather
  // than folded into it: fullName is what the member typed into the chat and
  // is what the edit box writes back, while this is the cooperative's record
  // — the two disagree in small ways ("หมื่นหาวงศ์" against "หมื่นหาวงค์")
  // and it matters which one is being changed.
  rosterName: string | null;
  // Whether MemberRoster has a row for this member number at all — which is
  // what tells "no member number yet" apart from "that number is not in the
  // roster", two blanks with completely different fixes.
  inRoster: boolean;
  botPaused: boolean;
  createdAt: string;
  // A member number worth offering, not writing: matched from fullName
  // against the เก็บไม่ได้ rounds' own name column, and only ever present
  // when memberNumber is still null. Staff still has to click to accept it —
  // this is the same one-shot suggestion as any staff-typed number, not a
  // silent auto-fill.
  suggestedMatch: { memberNumber: string; name: string } | null;
}

export interface MemberRosterEntry {
  id: string;
  memberNumber: string;
  memberName: string;
  unitName: string | null;
  nationalId: string | null;
  phone: string | null;
  // The LINE account this member is bound to, once they've identified
  // themselves to the bot at least once. Staff can only clear it, never set
  // it — see the PUT handler in app/api/member-roster/[memberNumber].
  lineUserId: string | null;
  // True when nationalId above is the masked form, not what is stored — the
  // API masks it while browsing the whole roster and returns it in full for a
  // search that names who you are looking at. See lib/memberPrivacy.ts.
  nationalIdMasked: boolean;
  // Every bank account bound to this member, so "who is this and what do they
  // transfer from" is one lookup instead of two panels in two tabs.
  bankAccounts: string[];
  // Which LINE account the binding above points at — the member's nickname if
  // they set one through the bot, otherwise their LINE profile name. null when
  // nothing is bound, and also when the binding points at an account this app
  // has no record of.
  lineDisplayName: string | null;
  // False when lineUserId names an account that no longer exists here. A LINE
  // userId is scoped to the OA channel that issued it, so every binding made
  // under an earlier channel is now a lock on the member rather than a
  // convenience — the impersonation guard refuses their transactions until
  // staff clear it.
  lineAccountExists: boolean;
}

export interface ServiceRequestLogEntry {
  id: string;
  lineUserId: string;
  memberFullName: string | null;
  memberNumber: string | null;
  memberVerified: boolean;
  phone: string | null;
  documentType: string;
  requestType: string | null;
  department: string | null;
  imageUrl: string | null;
  forwardedTo: string | null;
  // Why the push failed, when it did — see lib/pushError.ts. Null unless the
  // forward failed.
  forwardError: string | null;
  status: "forwarded" | "failed" | "unconfigured" | "muted";
  createdAt: string;
  // When staff last sent this request to the officer again from the dashboard.
  // Null for every request nobody had to.
  resentAt: string | null;
}

export interface FeatureFlagEntry {
  id: string;
  key: string;
  label: string;
  enabled: boolean;
  updatedAt: string;
}

// A month's round of รายการหัก plus how far along it is, for the round
// switcher in DeductionRoundsPanel.
export interface DeductionRoundSummary {
  id: string;
  period: string;
  label: string;
  note: string | null;
  closedAt: string | null;
  createdAt: string;
  totalUnits: number;
  readyUnits: number;
  sentUnits: number;
  failedUnits: number;
}

// One unit's row within a round. Contact details are joined in from
// OrganizationUnit by the API — hasLineId rather than the id itself, since
// the table only needs to know whether LINE delivery is possible.
export interface DeductionUnitRow {
  id: string;
  unitName: string;
  // The OrganizationUnit of that name, for renaming it; null when the round
  // names a unit the unit list does not have.
  unitId: string | null;
  groupName: string | null;
  contactName: string | null;
  email: string | null;
  hasLineId: boolean;
  contactMethod: string | null;
  fileName: string | null;
  fileUrl: string | null;
  amount: number | null;
  memberCount: number | null;
  sendStatus: string;
  sentAt: string | null;
  sentVia: string | null;
  sendError: string | null;
}

// A unit that receives รายการหัก each month, with the contact details the
// send step uses. Editable from the dashboard (OrganizationUnitsPanel) as
// well as by scripts/import-org-data.ts.
export interface OrganizationUnitEntry {
  id: string;
  name: string;
  groupName: string | null;
  contactName: string | null;
  email: string | null;
  lineUserId: string | null;
  contactMethod: string | null;
  note: string | null;
}

export interface StatementRoundSummary {
  id: string;
  period: string;
  // Set once the round is cut off at month end and what was still owed has
  // moved to ชำระข้ามเดือน — see StatementRound.closedAt.
  closedAt: string | null;
  label: string;
  createdAt: string;
  totalMembers: number;
  paidMembers: number;
  overpaidMembers: number;
  unpaidMembers: number;
  // Units that have not reported a deduction result yet. On a round seeded
  // from the รายการหัก their members ARE on the round's list, marked รอผล; on
  // an older round they were only a count read off the sheet. Either way the
  // round only covers part of the month until they come in.
  awaitingUnits: number;
  awaitingMembers: number;
  awaitingAmount: number;
  // Members on the รายการหัก whose unit has not reported, and members payroll
  // deducted in full. Both are zero on a round built from results alone.
  awaitingResult: number;
  collectedMembers: number;
  // Everyone the round knows about, whatever their result.
  populationMembers: number;
}

export interface StatementMemberRow {
  id: string;
  memberNumber: string;
  name: string;
  unitName: string | null;
  // รหัสหน่วยสังกัด (คอลัมน์ D) — the สังกัด's own code, finer than hCode,
  // which is the หน่วยคุม above it.
  unitCode: string | null;
  hCode: string | null;
  note: string | null;
  accountNumber: string | null;
  // What payroll was asked to deduct, from the รายการหัก. Null on rounds
  // built from the results alone, which never saw that figure.
  expectedAmount: number | null;
  // awaiting / collected / uncollected — see prisma/schema.prisma.
  deductionResult: string;
  // Accounts the directory holds for this member, sent only when their own
  // column is blank. Two of them is why it is blank: the fill will not choose
  // between a member's accounts, and a row that says "ไม่มีเลขบัญชี" when the
  // cooperative holds two of them is telling the opposite of the truth.
  knownAccounts?: string[];
  // What units passed on for this member (lib/unitRemittance.ts) — set
  // beside deductionResult to find the same deduction heard twice.
  unitRemittance?: number;
  amountDue: number;
  amountPaid: number;
  paidAt: string | null;
  paidBranch: string | null;
  status: string;
}

// One entry in the directory of "this bank account belongs to this member".
export interface MemberBankAccountEntry {
  id: string;
  accountNumber: string;
  memberNumber: string;
  memberName: string | null;
  unitName: string | null;
  inRoster: boolean;
  note: string | null;
  updatedAt: string;
}

// One statement file a round has been built from. Uploads accumulate, so
// this is how staff see what is already loaded before adding the next export.
export interface StatementFileSummary {
  account: string;
  branch: string;
  sourceFile: string | null;
  // Brought in from the เงินเข้าประจำวัน page, not uploaded into the round —
  // see lib/roundStatementFiles.ts.
  bridged: boolean;
  transfers: number;
  amount: number;
  from: string | null;
  to: string | null;
  uploadedAt: string | null;
}

// One line read out of a bank statement, with everything the tab needs to
// decide whether it was really paying off a failed deduction.
export interface StatementTransferRow {
  id: string;
  memberNumber: string | null;
  accountNumber: string;
  amount: number;
  transferredAt: string | null;
  branch: string | null;
  description: string | null;
  // Set once staff say this money was for ซื้อหุ้น, ชำระหนี้, ฝากเงิน …
  excludedReason: string | null;
  // "slip" when the round took excludedReason from the member's own slip,
  // "staff" when a person chose it.
  reasonSource?: string | null;
  // True once staff have said directly who this money belongs to — a whole
  // or partial transfer moved to a different member — rather than it being
  // read off the account. See lib/statementSplitTransfer.ts.
  manualMemberNumber: boolean;
  // How much of this line staff moved to a carried debt (ชำระข้ามเดือน)
  // instead of counting it toward this round.
  carriedAmount: number;
  // A slip the member filed through the bot under some other purpose that
  // lines up with this transfer — a prompt to check, never a decision.
  slipHint: { category: string; amount: number; date: string } | null;
  // Other rounds counting this same bank line toward somebody's payment.
  // Empty on nearly every transfer; where it is not, one payment is settling
  // two months at once — see lib/roundDoubleCount.ts.
  alsoCountedIn: string[];
  // Set when this row is only one member's share of a bank line: the unit
  // that paid it, the line's whole amount, and how many members shared it —
  // see splitOriginsFor in lib/lineSplitStore.ts.
  // A unit passing on a deduction (lib/unitRemittance.ts): left out of what
  // a member the results file has as หักได้ paid.
  unitRemittance?: boolean;
  // The daily-page line this row was recorded from, when it is that line
  // whole ("line:<fingerprint>") — what "👤 ย้ายเป็นของสมาชิกอื่น" moves.
  recordedLineId?: string | null;
  splitFrom?: {
    payerName: string | null;
    total: number;
    memberCount: number;
    fromAccount: string | null;
  } | null;
  // The part staff cut out of another row ("ตัดยอดออก" — see
  // lib/transferSetAside.ts), left out of the round under what it was for.
  setAside?: boolean;
  // Where a hand-placed row came from — see lib/transferOrigin.ts.
  origin?: import("./transferOrigin").TransferOriginInfo | null;
}

// A deduction payment filed on the เงินเข้าประจำวัน page that the round never
// took in, because the member was already settled — see
// lib/unbridgedRecordings.ts. Shown beside the member, never counted.
export interface RecordedOutsideRow {
  id: string;
  memberNumber: string;
  amount: number;
  date: string;
  lineId: string;
  // Already paying carried debts (ชำระข้ามเดือน), and what is left for one.
  carried: number;
  available: number;
  // Sent by a unit's office rather than the member — see
  // isCollectedRemittance in lib/unbridgedRecordings.ts.
  fromUnit: boolean;
  // Parts booked under another category (lib/recordingAside.ts).
  asides: { id: string; amount: number; category: string }[];
  // Money that landed in another month (MMYY), and the round counting it
  // if any — see otherMonthRecordings in lib/unbridgedRecordings.ts.
  otherPeriod?: string;
  countedIn?: string | null;
  // A share of a unit's lump transfer — see lib/splitSharesOutside.ts.
  splitShare?: { payerName: string | null; lineAmount: number; memberNumber: string };
}

// A transfer that matched nobody on the round's list — money that arrived
// under an account number the หักไม่ได้ sheet doesn't carry.
export interface StatementUnmatchedRow {
  id: string;
  accountNumber: string;
  amount: number;
  carriedAmount: number;
  transferredAt: string | null;
  branch: string | null;
  description: string | null;
  // Who the daily page was told this account belongs to, when staff have
  // already recorded a payment from one of its lines. Null for an account
  // nobody has placed anywhere — see lib/recordedOwners.ts.
  recordedAs: { memberNumber: string; memberName: string | null; category: string | null } | null;
  // Who staff bound this account to, when the number they gave is in no list
  // at all — the shape of a typo, which keeps the row here rather than
  // letting it read as settled. Null on a row nobody has bound.
  boundTo: { memberNumber: string; memberName: string | null; inRoster: boolean } | null;
}

// A transfer whose paying account staff have already bound to a member, where
// that member is not on this round's หักไม่ได้ list. The round still cannot
// count it — they owe nothing here, so there is nothing to settle — but it is
// no longer money with no owner, and it leaves the list of work rather than
// sitting in it looking untouched. See lib/boundTransfers.ts.
export interface StatementOutsideRoundRow extends StatementUnmatchedRow {
  boundTo: { memberNumber: string; memberName: string | null; inRoster: boolean };
}

// One line of money arriving in a cooperative account, for the daily
// reconciliation against slips. Wider than StatementTransferRow: this counts
// counter deposits, ATM and the rest, not only transfers made in the app.
export interface DailyDepositRow {
  id: string;
  amount: number;
  postedAt: string | null;
  senderAccount: string | null;
  channel: string;
  branch: string;
  description: string;
  // Who the bank-account directory says the paying account belongs to.
  memberNumber: string | null;
  // The unit (payroll office) staff named for lines worded like this one,
  // when a line from it has been divided among its members before.
  payerName?: string | null;
  // The unit list row it came from, to rename it in place.
  payerId?: string | null;
  // The units sharing this line's wording, when several do (lib/linePayer.ts):
  // the line asks which one it is from rather than guessing.
  payerChoices?: { id: string; name: string }[];
  // How that unit was divided last time — offered as "แบ่งเหมือนครั้งก่อน",
  // which opens the division already filled in, waiting to be saved.
  lastSplit?: { members: number; total: number } | null;
  // Who sent it, as staff found at the bank before knowing the member
  // (lib/senderName.ts), and members registered under that name.
  senderName?: string | null;
  senderMatches?: { memberNumber: string; memberName: string }[];
  // For a unit's line nothing names yet: the one member of the newest round
  // owing exactly this amount — a guess for staff to check, not a match.
  suggestion?: { memberNumber: string; name: string | null; owed: number; roundLabel: string } | null;
  // A known unit's members, for a line of it the amount could not name —
  // each with this month's ยอดแจ้งหัก (or last month's amount) to pick by.
  unitPicks?: { memberNumber: string; name: string | null; amount: number | null }[] | null;
}

// A bank line staff divided among several members — one unit paying for its
// people in a single transfer (lib/unitPayer.ts).
export interface DailySplitDepositRow {
  id: string;
  amount: number;
  postedAt: string | null;
  branch: string;
  description: string;
  channel: string;
  payerName: string | null;
  parts: { memberNumber: string; amount: number; name: string | null }[];
}

// One slip a member filed through the bot — or, when statementLineId is set,
// a payment staff recorded from a bank line because no slip was ever sent.
export interface DailySlipRow {
  id: string;
  amount: number;
  date: string;
  memberNumber: string | null;
  memberFullName: string | null;
  category: string | null;
  // Read off the slip when it showed them: the time as "HH:MM" on the slip's
  // own clock, and the paying account exactly as printed, mask and all.
  transferTime: string | null;
  senderAccount: string | null;
  slipImageUrl: string | null;
  // The bank line a person recorded this from, when it was recorded that way.
  // null for a slip the member sent, which is nearly all of them.
  statementLineId: string | null;
}

// A statement line that is not a member paying in — the cooperative's own
// transfers, fees, pension postings. Kept visible rather than dropped.
export interface DailyOtherLineRow {
  id: string;
  amount: number;
  postedAt: string | null;
  txnCode: string;
  description: string;
  branch: string;
  // Reads like a unit's payroll office paying in — offered "เพิ่มเป็นหน่วยงาน".
  unitLine?: boolean;
  // The unit's name, when it is already on the list.
  payerName?: string | null;
  // The unit list row it came from, to rename it in place.
  payerId?: string | null;
  // The units sharing this line's wording, when several do (lib/linePayer.ts):
  // the line asks which one it is from rather than guessing.
  payerChoices?: { id: string; name: string }[];
}

// One line of the bank's statement, as the bank wrote it, plus the
// conclusion the daily reconciliation reached about it. Every stored line of
// the day appears here exactly once — see lib/statementDayView.ts.
export interface DailyStatementRow {
  id: string;
  postedAt: string | null;
  txnCode: string;
  description: string;
  amount: number;
  balance: number | null;
  account: string;
  branch: string;
  channel: string;
  senderAccount: string | null;
  status: "matched" | "knownPayer" | "unknownPayer" | "notMemberMoney";
  memberNumber: string | null;
  // Joined in from MemberRoster by memberNumber, falling back to the name on
  // the paired slip. Both null for a line nobody has been matched to.
  memberName: string | null;
  // The member's unit, which is who staff contact about an unclaimed payment.
  unitName: string | null;
  // รหัสสังกัด and หน่วยคุม, from the newest round list that carries them.
  // Optional: older clients and tests build rows without them.
  unitCode?: string | null;
  hCode?: string | null;
  // What the payment was for, off the slip that was paired with this line —
  // ฝากเงิน, ชำระหนี้, ซื้อหุ้น. Null while nothing has been paired with it,
  // which is most lines on a day nobody has worked through yet.
  category: string | null;
  // What the month's หักไม่ได้ round says this member still owes, when the
  // line has no slip and the member is on that round — see
  // lib/deductionMatch.ts. Null whenever there is nothing to compare.
  deduction: DeductionHint | null;
}

export interface DailyReconcileResult {
  date: string;
  // The newest หักไม่ได้ round, so the page can name it when saying that
  // something done here has not reached one. Null when no round exists.
  round: { period: string; label: string } | null;
  // The whole day in the bank's order, for reading against the statement
  // itself rather than by what the system concluded.
  statement: DailyStatementRow[];
  matched: {
    deposit: DailyDepositRow;
    slip: DailySlipRow;
    // How the pair was arrived at, strongest first. "staff" — a person
    // recorded the transaction from this exact bank line, so the pairing was
    // never inferred at all. "account" — the directory confirmed the payer.
    // "slipAccount" — the account printed on the slip agrees with the one the
    // bank named, which needs no directory. "time" — the amounts agree and
    // the two clocks are within the hour. "amount" — the amounts agree and
    // nothing else is known, which is a guess on a day holding more than one
    // payment that size.
    basis: "staff" | "account" | "slipAccount" | "time" | "amount";
    dayApart: boolean;
    // Minutes between the slip's clock and the bank's posting, when both are
    // known. null for every slip logged before the time was read.
    minutesApart: number | null;
  }[];
  // duplicateOf: the slip this one most likely repeats — same member, amount,
  // day and purpose (lib/slipDuplicates.ts). A hint for staff, not a verdict.
  slipsWithoutMoney: (DailySlipRow & {
    duplicateOf?: { slipId: string; matched: boolean; postedAt: string | null } | null;
  })[];
  depositsWithoutSlip: DailyDepositRow[];
  // Lines divided among several members, set apart from the pairing.
  splitDeposits: DailySplitDepositRow[];
  otherLines: DailyOtherLineRow[];
  totals: {
    depositCount: number;
    depositAmount: number;
    slipCount: number;
    slipAmount: number;
    matchedCount: number;
    matchedAmount: number;
  };
  // False when no statement covering this day has been uploaded yet — a
  // different thing from a day on which no money arrived.
  loaded: boolean;
}

// ชำระข้ามเดือน — see CarriedDebt in prisma/schema.prisma.
export interface CarriedDebtPaymentRow {
  id: string;
  amount: number;
  paidAt: string;
  method: "transfer" | "cash";
  // The open round the transfer was taken out of, when it was a transfer.
  roundLabel: string | null;
  accountNumber: string | null;
  note: string | null;
}

export interface CarriedDebtRow {
  id: string;
  sourceRoundId: string;
  sourceLabel: string;
  memberNumber: string;
  name: string;
  hCode: string | null;
  unitName: string | null;
  unitCode: string | null;
  accountNumber: string | null;
  amount: number;
  amountPaid: number;
  paidAt: string | null;
  status: "paid" | "overpaid" | "unpaid";
  payments: CarriedDebtPaymentRow[];
}

// A statement transfer that could be paying a carried debt — see
// lib/carriedDebtCandidates.ts.
export interface CarriedDebtCandidateRow {
  debtId: string;
  transferId: string;
  roundId: string;
  roundLabel: string;
  roundClosed: boolean;
  accountNumber: string;
  amount: number;
  transferredAt: string | null;
  sourceFile: string | null;
  available: number;
  spare: number;
  reason: "unplaced" | "collected" | "surplus" | "needed" | "awaiting";
  // Exactly that month's ยอดแจ้งหัก — possibly that month's own money.
  looksMonthly: boolean;
  // Staff put this line on the member in its round themselves.
  staffPlaced?: boolean;
  clear: boolean;
  suggested: number;
}

// A debtor's bank line that is on the daily page but in no round, which can
// pay a carried debt directly — see app/api/carried-debts/[id]/from-line.
export interface CarriedDebtLineCandidateRow {
  debtId: string;
  lineId: string;
  account: string;
  senderAccount: string | null;
  description: string;
  amount: number;
  postedAt: string | null;
  available: number;
  // The member still owes, or is still awaiting a result on, the open round
  // for the line's own month.
  contested: boolean;
  // Paired with the member's own slip on the daily page, not by account.
  bySlip: boolean;
  looksMonthly: boolean;
  // The open round of the month the line arrived in, when the member is on it.
  monthRound: { id: string | null; label: string | null } | null;
  clear: boolean;
  suggested: number;
  // Where the part of the line already used went — possibly another
  // member's debt entirely.
  usedBy?: { debtId: string; memberNumber: string; name: string; sourceLabel: string; amount: number }[];
}

// "t:<transferId>" for a round's transfer, "l:<lineId>" for a daily line.
export interface CarriedDebtPlanRow {
  debtId: string;
  source: string;
  amount: number;
}
