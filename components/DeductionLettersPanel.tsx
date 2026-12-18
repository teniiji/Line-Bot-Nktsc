"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { DeductionRoundSummary } from "@/lib/types";
import { DEFAULT_SIGNER, suggestUnits, type LetterRowSpec, type LineRef, type RowAmount } from "@/lib/deductionLetter";
import { formatAmount } from "@/lib/format";

// หนังสือขอความอนุเคราะห์หักเงิน: the letter to each agency with its month's
// รายการหัก. The letters are kept once (brought in from last month's Word
// file, or added here); each month their amounts come from the round's files
// and the whole set downloads as one Word file. lib/deductionLetter.ts

interface Letter {
  id: string;
  recipient: string;
  body: string;
  account: string;
  rows: LetterRowSpec[];
  accountProblem: string | null;
  amounts: RowAmount[];
}

interface LettersData {
  round: { id: string; period: string; label: string };
  defaultLetterDate: string;
  units: string[];
  lines: (LineRef & { amount: number; many: boolean })[];
  letters: Letter[];
}

interface Draft {
  id: string | null;
  recipient: string;
  body: string;
  account: string;
  rows: LetterRowSpec[];
}

const PREFS_KEY = "deduction-letters-prefs";
const OPEN_KEY = "deduction-letters-open";
const EMPTY_ROW: LetterRowSpec = { label: "", units: [], lines: [] };
const lineName = (l: Pick<LineRef, "unit" | "label" | "col">) => `${l.unit} › สรุป: ${l.label}${l.col > 0 ? ` (ช่อง ${l.col + 1})` : ""}`;
const lineId = (l: Pick<LineRef, "unit" | "key" | "col">) => `${l.unit}|${l.key}|${l.col}`;
const input = "border border-slate-300 rounded px-2 py-1 text-sm";

