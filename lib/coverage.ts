import type { CoverageChange } from "./coverageEnrollments";
// ประกันและหลักประกัน — what stands behind a member's debt.
//
// The cooperative's question is "if this member died tomorrow, would what is
// paid out cover what they owe?". What is paid out comes from five places:
//
//   หุ้น                the member's own share capital
//   ทุนประกันชีวิต      the group life policy (ทิพยประกันชีวิต)
//   ฌาปนกิจ            each cremation association the member belongs to
//                       themselves — a relative's membership pays the
//                       relative's family, not this debt, so it never counts
//   สวัสดิการสหกรณ์      งวดหุ้น × 2,500 from 20 instalments on, capped at 500,000
//
// The amounts per association and the welfare rate belong to the import round
// (CoverageSnapshot), not to this file, so a change of rate is a setting and
// an older round keeps adding up the way it did.

export interface CoverageRates {
  benefitSok: number;
  benefitScs: number;
  benefitSst: number;
  benefitSsk: number;
  welfarePerPeriod: number;
  welfareCap: number;
  // The fewest share instalments that earn welfare at all (20). Absent on
  // rates from before it existed: none.
  welfareMinPeriods?: number;
  // สสค.'s benefit, from its latest member list (lib/sscRoster.ts); 0 when
  // none has been imported.
  benefitSsc?: number;
}

export const DEFAULT_RATES: CoverageRates = {
  benefitSok: 600000,
  benefitScs: 600000,
  benefitSst: 450000,
  benefitSsk: 350000,
  welfarePerPeriod: 2500,
  welfareCap: 500000,
  welfareMinPeriods: 20,
};

// The cooperative's welfare on a member's death: so much per share
// instalment, from the minimum number of instalments on, up to the cap —
// 20 instalments and up × 2,500, at most 500,000.
export function welfareOf(
  sharePeriods: number | null | undefined,
  rates: Pick<CoverageRates, "welfarePerPeriod" | "welfareCap" | "welfareMinPeriods">
): { amount: number; capped: boolean; belowMin: boolean } {
  const periods = Math.max(0, sharePeriods ?? 0);
  const belowMin = periods < (rates.welfareMinPeriods ?? 0);
  const raw = belowMin ? 0 : periods * rates.welfarePerPeriod;
  return { amount: Math.min(raw, rates.welfareCap), capped: raw > rates.welfareCap, belowMin };
}

export interface CoverageInput {
  memberNumber: string;
  memberName: string | null;
  unitName: string | null;
  gender: string | null;
  age: number | null;
  sharePeriods: number | null;
  shares: number;
  debt: number | null;
  insuredSum: number;
  premium: number;
  premiumDeducted: boolean | null;
  hasSok: boolean;
  hasScs: boolean;
  hasSst: boolean;
  hasSsk: boolean;
  relativeCount: number;
  relativeFees: number;
  debtStatus: string | null;
  undeducted: string | null;
  // Applications and cancellations recorded since the yearly file
  // (lib/coverageEnrollments.ts); absent when the file is shown on its own.
  changes?: CoverageChange[];
  notInFile?: boolean;
  // With the monthly share-and-debt report laid over the file
  // (lib/shareDebt.ts): the file's own figures, and whether the report
  // left the member out.
  fileShares?: number;
  fileDebt?: number | null;
  notInShareReport?: boolean;
  // A member in their own right of สสค., from its member list.
  hasSsc?: boolean;
}

export interface Collateral {
  shares: number;
  insuredSum: number;
  cremation: number;
  welfare: number;
  welfareCapped: boolean;
  total: number;
  debt: number;
  // total − debt. Negative is a shortfall.
  margin: number;
  associations: number;
}

export type CoverageRow = CoverageInput & Collateral;

const round2 = (x: number) => Math.round(x * 100) / 100;

export function computeCollateral(m: CoverageInput, rates: CoverageRates = DEFAULT_RATES): Collateral {
  const cremation =
    (m.hasSok ? rates.benefitSok : 0) +
    (m.hasScs ? rates.benefitScs : 0) +
    (m.hasSst ? rates.benefitSst : 0) +
    (m.hasSsk ? rates.benefitSsk : 0) +
    (m.hasSsc ? (rates.benefitSsc ?? 0) : 0);
  const w = welfareOf(m.sharePeriods, rates);
  const welfare = w.amount;
  const shares = m.shares || 0;
  const total = round2(shares + m.insuredSum + cremation + welfare);
  const debt = m.debt ?? 0;
  return {
    shares,
    insuredSum: m.insuredSum,
    cremation,
    welfare,
    welfareCapped: w.capped,
    total,
    debt,
    margin: round2(total - debt),
    associations: [m.hasSok, m.hasScs, m.hasSst, m.hasSsk, m.hasSsc].filter(Boolean).length,
  };
}

