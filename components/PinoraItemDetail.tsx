"use client";

// One Pinora item opened: its title, link, note, tags and board to edit, and
// for a checklist its steps to tick, add and remove, and its next round.

import { useCallback, useEffect, useState } from "react";
import { KIND_LABEL, type PinKind } from "@/lib/pinora";
import { humanSize } from "@/lib/pinoraFiles";
import type { PinBoardRow } from "@/components/PinoraPanel";

interface Step {
  id: string;
  position: number;
  title: string;
  hint: string | null;
  done: boolean;
  doneAt: string | null;
  doneByName: string | null;
}

interface Item {
  id: string;
  kind: PinKind;
  title: string;
  url: string | null;
  body: string | null;
  tags: string[];
  pinned: boolean;
  memberData: boolean;
  fileName: string | null;
  fileSize: number | null;
  fileType: string | null;
  boardId: string | null;
  createdByName: string | null;
  createdAt: string;
  steps: Step[];
}

const when = (iso: string) => new Date(iso).toLocaleString("th-TH", { day: "numeric", month: "short", year: "2-digit", hour: "2-digit", minute: "2-digit" });

export default function PinoraItemDetail({
  id,
  boards,
  onClose,
  onChanged,
  onOpenItem,
}: {
  id: string;
  boards: PinBoardRow[];
  onClose: () => void;
  onChanged: () => void;
  onOpenItem: (id: string) => void;
}) {
  const [item, setItem] = useState<Item | null>(null);
  const [draft, setDraft] = useState({ title: "", url: "", body: "", tags: "", boardId: "", pinned: false, memberData: false });
  const [dirty, setDirty] = useState(false);
  const [newStep, setNewStep] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const take = useCallback((it: Item) => {
    setItem(it);
    setDraft({
      title: it.title,
      url: it.url ?? "",
      body: it.body ?? "",
      tags: it.tags.map((t) => `#${t}`).join(" "),
      boardId: it.boardId ?? "",
      pinned: it.pinned,
      memberData: it.memberData,
    });
    setDirty(false);
  }, []);

  useEffect(() => {
    setItem(null);
    fetch(`/api/pinora/items/${id}`)
      .then(async (r) => {
        const body = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(body.error ?? "ไม่พบรายการนี้");
        return body;
      })
      .then(take)
      .catch((e: Error) => setError(e.message || "ไม่พบรายการนี้"));
  }, [id, take]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !dirty && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dirty, onClose]);

  const call = async (url: string, method: string, body?: unknown) => {
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(url, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "บันทึกไม่สำเร็จ");
        return null;
      }
      return data;
    } finally {
      setBusy(false);
    }
  };

  const set = (patch: Partial<typeof draft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setDirty(true);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!item) return;
    const data = await call(`/api/pinora/items/${item.id}`, "PATCH", {
      title: draft.title,
      ...(item.kind === "link" ? { url: draft.url } : {}),
      body: draft.body,
      tags: draft.tags.split(/[\s,]+/).filter(Boolean),
      boardId: draft.boardId || null,
      pinned: draft.pinned,
      memberData: draft.memberData,
    });
    if (data?.locked) {
      // Marked as holding member data by someone not allowed to open it:
      // it is out of their reach now.
      onChanged();
      onClose();
    } else if (data) {
      take(data);
      onChanged();
    }
  };

  // A step's tick and the steps added or removed save at once, and keep
  // whatever is being typed in the fields above.
  const stepChange = async (url: string, method: string, body?: unknown) => {
    const data: Item | null = await call(url, method, body);
    if (data) {
      setItem((it) => (it ? { ...it, steps: data.steps } : data));
      onChanged();
    } else {
      // Not saved: show the steps as they are stored.
      const fresh = await fetch(`/api/pinora/items/${id}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (fresh) setItem((it) => (it ? { ...it, steps: fresh.steps } : fresh));
    }
  };

  const addStep = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!item || !newStep.trim()) return;
    await stepChange(`/api/pinora/items/${item.id}/steps`, "POST", { title: newStep });
    setNewStep("");
  };

  const nextRound = async () => {
    if (!item) return;
    const data = await call(`/api/pinora/items/${item.id}/next-round`, "POST");
    if (data) {
      onChanged();
      onOpenItem(data.id);
    }
  };

  const done = item?.steps.filter((s) => s.done).length ?? 0;
  const total = item?.steps.length ?? 0;
  const field = "border border-slate-300 rounded-lg px-3 py-2 text-[15px] w-full";

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex justify-end" onMouseDown={(e) => e.target === e.currentTarget && !dirty && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={item ? item.title : "รายการ"} className="w-full max-w-[720px] h-full bg-slate-50 shadow-2xl overflow-y-auto">
        <div className="sticky top-0 z-10 bg-white border-b border-slate-200 px-5 py-3 flex items-center gap-3">
          {item && <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">{KIND_LABEL[item.kind]}</span>}
          <span className="flex-1 text-sm text-slate-500 truncate">
            {item ? `${item.createdByName ? `${item.createdByName} · ` : ""}เพิ่มเมื่อ ${when(item.createdAt)}` : "กำลังโหลด…"}
          </span>
          <button type="button" onClick={onClose} className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm bg-white">
            {dirty ? "ปิด (ไม่บันทึก)" : "ปิด"}
          </button>
        </div>

        {error && (
          <p role="alert" className="mx-5 mt-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {error}
          </p>
        )}

        {item && (
          <div className="p-5 flex flex-col gap-5">
            <form onSubmit={save} className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-3.5">
              <label className="flex flex-col gap-1 text-sm text-slate-700">
                ชื่อ
                <input value={draft.title} onChange={(e) => set({ title: e.target.value })} className={`${field} font-semibold text-lg`} />
              </label>
              {item.kind === "link" && (
                <label className="flex flex-col gap-1 text-sm text-slate-700">
                  ลิงก์
                  <span className="flex gap-2">
                    <input value={draft.url} onChange={(e) => set({ url: e.target.value })} className={`${field} font-mono text-sm`} inputMode="url" />
                    {item.url && (
                      <a href={item.url} target="_blank" rel="noopener noreferrer" className="shrink-0 self-center px-3 py-2 rounded-lg bg-teal-800 text-white text-sm">
                        เปิด
                      </a>
                    )}
                  </span>
                </label>
              )}
              {item.kind === "file" && item.fileName && (
                <div className="flex flex-col gap-2 text-sm">
                  {item.fileType?.startsWith("image/") && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={`/api/pinora/items/${item.id}/file`} alt={item.title} className="max-h-80 w-auto self-start rounded-lg border border-slate-200" />
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium break-all">{item.fileName}</span>
                    <span className="text-slate-500">{humanSize(item.fileSize)}</span>
                    <a href={`/api/pinora/items/${item.id}/file`} target="_blank" rel="noopener noreferrer" className="px-3 py-1.5 rounded-lg bg-teal-800 text-white">
                      เปิด
                    </a>
                    <a href={`/api/pinora/items/${item.id}/file?download=1`} className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white">
                      ดาวน์โหลด
                    </a>
                  </div>
                </div>
              )}
              <label className="flex flex-col gap-1 text-sm text-slate-700">
                {item.kind === "note" ? "โน้ต" : "รายละเอียด / โน้ต"}
                <textarea value={draft.body} onChange={(e) => set({ body: e.target.value })} rows={item.kind === "note" ? 10 : 4} className={`${field} resize-y`} />
              </label>
              <div className="flex flex-wrap gap-3">
                <label className="flex flex-col gap-1 text-sm text-slate-700 flex-[1_1_220px]">
                  แท็ก (คั่นด้วยเว้นวรรค)
                  <input value={draft.tags} onChange={(e) => set({ tags: e.target.value })} placeholder="#sop #รายการหัก" className={field} />
                </label>
                <label className="flex flex-col gap-1 text-sm text-slate-700 flex-[1_1_200px]">
                  บอร์ด
                  <select value={draft.boardId} onChange={(e) => set({ boardId: e.target.value })} className={`${field} bg-white`}>
                    <option value="">ไม่ใส่บอร์ด</option>
                    {boards.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={draft.pinned} onChange={(e) => set({ pinned: e.target.checked })} className="w-4 h-4 accent-teal-800" />
                ปักหมุดไว้หน้าแรก
              </label>
              <label className="flex items-start gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={draft.memberData} onChange={(e) => set({ memberData: e.target.checked })} className="w-4 h-4 mt-0.5 accent-red-700" />
                <span>
                  มีข้อมูลสมาชิก — เปิดได้เฉพาะผู้ดูแลระบบและเจ้าหน้าที่ที่ได้รับสิทธิ์ และบันทึกทุกครั้งที่เปิดลิงก์หรือไฟล์
                </span>
              </label>
              <div className="flex gap-2">
                <button type="submit" disabled={!dirty || busy} className="px-5 min-h-[44px] rounded-lg bg-teal-800 text-white font-semibold disabled:opacity-50">
                  บันทึก
                </button>
              </div>
            </form>

            {item.kind === "checklist" && (
              <section className="bg-white border border-slate-200 rounded-xl p-2 flex flex-col">
                <div className="px-3 pt-3 pb-2 flex flex-wrap gap-3 items-center">
                  <h3 className="m-0 font-semibold flex-1">
                    เสร็จ {done} จาก {total} ขั้นตอน
                  </h3>
                  <button type="button" onClick={nextRound} disabled={busy} className="px-4 min-h-[40px] rounded-lg bg-teal-800 text-white text-sm font-semibold disabled:opacity-50">
                    สร้างรอบถัดไป
                  </button>
                </div>
                <div className="mx-3 mb-2 h-2 bg-slate-200 rounded" aria-hidden="true">
                  <div className="h-2 rounded bg-amber-400" style={{ width: `${total ? Math.round((done / total) * 100) : 0}%` }} />
                </div>
                {item.steps.map((s) => (
                  <div key={s.id} className={`flex gap-3.5 items-start px-3.5 py-3 rounded-lg ${s.done ? "bg-slate-50" : ""}`}>
                    <input
                      id={`step-${s.id}`}
                      type="checkbox"
                      checked={s.done}
                      disabled={busy}
                      onChange={(e) => {
                        const doneNow = e.target.checked;
                        // Ticked on screen at once; the saved steps replace it.
                        setItem((it) => (it ? { ...it, steps: it.steps.map((x) => (x.id === s.id ? { ...x, done: doneNow } : x)) } : it));
                        stepChange(`/api/pinora/steps/${s.id}`, "PATCH", { done: doneNow });
                      }}
                      className="w-5 h-5 mt-0.5 accent-teal-800 shrink-0"
                    />
                    <label htmlFor={`step-${s.id}`} className="flex-1 min-w-0 flex flex-col gap-0.5 cursor-pointer">
                      <span className={`font-semibold ${s.done ? "line-through text-slate-500" : "text-slate-900"}`}>
                        {s.position + 1}. {s.title}
                      </span>
                      {s.hint && <span className="text-sm text-slate-600">{s.hint}</span>}
                      {s.done && s.doneAt && (
                        <span className="text-xs text-slate-500">
                          ✓ {s.doneByName ? `${s.doneByName} · ` : ""}
                          {when(s.doneAt)}
                        </span>
                      )}
                    </label>
                    <button
                      type="button"
                      onClick={() => stepChange(`/api/pinora/steps/${s.id}`, "DELETE")}
                      aria-label={`ลบขั้นตอน ${s.title}`}
                      className="shrink-0 w-8 h-8 rounded-md text-slate-500 hover:bg-red-50 hover:text-red-700"
                    >
                      ×
                    </button>
                  </div>
                ))}
                <form onSubmit={addStep} className="flex gap-2 p-3">
                  <label htmlFor="pinora-new-step" className="sr-only">
                    ขั้นตอนใหม่
                  </label>
                  <input id="pinora-new-step" value={newStep} onChange={(e) => setNewStep(e.target.value)} placeholder="เพิ่มขั้นตอน" className={field} />
                  <button type="submit" disabled={!newStep.trim() || busy} className="px-4 rounded-lg border border-slate-300 bg-white text-sm disabled:opacity-50">
                    เพิ่ม
                  </button>
                </form>
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
