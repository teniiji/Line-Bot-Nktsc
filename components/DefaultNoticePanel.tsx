"use client";

import { useEffect, useRef, useState } from "react";
import MemberSearchInput from "@/components/MemberSearchInput";
import { paperContractNo } from "@/lib/loanContractImport";
import {
  contractLabelFromReport,
  guarantorGroups,
  longThaiDate,
  money,
  monthYear,
  noticeProblems,
  shortThaiDate,
  splitByPayment,
  type NoticeInput,
} from "@/lib/defaultNotice";

// หนังสือบอกกล่าวผิดนัดชำระหนี้ for one member who could not be deducted —
// the borrower's letter and one for each group of guarantors, as a Word
// file in the legal desk's form (lib/defaultNotice.ts, lib/defaultNoticeDocx.ts).
//
// What the system knows comes filled in: the months still owed and their
// amounts, the contracts and balances from the latest share-and-debt
// report. What it does not — the contract numbers and dates as written on
// paper, the amounts lent, how each month splits between contracts, the
// guarantors — is typed in from the main program.

interface ReportContract {
  type: string;
  contractNo: string | null;
  payment: number | null;
  balance: number;
}

interface Prefill {
  memberNumber: string;
  name: string | null;
  unitName: string | null;
  report: { label: string; asOf: string } | null;
  contracts: ReportContract[];
  months: { period: string; label: string; amount: number; source: "round" | "carried" }[];
  // From the main program's guarantor list (คนค้ำประกันสัญญา.xlsx).
  guarantors: { memberNumber: string; name: string; contractNos: string[] }[];
  shareSecured: string[];
  guarantorImport: { fileName: string | null; createdAt: string } | null;
  // From the main program's contract list (หนี้คงเหลือ.xlsx).
  contractDetails: { contractNo: string; approvedAt: string | null; approvedAmount: number | null; balance: number | null }[];
  contractImport: { fileName: string | null; createdAt: string } | null;
  contractsFromList: boolean;
}

interface FormContract {
  id: string;
  include: boolean;
  label: string;
  // As the system numbers it (สป620640), to find its guarantors by.
  systemNo?: string;
  // As the letter writes it (640/2562).
  contractNo: string;
  contractDate: string;
  loanAmount: string;
  balance: string;
  rate: string;
  payment: number | null;
}

interface FormMonth {
  key: string;
  label: string;
  period: string;
  systemAmount: number | null;
  amounts: Record<string, string>;
}

interface FormGuarantor {
  key: string;
  name: string;
  // From the guarantor list; empty for one typed in.
  memberNumber?: string;
  contractIds: string[];
}

interface ImportInfo {
  fileName: string | null;
  rows: number;
  contracts?: number;
  createdAt: string;
}