// What the file's "รายการที่หักไม่ได้" says could not be taken from the
// member: the insurance premium, a cremation association's fee, relatives'
// fees. Written as space-separated words — "สสอค สสชสอ ญาติ 2 ราย".
export type AssocKey = "hasSok" | "hasScs" | "hasSst" | "hasSsk";
const UNDEDUCTED_ASSOC: Record<string, AssocKey> = {
  สสอค: "hasSok",
  สสชสอ: "hasScs",
  สสสท: "hasSst",
  สสสก: "hasSsk",
};

export interface Undeducted {
  premium: boolean;
  associations: AssocKey[];
  relatives: number;
}

export function parseUndeducted(value: string | null | undefined): Undeducted {
  const text = (value ?? "").replace(/\./g, "");
  const associations = Object.entries(UNDEDUCTED_ASSOC)
    .filter(([word]) => new RegExp(`(^|\\s)${word}(\\s|$)`).test(text))
    .map(([, key]) => key);
  const relatives = Number(/ญาติ\s*(\d+)/.exec(text)?.[1] ?? (/ญาติ/.test(text) ? 1 : 0));
  return { premium: /ประกัน/.test(text), associations, relatives };
}

export const cremationUndeducted = (r: { undeducted: string | null }) =>
  parseUndeducted(r.undeducted).associations.length > 0;

export function withCollateral(m: CoverageInput, rates: CoverageRates): CoverageRow {
  return { ...m, ...computeCollateral(m, rates) };
}

// The age bands the cooperative and the insurer both count by: the insurer's
// limits fall at 70 (new members), 75 (new members, capped sum) and 80
// (continuing cover), so those are band edges.
export const AGE_BANDS: { label: string; from: number; to: number }[] = [
  { label: "20–30", from: 0, to: 30 },
  { label: "31–40", from: 31, to: 40 },
  { label: "41–50", from: 41, to: 50 },
  { label: "51–60", from: 51, to: 60 },
  { label: "61–70", from: 61, to: 70 },
  { label: "71–75", from: 71, to: 75 },
  { label: "76–80", from: 76, to: 80 },
  { label: "81 ขึ้นไป", from: 81, to: 200 },
];

export interface CoverageFilters {
  search?: string;
  ageFrom?: number | null;
  ageTo?: number | null;
  units?: string[];
  status?: "short" | "ok" | "";
  premium?: "ok" | "fail" | "";
  associations?: number | null;
  // Holds the group life policy (ทุนประกัน > 0), or only belongs to a
  // cremation association. The 2569 file lists both; the tab is about the
  // first, so that is what it opens on.
  insured?: "yes" | "no" | "";
  // From "รายการที่หักไม่ได้": anything at all, a cremation association's fee,
  // relatives' fees, or the insurance premium.
  undeducted?: "any" | "cremation" | "relative" | "premium" | "";
  // Only members with an application or cancellation since the file.
  changed?: boolean;
}

export const isInsured = (r: { insuredSum: number }) => r.insuredSum > 0;

export function filterCoverage(rows: CoverageRow[], f: CoverageFilters): CoverageRow[] {
  const q = f.search?.trim().toLowerCase().replace(/\s+/g, "") ?? "";
  const units = f.units?.length ? new Set(f.units) : null;
  return rows.filter((r) => {
    if (q) {
      const name = (r.memberName ?? "").toLowerCase().replace(/\s+/g, "");
      if (!r.memberNumber.includes(q) && !name.includes(q)) return false;
    }
    if (f.ageFrom != null && (r.age == null || r.age < f.ageFrom)) return false;
    if (f.ageTo != null && (r.age == null || r.age > f.ageTo)) return false;
    if (units && !units.has(r.unitName ?? "")) return false;
    if (f.status === "short" && !(r.margin < 0)) return false;
    if (f.status === "ok" && r.margin < 0) return false;
    if (f.premium === "ok" && r.premiumDeducted !== true) return false;
    if (f.premium === "fail" && r.premiumDeducted !== false) return false;
    if (f.associations != null && r.associations !== f.associations) return false;
    if (f.insured === "yes" && !isInsured(r)) return false;
    if (f.insured === "no" && isInsured(r)) return false;
    if (f.changed && !(r.changes?.length)) return false;
    if (f.undeducted) {
      const u = parseUndeducted(r.undeducted);
      if (f.undeducted === "any" && !r.undeducted) return false;
      if (f.undeducted === "cremation" && u.associations.length === 0) return false;
      if (f.undeducted === "relative" && u.relatives === 0) return false;
      if (f.undeducted === "premium" && !u.premium) return false;
    }
    return true;
  });
}