function loadPrefs(): { signerName: string; signerTitle: string; payDay: string } {
  const fallback = { signerName: DEFAULT_SIGNER.name, signerTitle: DEFAULT_SIGNER.title, payDay: "30" };
  try {
    return { ...fallback, ...JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") };
  } catch {
    return fallback;
  }
}

const amountText = (n: number | null) => (n === null ? "" : n.toFixed(2));
const parseAmount = (s: string) => {
  const n = Number(s.replace(/[,\s]/g, ""));
  return s.trim() && Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
};

export default function DeductionLettersPanel() {
  const [rounds, setRounds] = useState<DeductionRoundSummary[]>([]);
  const [roundId, setRoundId] = useState<string | null>(null);
  const [data, setData] = useState<LettersData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [firstNumber, setFirstNumber] = useState("");
  const [letterDate, setLetterDate] = useState("");
  const [prefs, setPrefs] = useState(() => ({ signerName: DEFAULT_SIGNER.name, signerTitle: DEFAULT_SIGNER.title, payDay: "30" }));
  // Amounts as typed, per letter and row; seeded from the round's files.
  const [typed, setTyped] = useState<Record<string, string[]>>({});
  const [left, setLeft] = useState<Set<string>>(new Set());
  const [draft, setDraft] = useState<Draft | null>(null);
  // Folded away by default: the tab is the round's first, and sixty letters
  // are a long page to scroll past.
  const [open, setOpen] = useState(false);
  const toggle = () =>
    setOpen((o) => {
      try {
        localStorage.setItem(OPEN_KEY, o ? "0" : "1");
      } catch {
        // remembered for this visit only
      }
      return !o;
    });

  useEffect(() => {
    setPrefs(loadPrefs());
    try {
      setOpen(localStorage.getItem(OPEN_KEY) === "1");
    } catch {
      // stays folded
    }
  }, []);
  const savePrefs = (p: typeof prefs) => {
    setPrefs(p);
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(p));
    } catch {
      // kept for this visit only
    }
  };

  useEffect(() => {
    fetch("/api/deduction-rounds")
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => {
        const list: DeductionRoundSummary[] = b?.data ?? [];
        setRounds(list);
        setRoundId((prev) => prev ?? list[0]?.id ?? null);
      })
      .catch(() => {});
  }, []);

  const load = useCallback(async (id: string, keepTyped = false) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/deduction-rounds/${id}/letters`);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error ?? "โหลดหนังสือไม่สำเร็จ");
        return;
      }
      const d = body as LettersData;
      setData(d);
      setLetterDate((prev) => (keepTyped && prev ? prev : d.defaultLetterDate));
      setTyped((prev) => {
        const next: Record<string, string[]> = {};
        for (const l of d.letters) {
          next[l.id] = l.amounts.map((a, i) => (a.amount !== null ? amountText(a.amount) : keepTyped ? prev[l.id]?.[i] ?? "" : ""));
        }
        return next;
      });
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    if (roundId && open) load(roundId);
  }, [roundId, load, open]);

  const letters = useMemo(() => data?.letters ?? [], [data]);
  const included = letters.filter((l) => !left.has(l.id));
  const rowValues = (l: Letter) => (typed[l.id] ?? []).map(parseAmount);
  const missing = included.filter((l) => rowValues(l).length !== l.rows.length || rowValues(l).some((v) => v === null));
  const grandTotal = included.reduce((s, l) => s + rowValues(l).reduce<number>((t, v) => t + (v ?? 0), 0), 0);
  const numberOf = (id: string) => {
    const n = Number(firstNumber);
    const i = included.findIndex((l) => l.id === id);
    return Number.isInteger(n) && n > 0 && i >= 0 ? n + i : null;
  };

  const importFile = async (file: File) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const { importLetters, LetterImportError } = await import("@/lib/deductionLetterImport");
      let read;
      try {
        read = await importLetters(await file.arrayBuffer());
      } catch (err) {
        setError(err instanceof LetterImportError ? err.message : "อ่านไฟล์ไม่ได้ — ต้องเป็นไฟล์ Word (.docx)");
        return;
      }
      const res = await fetch("/api/deduction-letters/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ letters: read, roundId }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error ?? "นำเข้าไม่สำเร็จ");
        return;
      }
      setNotice(
        `นำเข้าหนังสือ ${body.letters} ฉบับ — จับคู่แถวกับหน่วยงานในรอบ ${data?.round.label ?? ""} ได้ ${body.matched} จาก ${body.rows} แถว` +
          (body.matched < body.rows ? " แถวที่เหลือกด \"แก้ไข\" เพื่อเลือกหน่วยงาน" : "")
      );
      setLeft(new Set());
      if (roundId) await load(roundId);
    } finally {
      setBusy(false);
    }
  };

  const saveDraft = async () => {
    if (!draft) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(draft.id ? `/api/deduction-letters/${draft.id}` : "/api/deduction-letters", {
        method: draft.id ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recipient: draft.recipient, body: draft.body, account: draft.account, rows: draft.rows }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error ?? "บันทึกไม่สำเร็จ");
        return;
      }
      setDraft(null);
      if (roundId) await load(roundId, true);
    } finally {
      setBusy(false);
    }
  };

  // A unit chosen for one empty row straight from the table, saved at once.
  const pickUnit = async (l: Letter, row: number, unit: string) => {
    setBusy(true);
    setError(null);
    try {
      const rows = l.rows.map((r, i) => (i === row ? { ...r, units: [unit] } : r));
      const res = await fetch(`/api/deduction-letters/${l.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recipient: l.recipient, body: l.body, account: l.account, rows }),
      });
      if (!res.ok) {
        setError((await res.json().catch(() => ({}))).error ?? "บันทึกไม่สำเร็จ");
        return;
      }
      if (roundId) await load(roundId, true);
    } finally {
      setBusy(false);
    }
  };

  const removeLetter = async (id: string) => {
    if (!window.confirm("ลบหนังสือฉบับนี้ออกจากรายการ? (เดือนถัดไปจะไม่ออกให้อีก)")) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/deduction-letters/${id}`, { method: "DELETE" });
      if (!res.ok) setError((await res.json().catch(() => ({}))).error ?? "ลบไม่สำเร็จ");
      setDraft(null);
      if (roundId) await load(roundId, true);
    } finally {
      setBusy(false);
    }
  };

  const download = async () => {
    if (!roundId || !data) return;
    setError(null);
    setNotice(null);
    if (missing.length > 0) {
      setError(`ยังไม่มียอดครบ ${missing.length} ฉบับ: ${missing.slice(0, 3).map((l) => l.recipient).join(", ")}${missing.length > 3 ? " …" : ""} — ใส่ยอด หรือเอาเครื่องหมายถูกออก`);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/deduction-rounds/${roundId}/letters`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          firstNumber: Number(firstNumber),
          letterDate,
          payDay: Number(prefs.payDay),
          signerName: prefs.signerName,
          signerTitle: prefs.signerTitle,
          letters: included.map((l) => ({ id: l.id, amounts: rowValues(l) })),
        }),
      });
      if (!res.ok) {
        setError((await res.json().catch(() => ({}))).error ?? "ทำหนังสือไม่สำเร็จ");
        return;
      }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `หนังสือขอความอนุเคราะห์หักเงิน_${data.round.period}.docx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      // Released once the browser has taken the file.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setNotice(`ดาวน์โหลดหนังสือ ${included.length} ฉบับแล้ว`);
    } finally {
      setBusy(false);
    }
  };

  const unitOptions = data?.units ?? [];

  return (
    <section className="bg-white rounded-lg shadow" aria-label="หนังสือแจ้งรายการหัก">
      <div className={`px-4 py-3 flex flex-wrap items-start justify-between gap-3 ${open ? "border-b border-slate-100" : ""}`}>
        <div>
          <h2 className="font-semibold">
            <button type="button" onClick={toggle} aria-expanded={open} className="flex items-center gap-2 text-left hover:text-blue-700">
              <span aria-hidden className={`inline-block text-slate-500 transition-transform ${open ? "rotate-90" : ""}`}>
                ▶
              </span>
              หนังสือขอความอนุเคราะห์หักเงิน (แจ้งรายการหักประจำเดือน)
              {data && !open && <span className="text-xs font-normal text-slate-500">· {data.letters.length} ฉบับ</span>}
            </button>
          </h2>
          {open && (
          <p className="text-xs text-slate-500 mt-1 max-w-3xl">
            ยอดแต่ละแถวดึงจากไฟล์รายการหักของหน่วยงานในรอบที่เลือก — ตรวจ แก้ หรือพิมพ์ยอดที่ยังไม่มี แล้วดาวน์โหลดเป็นไฟล์ Word ทุกฉบับในไฟล์เดียว
            ครั้งแรกให้นำเข้าหนังสือเดือนก่อน (ไฟล์ .docx — ถ้าเป็น .doc ให้เปิดใน Word แล้วบันทึกเป็น .docx) พร้อมเลือกรอบของเดือนนั้น ระบบจะจับคู่แถวกับหน่วยงานจากยอดเงินให้ ทั้งยอดรวมของไฟล์ และบรรทัดในชีท &quot;สรุป&quot; ของไฟล์หน่วยงานหลัก (เช่น ข้าราชการ / ลูกจ้าง / บำนาญ ของเขต 1)
          </p>
          )}
        </div>
        {open && (
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-sm px-3 py-1.5 rounded border border-slate-300 hover:bg-slate-50 cursor-pointer">
            นำเข้าหนังสือเดือนก่อน (.docx)
            <input
              type="file"
              accept=".docx,.doc"
              className="sr-only"
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) importFile(f);
              }}
            />
          </label>
          <button
            type="button"
            onClick={() => setDraft({ id: null, recipient: "", body: letters[0]?.body ?? "", account: "413-1-00127-6", rows: [{ ...EMPTY_ROW }] })}
            className="text-sm px-3 py-1.5 rounded border border-slate-300 hover:bg-slate-50"
          >
            + เพิ่มหนังสือ
          </button>
        </div>
        )}
      </div>

      {open && (
      <>

      <div className="px-4 py-3 flex flex-wrap items-end gap-3 text-sm border-b border-slate-100">
        <label className="flex flex-col gap-1">
          <span className="text-xs text-slate-500">รอบรายการหัก</span>
          <select value={roundId ?? ""} onChange={(e) => setRoundId(e.target.value || null)} className={input}>
            {rounds.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-slate-500">เลขที่หนังสือฉบับแรก</span>
          <input value={firstNumber} onChange={(e) => setFirstNumber(e.target.value.replace(/\D/g, ""))} placeholder="เช่น 4010" inputMode="numeric" className={`${input} w-28`} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-slate-500">ลงวันที่</span>
          <input type="date" value={letterDate} onChange={(e) => setLetterDate(e.target.value)} className={input} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-slate-500">งวดวันที่</span>
          <input value={prefs.payDay} onChange={(e) => savePrefs({ ...prefs, payDay: e.target.value.replace(/\D/g, "").slice(0, 2) })} inputMode="numeric" className={`${input} w-16`} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-slate-500">ผู้ลงนาม</span>
          <input value={prefs.signerName} onChange={(e) => savePrefs({ ...prefs, signerName: e.target.value })} className={`${input} w-44`} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-slate-500">ตำแหน่ง</span>
          <input value={prefs.signerTitle} onChange={(e) => savePrefs({ ...prefs, signerTitle: e.target.value })} className={`${input} w-72`} />
        </label>
        <button
          type="button"
          onClick={download}
          disabled={busy || !firstNumber || included.length === 0}
          className="ml-auto px-3 py-1.5 rounded bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40"
        >
          ดาวน์โหลดหนังสือ {included.length} ฉบับ (Word)
        </button>
      </div>

      {error && <p className="text-sm text-red-700 bg-red-50 px-4 py-2 whitespace-pre-line">{error}</p>}
      {notice && <p className="text-sm text-emerald-800 bg-emerald-50 px-4 py-2">{notice}</p>}

      {draft && (
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 space-y-2 text-sm" aria-label="แก้ไขหนังสือ">
          <datalist id="letter-units">
            {unitOptions.map((u) => (
              <option key={u} value={u} />
            ))}
          </datalist>
          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500">เรียน</span>
            <input value={draft.recipient} onChange={(e) => setDraft({ ...draft, recipient: e.target.value })} className={input} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs text-slate-500">ข้อความ (ด้วยสหกรณ์ฯ … ดังนี้)</span>
            <textarea value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} rows={3} className={input} />
          </label>
          <label className="flex flex-col gap-1 max-w-xs">
            <span className="text-xs text-slate-500">เลขที่บัญชี</span>
            <input value={draft.account} onChange={(e) => setDraft({ ...draft, account: e.target.value })} className={input} />
          </label>
          <div className="space-y-2">
            <span className="text-xs text-slate-500">แถวในตาราง — แต่ละแถวเลือกหน่วยงานในรอบ (ใช้ยอดรวมของไฟล์) หรือบรรทัดในชีทสรุปของไฟล์ (เช่น ลูกจ้าง ของเขต 1) ที่รวมเป็นยอดของแถวนั้น (แถวเดียวไม่ต้องใส่ชื่อแถว)</span>
            {draft.rows.map((r, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2 bg-white rounded border border-slate-200 p-2">
                <input
                  value={r.label}
                  onChange={(e) => setDraft({ ...draft, rows: draft.rows.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })}
                  placeholder="ชื่อแถว เช่น ข้าราชการ"
                  aria-label={`ชื่อแถวที่ ${i + 1}`}
                  className={`${input} w-40`}
                />
                {r.units.map((u) => (
                  <span key={u} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs">
                    {u}
                    <button
                      type="button"
                      aria-label={`เอา ${u} ออก`}
                      onClick={() => setDraft({ ...draft, rows: draft.rows.map((x, j) => (j === i ? { ...x, units: x.units.filter((y) => y !== u) } : x)) })}
                      className="text-slate-500 hover:text-red-600"
                    >
                      ×
                    </button>
                  </span>
                ))}
                <input
                  list="letter-units"
                  placeholder="+ เพิ่มหน่วยงาน"
                  aria-label={`เพิ่มหน่วยงานแถวที่ ${i + 1}`}
                  className={`${input} w-56`}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter") return;
                    e.preventDefault();
                    const v = e.currentTarget.value.trim();
                    if (!v) return;
                    setDraft({ ...draft, rows: draft.rows.map((x, j) => (j === i && !x.units.includes(v) ? { ...x, units: [...x.units, v] } : x)) });
                    e.currentTarget.value = "";
                  }}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (!unitOptions.includes(v)) return;
                    setDraft({ ...draft, rows: draft.rows.map((x, j) => (j === i && !x.units.includes(v) ? { ...x, units: [...x.units, v] } : x)) });
                    e.target.value = "";
                  }}
                />
                {r.lines.map((l) => (
                  <span key={lineId(l)} className="inline-flex items-center gap-1 rounded-full bg-blue-50 text-blue-900 px-2 py-0.5 text-xs">
                    {lineName(l)}
                    <button
                      type="button"
                      aria-label={`เอา ${lineName(l)} ออก`}
                      onClick={() =>
                        setDraft({ ...draft, rows: draft.rows.map((x, j) => (j === i ? { ...x, lines: x.lines.filter((y) => lineId(y) !== lineId(l)) } : x)) })
                      }
                      className="text-slate-500 hover:text-red-600"
                    >
                      ×
                    </button>
                  </span>
                ))}
                {(data?.lines.length ?? 0) > 0 && (
                  <select
                    value=""
                    aria-label={`เพิ่มบรรทัดจากชีทสรุป แถวที่ ${i + 1}`}
                    onChange={(e) => {
                      const pick = data?.lines.find((l) => lineId(l) === e.target.value);
                      if (!pick) return;
                      const ref = { unit: pick.unit, key: pick.key, label: pick.label, col: pick.col };
                      setDraft({
                        ...draft,
                        rows: draft.rows.map((x, j) => (j === i && !x.lines.some((y) => lineId(y) === lineId(ref)) ? { ...x, lines: [...x.lines, ref] } : x)),
                      });
                    }}
                    className={`${input} max-w-xs`}
                  >
                    <option value="">+ บรรทัดจากชีทสรุป</option>
                    {data?.lines.map((l) => (
                      <option key={lineId(l)} value={lineId(l)}>
                        {`${l.unit} › สรุป: ${l.label}${l.many ? ` (ช่อง ${l.col + 1})` : ""}`} — {formatAmount(l.amount)}
                      </option>
                    ))}
                  </select>
                )}
                {draft.rows.length > 1 && (
                  <button type="button" onClick={() => setDraft({ ...draft, rows: draft.rows.filter((_, j) => j !== i) })} className="text-xs text-red-600 hover:underline">
                    ลบแถว
                  </button>
                )}
              </div>
            ))}
            <button type="button" onClick={() => setDraft({ ...draft, rows: [...draft.rows, { ...EMPTY_ROW }] })} className="text-xs text-blue-700 hover:underline">
              + เพิ่มแถว
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={saveDraft} disabled={busy} className="px-3 py-1.5 rounded bg-slate-900 text-white disabled:opacity-40">
              บันทึกหนังสือ
            </button>
            <button type="button" onClick={() => setDraft(null)} className="px-3 py-1.5 rounded border border-slate-300 hover:bg-white">
              ยกเลิก
            </button>
            {draft.id && (
              <button type="button" onClick={() => removeLetter(draft.id!)} className="ml-auto px-3 py-1.5 rounded border border-red-200 text-red-700 hover:bg-red-50">
                ลบหนังสือฉบับนี้
              </button>
            )}
          </div>
        </div>
      )}

      {loading ? (
        <p className="px-4 py-6 text-sm text-slate-500">กำลังโหลด…</p>
      ) : !data ? (
        <p className="px-4 py-6 text-sm text-slate-500">{rounds.length === 0 ? "ยังไม่มีรอบรายการหัก" : ""}</p>
      ) : letters.length === 0 ? (
        <p className="px-4 py-6 text-sm text-slate-500">ยังไม่มีหนังสือ — นำเข้าหนังสือเดือนก่อน (.docx) หรือกด &quot;+ เพิ่มหนังสือ&quot;</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[900px]">
            <thead className="bg-slate-100 text-slate-600 text-left">
              <tr>
                <th className="px-3 py-2 w-8">
                  <input
                    type="checkbox"
                    aria-label="เลือกทั้งหมด"
                    title="เลือก / ไม่เลือกทั้งหมด"
                    checked={left.size === 0}
                    ref={(el) => {
                      if (el) el.indeterminate = left.size > 0 && left.size < letters.length;
                    }}
                    onChange={() => setLeft(left.size === 0 ? new Set(letters.map((l) => l.id)) : new Set())}
                  />
                </th>
                <th className="px-3 py-2">ที่</th>
                <th className="px-3 py-2">เรียน</th>
                <th className="px-3 py-2">ยอดแต่ละแถว</th>
                <th className="px-3 py-2 text-right">รวม</th>
                <th className="px-3 py-2"></th>
              </tr>
            </thead>
            <tbody>
              {letters.map((l) => {
                const on = !left.has(l.id);
                const values = rowValues(l);
                const total = values.reduce<number>((s, v) => s + (v ?? 0), 0);
                const no = numberOf(l.id);
                return (
                  <tr key={l.id} className={`border-t border-slate-100 align-top ${on ? "" : "opacity-50"}`}>
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        checked={on}
                        aria-label={`ออกหนังสือถึง ${l.recipient}`}
                        onChange={() =>
                          setLeft((prev) => {
                            const next = new Set(prev);
                            if (next.has(l.id)) next.delete(l.id);
                            else next.add(l.id);
                            return next;
                          })
                        }
                      />
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap text-slate-500">{on && no ? `${no} / ${Number(data.round.period.slice(2)) + 2500}` : "—"}</td>
                    <td className="px-3 py-2">
                      {l.recipient}
                      <div className="text-xs text-slate-400">บัญชี {l.account}</div>
                      {l.accountProblem && <div className="text-xs text-red-600">{l.accountProblem}</div>}
                    </td>
                    <td className="px-3 py-2 space-y-1">
                      {l.amounts.map((a, i) => (
                        <div key={i} className="flex flex-wrap items-center gap-2">
                          {a.label && <span className="w-36 text-slate-600">{a.label}</span>}
                          <input
                            value={typed[l.id]?.[i] ?? ""}
                            onChange={(e) =>
                              setTyped((prev) => {
                                const row = [...(prev[l.id] ?? l.rows.map(() => ""))];
                                row[i] = e.target.value;
                                return { ...prev, [l.id]: row };
                              })
                            }
                            inputMode="decimal"
                            aria-label={`ยอด ${l.recipient}${a.label ? ` ${a.label}` : ""}`}
                            className={`${input} w-36 text-right num ${values[i] === null ? "border-amber-400 bg-amber-50" : ""}`}
                          />
                          {a.units.length + a.lines.length > 0 && (
                            <span className="text-xs text-slate-400">{[...a.units, ...a.lines.map(lineName)].join(" + ")}</span>
                          )}
                          {a.units.length + a.lines.length === 0 && data ? (
                            <select
                              value=""
                              disabled={busy}
                              aria-label={`เลือกหน่วยงาน ${l.recipient}${a.label ? ` ${a.label}` : ""}`}
                              onChange={(e) => e.target.value && pickUnit(l, i, e.target.value)}
                              className={`${input} max-w-[16rem] border-amber-400`}
                            >
                              <option value="">เลือกหน่วยงาน…</option>
                              <optgroup label="ชื่อใกล้เคียง">
                                {suggestUnits(l.recipient, a.label, data.units).map((u) => (
                                  <option key={u} value={u}>
                                    {u}
                                  </option>
                                ))}
                              </optgroup>
                              <optgroup label="ทั้งหมด">
                                {data.units.map((u) => (
                                  <option key={u} value={u}>
                                    {u}
                                  </option>
                                ))}
                              </optgroup>
                            </select>
                          ) : (
                            a.problem && <span className="text-xs text-amber-700">{a.problem}</span>
                          )}
                        </div>
                      ))}
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap num">{formatAmount(total)}</td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => setDraft({ id: l.id, recipient: l.recipient, body: l.body, account: l.account, rows: l.rows.map((r) => ({ ...r, units: [...r.units], lines: [...r.lines] })) })}
                        className="text-xs text-slate-600 hover:underline"
                      >
                        แก้ไข
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-200 bg-slate-50">
                <td colSpan={4} className="px-3 py-2 text-right text-slate-600">
                  รวม {included.length} ฉบับ{missing.length > 0 ? ` · ยังไม่มียอดครบ ${missing.length} ฉบับ` : ""}
                </td>
                <td className="px-3 py-2 text-right font-semibold num whitespace-nowrap">{formatAmount(grandTotal)}</td>
                <td></td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      </>
      )}
    </section>
  );
}