// One of the main program's lists, loaded whole: what is loaded now, and a
// file to replace it with.
function ProgramFileImport({
  label,
  endpoint,
  describe,
  done,
}: {
  label: string;
  endpoint: string;
  describe: (last: ImportInfo) => string;
  done: (last: ImportInfo) => string;
}) {
  const [last, setLast] = useState<ImportInfo | null | undefined>(undefined);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    fetch(endpoint)
      .then((r) => r.json())
      .then((b) => setLast(b.last ?? null))
      .catch(() => setLast(null));
  }, [endpoint]);

  const upload = async () => {
    if (!file) return;
    setBusy(true);
    setMessage(null);
    try {
      const data = new FormData();
      data.append("file", file);
      const res = await fetch(endpoint, { method: "POST", body: data });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessage({ ok: false, text: body.error || "นำเข้าไม่สำเร็จ" });
        return;
      }
      setLast(body.import);
      setFile(null);
      setMessage({ ok: true, text: done(body.import) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2 rounded bg-slate-50 px-2 py-1.5 text-xs">
      <span className="text-slate-600">
        {label}: {last === undefined ? "…" : last ? describe(last) : "ยังไม่ได้นำเข้า"}
      </span>
      <input type="file" accept=".xlsx,.xls" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-xs" aria-label={label} />
      <button
        type="button"
        onClick={upload}
        disabled={!file || busy}
        className="px-2 py-1 rounded border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-50"
      >
        {busy ? "กำลังนำเข้า…" : "นำเข้า"}
      </button>
      {message && (
        <span role={message.ok ? "status" : "alert"} className={message.ok ? "text-emerald-700" : "text-red-700"}>
          {message.text}
        </span>
      )}
    </div>
  );
}

const thaiDateTime = (iso: string) =>
  new Date(iso).toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok" });

const SIGNER_KEY = "nktsc-default-notice-signer";
const DEFAULT_SIGNER = {
  signerName: "นางจิรัชญา รัตนะ",
  signerTitle: "ผู้จัดการสหกรณ์ออมทรัพย์ครูหนองคาย จำกัด",
  contact: "ฝ่ายนิติการ โทร. 0-4241-1334",
};

const num = (s: string): number | null => {
  const n = Number(String(s).replace(/,/g, "").trim());
  return s.trim() && Number.isFinite(n) ? n : null;
};
const todayIso = () => new Date().toISOString().slice(0, 10);
const nextMonth15 = () => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 15)).toISOString().slice(0, 10);
};
let seq = 0;
const key = () => `k${++seq}`;

const input = "border border-slate-300 rounded px-2 py-1 text-sm";

// A member to open the form on, from a row of the carried-debt list. The
// nonce makes pressing the same row twice open it again.
export interface NoticeRequest {
  memberNumber: string;
  nonce: number;
}