export type CoverageSort = "margin" | "debt" | "insured" | "age" | "member";

export function sortCoverage(rows: CoverageRow[], sort: CoverageSort = "margin"): CoverageRow[] {
  const out = [...rows];
  const byMember = (a: CoverageRow, b: CoverageRow) =>
    a.memberNumber.localeCompare(b.memberNumber, undefined, { numeric: true });
  switch (sort) {
    case "debt":
      return out.sort((a, b) => b.debt - a.debt || byMember(a, b));
    case "insured":
      return out.sort((a, b) => b.insuredSum - a.insuredSum || byMember(a, b));
    case "age":
      return out.sort((a, b) => (b.age ?? -1) - (a.age ?? -1) || byMember(a, b));
    case "member":
      return out.sort(byMember);
    default:
      // Worst shortfall first: the list is for finding who to look at.
      return out.sort((a, b) => a.margin - b.margin || byMember(a, b));
  }
}

export interface CoverageTotals {
  count: number;
  shares: number;
  debt: number;
  insuredSum: number;
  cremation: number;
  welfare: number;
  total: number;
  margin: number;
}

export function totals(rows: CoverageRow[]): CoverageTotals {
  const t: CoverageTotals = { count: 0, shares: 0, debt: 0, insuredSum: 0, cremation: 0, welfare: 0, total: 0, margin: 0 };
  for (const r of rows) {
    t.count += 1;
    t.shares += r.shares;
    t.debt += r.debt;
    t.insuredSum += r.insuredSum;
    t.cremation += r.cremation;
    t.welfare += r.welfare;
    t.total += r.total;
    t.margin += r.margin;
  }
  for (const k of ["shares", "debt", "insuredSum", "total", "margin"] as const) t[k] = round2(t[k]);
  return t;
}

export interface CoverageSummary {
  // Everything below is about members who hold the life policy.
  all: CoverageTotals;
  // In the file without a policy: cremation associations only.
  uninsured: CoverageTotals;
  withDebt: CoverageTotals;
  noDebt: CoverageTotals;
  enough: CoverageTotals;
  short: CoverageTotals;
  premiumFailed: number;
  // Across the whole file, policy holder or not: a cremation fee is owed
  // either way.
  cremationFailed: number;
  // Members with an application or cancellation since the file, and those of
  // them the file does not hold at all.
  changedSinceFile: number;
  newSinceFile: number;
  notInShareReport: number;
  bands: (CoverageTotals & { label: string; from: number; to: number; shortCount: number; shortMargin: number })[];
}

export function summarize(allRows: CoverageRow[]): CoverageSummary {
  const rows = allRows.filter(isInsured);
  const short = rows.filter((r) => r.margin < 0);
  return {
    all: totals(rows),
    uninsured: totals(allRows.filter((r) => !isInsured(r))),
    withDebt: totals(rows.filter((r) => r.debt > 0)),
    noDebt: totals(rows.filter((r) => r.debt <= 0)),
    enough: totals(rows.filter((r) => r.margin >= 0)),
    short: totals(short),
    premiumFailed: rows.filter((r) => r.premiumDeducted === false).length,
    cremationFailed: allRows.filter(cremationUndeducted).length,
    changedSinceFile: allRows.filter((r) => r.changes?.length).length,
    newSinceFile: allRows.filter((r) => r.notInFile).length,
    notInShareReport: rows.filter((r) => r.notInShareReport ?? r.debtStatus === "ไม่มีในรายงานหุ้นหนี้").length,
    bands: AGE_BANDS.map((b) => {
      const inBand = rows.filter((r) => r.age != null && r.age >= b.from && r.age <= b.to);
      const s = inBand.filter((r) => r.margin < 0);
      return {
        ...b,
        ...totals(inBand),
        shortCount: s.length,
        shortMargin: round2(s.reduce((acc, r) => acc + r.margin, 0)),
      };
    }),
  };
}

export function parseFilters(params: URLSearchParams): CoverageFilters {
  const int = (k: string) => {
    const v = params.get(k);
    if (v == null || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const status = params.get("status");
  const premium = params.get("premium");
  return {
    search: params.get("search") ?? "",
    ageFrom: int("ageFrom"),
    ageTo: int("ageTo"),
    units: params.getAll("unit").filter(Boolean),
    status: status === "short" || status === "ok" ? status : "",
    premium: premium === "ok" || premium === "fail" ? premium : "",
    associations: int("assoc"),
    // Everyone unless narrowed: the list opens on the whole file.
    insured: params.get("insured") === "yes" ? "yes" : params.get("insured") === "no" ? "no" : "",
    undeducted: (["any", "cremation", "relative", "premium"] as const).find((v) => v === params.get("undeducted")) ?? "",
    changed: params.get("changed") === "1",
  };
}