export default function DefaultNoticePanel({ request = null }: { request?: NoticeRequest | null } = {}) {
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const [memberInput, setMemberInput] = useState("");
  const [prefill, setPrefill] = useState<Prefill | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [borrowerName, setBorrowerName] = useState("");
  const [contracts, setContracts] = useState<FormContract[]>([]);
  const [months, setMonths] = useState<FormMonth[]>([]);
  const [guarantors, setGuarantors] = useState<FormGuarantor[]>([]);
  const [letterNo, setLetterNo] = useState(`/${new Date().getFullYear() + 543}`);
  const [letterDate, setLetterDate] = useState(monthYear(todayIso()));
  const [asOf, setAsOf] = useState("");
  const [dueIso, setDueIso] = useState(nextMonth15());
  const [signer, setSigner] = useState(DEFAULT_SIGNER);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(SIGNER_KEY);
      if (saved) setSigner({ ...DEFAULT_SIGNER, ...JSON.parse(saved) });
    } catch {
      // private window: the defaults stand
    }
  }, []);
  const updateSigner = (patch: Partial<typeof DEFAULT_SIGNER>) => {
    const next = { ...signer, ...patch };
    setSigner(next);
    try {
      localStorage.setItem(SIGNER_KEY, JSON.stringify(next));
    } catch {
      // not remembered, still used
    }
  };

  const included = contracts.filter((c) => c.include);

  // A month's system amount spread over the ticked contracts by what each
  // asks per installment — overwritten from the main program where it differs.
  const splitMonth = (m: FormMonth, list: FormContract[]): FormMonth => {
    if (m.systemAmount == null) return m;
    const parts = splitByPayment(m.systemAmount, list.map((c) => ({ id: c.id, payment: c.payment })));
    return { ...m, amounts: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, String(v)])) };
  };

  const load = async (which?: string) => {
    const member = (which ?? memberInput).trim();
    if (!member) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/default-notice?member=${encodeURIComponent(member)}`);
      const body = await res.json();
      if (!res.ok) {
        setError(body.error || "โหลดข้อมูลไม่สำเร็จ");
        return;
      }
      const p = body as Prefill;
      const detailOf = new Map((p.contractDetails ?? []).map((d) => [d.contractNo, d]));
      const list: FormContract[] = p.contracts.map((c, i) => {
        const d = c.contractNo ? detailOf.get(c.contractNo) : undefined;
        return {
          id: `c${i}`,
          include: c.balance > 0,
          label: contractLabelFromReport(c.type, c.contractNo),
          systemNo: c.contractNo ?? undefined,
          contractNo: c.contractNo ? paperContractNo(c.contractNo) : "",
          contractDate: d?.approvedAt ? longThaiDate(d.approvedAt) : "",
          loanAmount: d?.approvedAmount != null ? String(d.approvedAmount) : "",
          balance: String(c.balance),
          rate: "5.25",
          payment: c.payment,
        };
      });
      const ticked = list.filter((c) => c.include);
      setPrefill(p);
      setBorrowerName(p.name ?? "");
      setContracts(list);
      setMonths(
        p.months.map((m) =>
          splitMonth({ key: key(), label: m.label, period: m.period, systemAmount: m.amount, amounts: {} }, ticked)
        )
      );
      // The guarantors from the main program's list, each ticked on the
      // contracts they stand behind; an empty row to type into otherwise.
      const idOf = new Map(list.map((c) => [c.systemNo ?? c.contractNo, c.id]));
      const fromList = (p.guarantors ?? []).map((g) => ({
        key: key(),
        name: g.name,
        memberNumber: g.memberNumber,
        contractIds: g.contractNos.flatMap((no) => idOf.get(no) ?? []),
      }));
      setGuarantors(fromList.length ? fromList : [{ key: key(), name: "", contractIds: ticked.map((c) => c.id) }]);
      setAsOf(p.report ? shortThaiDate(p.report.asOf) : "");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!request) return;
    setOpen(true);
    setMemberInput(request.memberNumber);
    void load(request.memberNumber);
    panel.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    // Only a new request opens the form; load reads the rest as it is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request?.nonce]);

  const setContract = (id: string, patch: Partial<FormContract>) =>
    setContracts((cs) => cs.map((c) => (c.id === id ? { ...c, ...patch } : c)));

  const toggleContract = (id: string) => {
    const next = contracts.map((c) => (c.id === id ? { ...c, include: !c.include } : c));
    setContracts(next);
    const ticked = next.filter((c) => c.include);
    setMonths((ms) => ms.map((m) => splitMonth(m, ticked)));
  };

  const addContract = () =>
    setContracts((cs) => [
      ...cs,
      { id: `m${key()}`, include: true, label: "เงินกู้สามัญ", contractNo: "", contractDate: "", loanAmount: "", balance: "", rate: "5.25", payment: null },
    ]);

  const noticeInput: NoticeInput = {
      memberNumber: prefill?.memberNumber ?? memberInput.trim(),
      borrowerName,
      letterNo,
      letterDate,
      asOf,
      dueDate: longThaiDate(dueIso),
      contracts: included.map((c) => ({
        id: c.id,
        label: c.label,
        contractNo: c.contractNo,
        contractDate: c.contractDate,
        loanAmount: num(c.loanAmount),
        balance: num(c.balance),
        rate: num(c.rate),
      })),
      months: months.map((m) => ({
        period: m.period,
        label: m.label,
        amounts: Object.fromEntries(included.map((c) => [c.id, num(m.amounts[c.id] ?? "") ?? 0])),
      })),
      guarantors: guarantors.map((g) => ({ name: g.name, contractIds: g.contractIds })),
      ...signer,
  };
  const problems = noticeProblems(noticeInput);
  const groups = guarantorGroups(noticeInput.guarantors, noticeInput.contracts);
  const monthTotal = (m: FormMonth) => included.reduce((s, c) => s + (num(m.amounts[c.id] ?? "") ?? 0), 0);

  const download = async () => {
    setDownloading(true);
    setError(null);
    try {
      const res = await fetch("/api/default-notice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(noticeInput),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setError(body.error || "สร้างหนังสือไม่สำเร็จ");
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `แจ้งผิดนัด_${noticeInput.memberNumber}_${borrowerName.trim()}.docx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <section ref={panel} className="bg-white rounded-lg shadow mb-4">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full text-left px-4 py-3 font-semibold flex items-center justify-between"
        aria-expanded={open}
      >
        <span>📄 หนังสือแจ้งผิดนัดชำระหนี้ (ผู้กู้ + ผู้ค้ำประกัน)</span>
        <span className="text-slate-400 text-sm">{open ? "▾" : "▸"}</span>
      </button>
      {open && (
        <div className="px-4 pb-4 space-y-4 text-sm">
          <p className="text-xs text-slate-500">
            เลือกสมาชิก ระบบใส่เดือนที่หักไม่ได้ ยอดค้าง สัญญาจากรายงานหุ้นหนี้ และผู้ค้ำประกันจากไฟล์ผู้ค้ำให้ — กรอกวันที่/วงเงินของสัญญา
            และยอดแยกรายสัญญาจากโปรแกรมสหกรณ์ แล้วดาวน์โหลดเป็นไฟล์ Word (หนังสือผู้กู้ 1 ฉบับ และผู้ค้ำแต่ละกลุ่ม)
          </p>
          <div className="space-y-1">
            <ProgramFileImport
              label="ไฟล์ผู้ค้ำประกัน (คนค้ำประกันสัญญา)"
              endpoint="/api/loan-guarantors"
              describe={(l) => `${l.fileName ?? ""} · ${(l.contracts ?? 0).toLocaleString("th-TH")} สัญญา · นำเข้า ${thaiDateTime(l.createdAt)}`}
              done={(l) => `นำเข้าผู้ค้ำประกัน ${l.rows.toLocaleString("th-TH")} รายการ ของ ${(l.contracts ?? 0).toLocaleString("th-TH")} สัญญาแล้ว`}
            />
            <ProgramFileImport
              label="ไฟล์สัญญา (หนี้คงเหลือ — วันที่/วงเงินอนุมัติ)"
              endpoint="/api/loan-contracts"
              describe={(l) => `${l.fileName ?? ""} · ${l.rows.toLocaleString("th-TH")} สัญญา · นำเข้า ${thaiDateTime(l.createdAt)}`}
              done={(l) => `นำเข้าสัญญา ${l.rows.toLocaleString("th-TH")} สัญญาแล้ว`}
            />
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <MemberSearchInput
                value={memberInput}
                onChange={setMemberInput}
                className={`${input} w-64`}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void load();
                }}
              />
            </div>
            <button
              type="button"
              onClick={() => load()}
              disabled={loading || !memberInput.trim()}
              className="px-3 py-1.5 rounded bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {loading ? "กำลังโหลด…" : "ดึงข้อมูล"}
            </button>
          </div>
          {error && (
            <p role="alert" className="text-red-700 bg-red-50 rounded px-2 py-1">
              {error}
            </p>
          )}

          {prefill && (
            <>
              <div className="grid gap-2 sm:grid-cols-3">
                <label>
                  <span className="block text-slate-600 mb-1">ผู้กู้</span>
                  <input value={borrowerName} onChange={(e) => setBorrowerName(e.target.value)} className={`${input} w-full`} />
                </label>
                <label>
                  <span className="block text-slate-600 mb-1">ที่ (เลขหนังสือ)</span>
                  <input value={letterNo} onChange={(e) => setLetterNo(e.target.value)} className={`${input} w-full`} />
                </label>
                <label>
                  <span className="block text-slate-600 mb-1">ลงวันที่หนังสือ</span>
                  <input value={letterDate} onChange={(e) => setLetterDate(e.target.value)} className={`${input} w-full`} />
                </label>
                <label>
                  <span className="block text-slate-600 mb-1">ยอดหนี้คงเหลือ ณ วันที่</span>
                  <input value={asOf} onChange={(e) => setAsOf(e.target.value)} placeholder="30 เม.ย.2569" className={`${input} w-full`} />
                  {prefill.report && <span className="text-xs text-slate-400">จากรายงาน {prefill.report.label}</span>}
                </label>
                <label>
                  <span className="block text-slate-600 mb-1">ให้ชำระภายในวันที่</span>
                  <input type="date" value={dueIso} onChange={(e) => setDueIso(e.target.value)} className={`${input} w-full`} />
                  <span className="text-xs text-slate-400">{longThaiDate(dueIso)}</span>
                </label>
              </div>

              <div>
                <p className="font-medium mb-1">สัญญาที่ผิดนัด</p>
                <p className="text-xs text-slate-500 mb-1">
                  {prefill.contractsFromList
                    ? "ไม่พบสมาชิกนี้ในรายงานหุ้นหนี้ล่าสุด — สัญญาและยอดคงเหลือมาจากไฟล์สัญญา (หนี้คงเหลือ)"
                    : prefill.contractImport
                      ? `เลขที่ วันที่ และวงเงินสัญญาจากไฟล์สัญญา ${prefill.contractImport.fileName ?? ""} (นำเข้า ${thaiDateTime(prefill.contractImport.createdAt)}) — ตรวจแล้วแก้ได้`
                      : "ยังไม่ได้นำเข้าไฟล์สัญญา (หนี้คงเหลือ) — กรอกวันที่และวงเงินเอง หรือนำเข้าไฟล์ด้านบน"}
                </p>
                {contracts.length === 0 && (
                  <p className="text-xs text-amber-700">ไม่พบสัญญาของสมาชิกนี้ในรายงานหุ้นหนี้ล่าสุด — เพิ่มสัญญาเอง</p>
                )}
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-xs text-slate-500 text-left">
                      <tr>
                        <th className="py-1"></th>
                        <th>ประเภท (ตามสัญญา)</th>
                        <th>เลขที่สัญญา</th>
                        <th>ลงวันที่</th>
                        <th className="text-right">วงเงินกู้</th>
                        <th className="text-right">ต้นเงินคงเหลือ</th>
                        <th className="text-right">ดอกเบี้ย %</th>
                      </tr>
                    </thead>
                    <tbody>
                      {contracts.map((c) => (
                        <tr key={c.id} className={`border-t border-slate-100 ${c.include ? "" : "text-slate-400"}`}>
                          <td className="py-1 pr-1">
                            <input type="checkbox" checked={c.include} onChange={() => toggleContract(c.id)} aria-label="ใส่ในหนังสือ" />
                          </td>
                          <td className="pr-1">
                            <input value={c.label} onChange={(e) => setContract(c.id, { label: e.target.value })} className={`${input} w-44`} />
                          </td>
                          <td className="pr-1">
                            <input value={c.contractNo} onChange={(e) => setContract(c.id, { contractNo: e.target.value })} placeholder="640/2562" className={`${input} w-28`} />
                            {c.systemNo && c.systemNo !== c.contractNo && <span className="block text-xs text-slate-400">{c.systemNo}</span>}
                          </td>
                          <td className="pr-1">
                            <input value={c.contractDate} onChange={(e) => setContract(c.id, { contractDate: e.target.value })} placeholder="31 พฤษภาคม 2562" className={`${input} w-40`} />
                          </td>
                          <td className="pr-1 text-right">
                            <input inputMode="decimal" value={c.loanAmount} onChange={(e) => setContract(c.id, { loanAmount: e.target.value })} className={`${input} w-28 text-right`} />
                          </td>
                          <td className="pr-1 text-right">
                            <input inputMode="decimal" value={c.balance} onChange={(e) => setContract(c.id, { balance: e.target.value })} className={`${input} w-28 text-right`} />
                          </td>
                          <td className="text-right">
                            <input inputMode="decimal" value={c.rate} onChange={(e) => setContract(c.id, { rate: e.target.value })} className={`${input} w-16 text-right`} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <button type="button" onClick={addContract} className="mt-1 text-xs text-blue-700 hover:underline">
                  + เพิ่มสัญญา
                </button>
              </div>

              <div>
                <div className="flex flex-wrap items-baseline justify-between gap-2 mb-1">
                  <p className="font-medium">งวดที่ผิดนัด (ต้น+ดอกเบี้ย)</p>
                  {included.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setMonths((ms) => ms.map((m) => splitMonth(m, included)))}
                      className="text-xs text-blue-700 hover:underline"
                      title="แบ่งยอดค้างของระบบตามสัดส่วนยอดชำระ/งวดของแต่ละสัญญา — แก้ตามโปรแกรมสหกรณ์ได้"
                    >
                      แบ่งยอดใหม่ตามยอดชำระ/งวด
                    </button>
                  )}
                </div>
                {months.length === 0 && (
                  <p className="text-xs text-amber-700">ไม่พบยอดค้างของสมาชิกนี้ในรอบหักไม่ได้หรือชำระข้ามเดือน — เพิ่มงวดเอง</p>
                )}
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-xs text-slate-500 text-left">
                      <tr>
                        <th className="py-1">งวดเดือน</th>
                        {included.map((c) => (
                          <th key={c.id} className="text-right">
                            {c.label.replace(/^เงินกู้/, "")}
                          </th>
                        ))}
                        <th className="text-right">รวม</th>
                        <th className="text-right">ยอดค้างในระบบ</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {months.map((m) => {
                        const total = monthTotal(m);
                        const off = m.systemAmount != null && Math.abs(total - m.systemAmount) > 0.005;
                        return (
                          <tr key={m.key} className="border-t border-slate-100">
                            <td className="py-1 pr-1">
                              <input
                                value={m.label}
                                onChange={(e) => setMonths((ms) => ms.map((x) => (x.key === m.key ? { ...x, label: e.target.value } : x)))}
                                placeholder="ต.ค.2568"
                                className={`${input} w-24`}
                              />
                            </td>
                            {included.map((c) => (
                              <td key={c.id} className="pr-1 text-right">
                                <input
                                  inputMode="decimal"
                                  value={m.amounts[c.id] ?? ""}
                                  onChange={(e) =>
                                    setMonths((ms) =>
                                      ms.map((x) => (x.key === m.key ? { ...x, amounts: { ...x.amounts, [c.id]: e.target.value } } : x))
                                    )
                                  }
                                  className={`${input} w-28 text-right`}
                                />
                              </td>
                            ))}
                            <td className="text-right num">{money(total)}</td>
                            <td className={`text-right num ${off ? "text-amber-700" : "text-slate-400"}`} title={off ? "รวมไม่ตรงกับยอดค้างในระบบ" : undefined}>
                              {m.systemAmount != null ? money(m.systemAmount) : "—"}
                            </td>
                            <td className="text-right">
                              <button
                                type="button"
                                onClick={() => setMonths((ms) => ms.filter((x) => x.key !== m.key))}
                                className="text-xs text-slate-400 hover:text-red-600"
                              >
                                ลบ
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <button
                  type="button"
                  onClick={() => setMonths((ms) => [...ms, { key: key(), label: "", period: "", systemAmount: null, amounts: {} }])}
                  className="mt-1 text-xs text-blue-700 hover:underline"
                >
                  + เพิ่มงวด
                </button>
              </div>

              <div>
                <p className="font-medium mb-1">ผู้ค้ำประกัน</p>
                <p className="text-xs text-slate-500 mb-1">
                  {prefill.guarantorImport
                    ? `จากไฟล์ผู้ค้ำประกัน ${prefill.guarantorImport.fileName ?? ""} (นำเข้า ${thaiDateTime(prefill.guarantorImport.createdAt)}) — ตรวจแล้วแก้ได้ · `
                    : "ยังไม่ได้นำเข้าไฟล์ผู้ค้ำประกัน — พิมพ์เอง หรือนำเข้าไฟล์ด้านบน · "}
                  ติ๊กสัญญาที่แต่ละคนค้ำ — คนที่ค้ำสัญญาชุดเดียวกันจะอยู่ในหนังสือฉบับเดียวกัน
                </p>
                {prefill.shareSecured?.length > 0 && (
                  <p className="text-xs text-slate-600 mb-1">
                    ค้ำด้วยทุนเรือนหุ้นของผู้กู้ (ไม่มีผู้ค้ำที่ต้องแจ้ง): {prefill.shareSecured.join(", ")}
                  </p>
                )}
                {guarantors.map((g) => (
                  <div key={g.key} className="flex flex-wrap items-center gap-2 mb-1">
                    <input
                      value={g.name}
                      onChange={(e) => setGuarantors((gs) => gs.map((x) => (x.key === g.key ? { ...x, name: e.target.value } : x)))}
                      placeholder="ชื่อ-สกุล ผู้ค้ำประกัน"
                      className={`${input} w-64`}
                    />
                    {g.memberNumber && <span className="num text-xs text-slate-400">เลขสมาชิก {g.memberNumber}</span>}
                    {included.map((c, i) => (
                      <label key={c.id} className="flex items-center gap-1 text-xs">
                        <input
                          type="checkbox"
                          checked={g.contractIds.includes(c.id)}
                          onChange={() =>
                            setGuarantors((gs) =>
                              gs.map((x) =>
                                x.key === g.key
                                  ? { ...x, contractIds: x.contractIds.includes(c.id) ? x.contractIds.filter((y) => y !== c.id) : [...x.contractIds, c.id] }
                                  : x
                              )
                            )
                          }
                        />
                        {i + 1}. {c.label.replace(/^เงินกู้/, "")} {c.contractNo}
                      </label>
                    ))}
                    <button
                      type="button"
                      onClick={() => setGuarantors((gs) => gs.filter((x) => x.key !== g.key))}
                      className="text-xs text-slate-400 hover:text-red-600"
                    >
                      ลบ
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => setGuarantors((gs) => [...gs, { key: key(), name: "", contractIds: included.map((c) => c.id) }])}
                  className="text-xs text-blue-700 hover:underline"
                >
                  + เพิ่มผู้ค้ำประกัน
                </button>
              </div>

              <div className="grid gap-2 sm:grid-cols-3">
                <label>
                  <span className="block text-slate-600 mb-1">ผู้ลงนาม</span>
                  <input value={signer.signerName} onChange={(e) => updateSigner({ signerName: e.target.value })} className={`${input} w-full`} />
                </label>
                <label>
                  <span className="block text-slate-600 mb-1">ตำแหน่ง (หลายบรรทัดได้)</span>
                  <textarea value={signer.signerTitle} onChange={(e) => updateSigner({ signerTitle: e.target.value })} rows={2} className={`${input} w-full`} />
                </label>
                <label>
                  <span className="block text-slate-600 mb-1">บรรทัดติดต่อท้ายหนังสือ</span>
                  <input value={signer.contact} onChange={(e) => updateSigner({ contact: e.target.value })} className={`${input} w-full`} />
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1 border-t border-slate-100">
                <button
                  type="button"
                  onClick={download}
                  disabled={downloading || problems.length > 0}
                  className="px-3 py-1.5 rounded bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {downloading ? "กำลังสร้าง…" : "ดาวน์โหลดหนังสือ (Word)"}
                </button>
                <span className="text-slate-600">
                  ผู้กู้ 1 ฉบับ{groups.length > 0 ? ` + ผู้ค้ำประกัน ${groups.length} ฉบับ` : ""}
                </span>
              </div>
              {problems.length > 0 && (
                <ul className="text-xs text-amber-800 list-disc pl-5">
                  {problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
