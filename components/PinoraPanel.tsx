"use client";

// Pinora — the information department's shelf of links, notes and
// checklists (lib/pinora.ts). Boards down the side; เก็บด่วน, what is
// pinned and what came in last in the middle; Ctrl+K searches everything.

import { useCallback, useEffect, useMemo, useState } from "react";
import ConfirmDialog from "@/components/ConfirmDialog";
import PinoraSearch from "@/components/PinoraSearch";
import PinoraItemDetail from "@/components/PinoraItemDetail";
import { BOARD_COLORS, CHECKLIST_TEMPLATES, KIND_LABEL, colorOf } from "@/lib/pinora";
import { MAX_WEB_FILE, checkFileName, humanSize } from "@/lib/pinoraFiles";
import type { PinListItem } from "@/lib/pinoraStore";

export interface PinBoardRow {
  id: string;
  name: string;
  color: string;
  position: number;
  count: number;
}

const KIND_CHIP: Record<string, string> = {
  link: "bg-slate-100 text-slate-700",
  note: "bg-violet-100 text-violet-900",
  checklist: "bg-amber-100 text-amber-900",
  file: "bg-emerald-100 text-emerald-900",
};

const dateTh = (iso: string) =>
  new Date(iso).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "2-digit" });

const hostOf = (url: string | null) => {
  if (!url) return "";
  try {
    const u = new URL(url);
    return u.host.replace(/^www\./, "") + (u.pathname !== "/" ? u.pathname : "");
  } catch {
    return url;
  }
};

export default function PinoraPanel() {
  const [boards, setBoards] = useState<PinBoardRow[] | null>(null);
  const [total, setTotal] = useState(0);
  const [boardId, setBoardId] = useState<string | null>(null);
  const [pinned, setPinned] = useState<PinListItem[]>([]);
  const [items, setItems] = useState<PinListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [capture, setCapture] = useState("");
  const [captureBoard, setCaptureBoard] = useState<string>("");
  const [saving, setSaving] = useState(false);

  const [newBoard, setNewBoard] = useState<string | null>(null);
  const [editingBoard, setEditingBoard] = useState<{ name: string; color: string } | null>(null);
  const [confirmBoardDelete, setConfirmBoardDelete] = useState(false);
  const [confirmItemDelete, setConfirmItemDelete] = useState<PinListItem | null>(null);

  const [searchOpen, setSearchOpen] = useState(false);
  const [openItem, setOpenItem] = useState<string | null>(null);

  const board = boards?.find((b) => b.id === boardId) ?? null;
  const boardName = useMemo(() => new Map((boards ?? []).map((b) => [b.id, b])), [boards]);

  const loadBoards = useCallback(async () => {
    const res = await fetch("/api/pinora/boards");
    const body = await res.json();
    setBoards(body.boards ?? []);
    setTotal(body.total ?? 0);
  }, []);

  const loadItems = useCallback(async () => {
    setLoading(true);
    try {
      const qs = boardId ? `?board=${encodeURIComponent(boardId)}&take=200` : "?take=30";
      const [p, all] = await Promise.all([
        boardId ? Promise.resolve({ items: [] }) : fetch("/api/pinora/items?pinned=1&take=24").then((r) => r.json()),
        fetch(`/api/pinora/items${qs}`).then((r) => r.json()),
      ]);
      setPinned(p.items ?? []);
      setItems(all.items ?? []);
    } catch {
      setError("โหลดรายการไม่สำเร็จ ลองใหม่อีกครั้ง");
    } finally {
      setLoading(false);
    }
  }, [boardId]);

  const reload = useCallback(async () => {
    await Promise.all([loadBoards(), loadItems()]);
  }, [loadBoards, loadItems]);

  useEffect(() => {
    loadBoards();
  }, [loadBoards]);
  useEffect(() => {
    loadItems();
  }, [loadItems]);
  useEffect(() => {
    setCaptureBoard(boardId ?? "");
  }, [boardId]);

  // ?tab=pinora&pin=<id> — the link the bot answers a LINE pin with — opens
  // that item.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("pin");
    if (id) setOpenItem(id);
  }, []);

  // The LINE group whose "pin …" messages come in here.
  const [lineGroups, setLineGroups] = useState<{ id: string; name: string | null; note: string | null }[] | null>(null);
  const [lineGroup, setLineGroup] = useState<string>("");
  const [lineNotice, setLineNotice] = useState<string | null>(null);
  // Open at first while no group is set, so the way to set one is seen;
  // after that it stays as the member of staff leaves it.
  const [lineOpen, setLineOpen] = useState(false);
  const loadLineGroups = useCallback(async () => {
    const res = await fetch("/api/pinora/line-group");
    if (!res.ok) return;
    const body = await res.json();
    setLineGroups(body.groups ?? []);
    setLineGroup(body.current ?? "");
    setLineOpen(!body.current);
  }, []);
  useEffect(() => {
    loadLineGroups();
  }, [loadLineGroups]);
  const lineGroupRow = lineGroups?.find((g) => g.id === lineGroup);
  const lineGroupName = lineGroupRow?.note ?? lineGroupRow?.name ?? "";
  const saveLineGroup = async (id: string) => {
    setLineNotice(null);
    if (await send("/api/pinora/line-group", "PUT", { id: id || null })) {
      setLineGroup(id);
      setLineNotice(id ? "บันทึกแล้ว — พิมพ์ pin ในกลุ่มนี้เพื่อเก็บเข้า Pinora" : "ปิดรับคำสั่ง pin จาก LINE แล้ว");
    }
  };

  // Ctrl+K / ⌘K opens the search while this tab is on screen.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        const panel = document.getElementById("pinora-panel");
        if (!panel || panel.closest("[hidden]")) return;
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const send = async (url: string, method: string, body?: unknown) => {
    setError(null);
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
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!capture.trim()) return;
    setSaving(true);
    const ok = await send("/api/pinora/items", "POST", { capture, boardId: captureBoard || null, memberData: captureMember });
    setSaving(false);
    if (ok) {
      setCapture("");
      setCaptureMember(false);
      reload();
    }
  };

  // A file dropped or chosen waits here for its title and the "no member
  // data" confirmation before it is sent.
  const [captureMember, setCaptureMember] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [fileTitle, setFileTitle] = useState("");
  const [fileConfirmed, setFileConfirmed] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileProblem = (() => {
    if (!pendingFile) return null;
    const byName = checkFileName(pendingFile.name);
    if (!byName.ok) return byName.error;
    if (pendingFile.size > MAX_WEB_FILE) return `ไฟล์ใหญ่เกิน ${humanSize(MAX_WEB_FILE)} — เก็บเป็นลิงก์แทน`;
    return null;
  })();
  const pickFile = (f: File | null | undefined) => {
    if (!f) return;
    setPendingFile(f);
    setFileTitle("");
    setFileConfirmed(false);
    setError(null);
  };
  const upload = async () => {
    if (!pendingFile || fileProblem || !fileConfirmed) return;
    setUploading(true);
    setError(null);
    const form = new FormData();
    form.append("file", pendingFile);
    form.append("title", fileTitle);
    form.append("boardId", captureBoard);
    form.append("noMemberData", "1");
    try {
      const res = await fetch("/api/pinora/files", { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setError(data.error ?? "อัปโหลดไม่สำเร็จ");
      setPendingFile(null);
      reload();
    } catch {
      setError("อัปโหลดไม่สำเร็จ ลองใหม่อีกครั้ง");
    } finally {
      setUploading(false);
    }
  };

  const newChecklist = async (templateId: string | null) => {
    const ok = templateId
      ? await send("/api/pinora/items", "POST", { templateId, boardId: captureBoard || null })
      : await send("/api/pinora/items", "POST", { kind: "checklist", title: "Checklist ใหม่", boardId: captureBoard || null });
    if (ok) {
      await reload();
      setOpenItem(ok.id);
    }
  };

  const togglePin = async (it: PinListItem) => {
    if (await send(`/api/pinora/items/${it.id}`, "PATCH", { pinned: !it.pinned })) reload();
  };

  const addBoard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBoard?.trim()) return setNewBoard(null);
    const colors = Object.keys(BOARD_COLORS);
    const b = await send("/api/pinora/boards", "POST", { name: newBoard, color: colors[(boards?.length ?? 0) % colors.length] });
    if (b) {
      setNewBoard(null);
      await loadBoards();
      setBoardId(b.id);
    }
  };

  const saveBoard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!board || !editingBoard) return;
    if (await send(`/api/pinora/boards/${board.id}`, "PATCH", editingBoard)) {
      setEditingBoard(null);
      loadBoards();
    }
  };

  // Where a card's title goes: a link or file through the server when it is
  // marked มีข้อมูลสมาชิก (checked and logged), straight to the link otherwise.
  const hrefOf = (it: PinListItem) =>
    it.kind === "file" ? `/api/pinora/items/${it.id}/file` : it.memberData ? `/api/pinora/items/${it.id}/open` : it.url ?? "#";

  const card = (it: PinListItem, accent: boolean) => {
    const b = it.boardId ? boardName.get(it.boardId) : null;
    const pct = it.stepCount ? Math.round((it.doneCount / it.stepCount) * 100) : 0;
    const opensOut = !it.locked && (it.kind === "file" || (it.kind === "link" && !!it.url));
    return (
      <div
        key={it.id}
        className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col gap-2 min-w-0"
        style={accent ? { borderTop: `3px solid ${colorOf(b?.color)}` } : undefined}
      >
        <div className="flex gap-1.5 flex-wrap">
          <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${KIND_CHIP[it.kind]}`}>{KIND_LABEL[it.kind]}</span>
          {it.memberData && <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-red-100 text-red-800">มีข้อมูลสมาชิก</span>}
          {b && !boardId && <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">{b.name}</span>}
          {it.tags.map((t) => (
            <span key={t} className="text-xs px-2 py-0.5 rounded-full bg-slate-50 text-slate-600 border border-slate-200">
              #{t}
            </span>
          ))}
        </div>
        {it.locked ? (
          <div className="font-semibold text-slate-700 break-words flex gap-1.5 items-start">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="mt-1 shrink-0" aria-hidden="true">
              <rect x="5" y="11" width="14" height="10" rx="2" />
              <path d="M8 11V7a4 4 0 0 1 8 0v4" />
            </svg>
            {it.title}
          </div>
        ) : opensOut ? (
          <a href={hrefOf(it)} target="_blank" rel="noopener noreferrer" className="font-semibold text-slate-900 hover:text-teal-800 break-words">
            {it.title}
          </a>
        ) : (
          <button type="button" onClick={() => setOpenItem(it.id)} className="text-left font-semibold text-slate-900 hover:text-teal-800 break-words">
            {it.title}
          </button>
        )}
        {it.locked && <div className="text-sm text-slate-500">เปิดได้เฉพาะผู้มีสิทธิ์ดูข้อมูลสมาชิก</div>}
        {!it.locked && it.kind === "link" && <div className="text-sm text-slate-600 truncate">{hostOf(it.url)}</div>}
        {!it.locked && it.kind === "file" && (
          <>
            {it.fileType?.startsWith("image/") && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`/api/pinora/items/${it.id}/file`} alt="" loading="lazy" className="w-full max-h-40 object-cover rounded-lg border border-slate-100" />
            )}
            <div className="text-sm text-slate-600 truncate">
              {it.fileName} · {humanSize(it.fileSize)}
            </div>
          </>
        )}
        {it.kind === "note" && it.body && <div className="text-sm text-slate-600 line-clamp-3 whitespace-pre-line">{it.body}</div>}
        {it.kind === "checklist" && (
          <>
            <div className="h-1.5 bg-slate-100 rounded" role="img" aria-label={`เสร็จ ${it.doneCount} จาก ${it.stepCount} ขั้นตอน`}>
              <div className="h-1.5 rounded bg-amber-400" style={{ width: `${pct}%` }} />
            </div>
            <div className="text-sm text-slate-600">
              เสร็จ {it.doneCount} จาก {it.stepCount} ขั้นตอน
            </div>
          </>
        )}
        <div className="mt-auto pt-1 flex items-center gap-1 text-xs text-slate-500">
          <span className="flex-1 truncate">
            {it.createdByName ? `${it.createdByName} · ` : ""}
            {dateTh(it.createdAt)}
          </span>
          {!it.locked && (
            <>
              <button type="button" onClick={() => togglePin(it)} className="px-2 py-1 rounded hover:bg-slate-100 text-slate-600" aria-pressed={it.pinned}>
                {it.pinned ? "เลิกปักหมุด" : "ปักหมุด"}
              </button>
              <button type="button" onClick={() => setOpenItem(it.id)} className="px-2 py-1 rounded hover:bg-slate-100 text-slate-600">
                {it.kind === "checklist" ? "เปิด" : "แก้ไข"}
              </button>
              <button type="button" onClick={() => setConfirmItemDelete(it)} className="px-2 py-1 rounded hover:bg-red-50 text-red-700">
                ลบ
              </button>
            </>
          )}
        </div>
      </div>
    );
  };

  const grid = "grid gap-3.5 [grid-template-columns:repeat(auto-fill,minmax(min(260px,100%),1fr))]";

  return (
    <div id="pinora-panel" className="flex flex-wrap rounded-xl overflow-hidden border border-slate-200 bg-slate-100 min-h-[640px]">
      <nav aria-label="บอร์ด" className="flex-[1_1_240px] max-w-full md:max-w-[280px] bg-[#16202B] p-4 flex flex-col gap-1">
        <div className="flex items-center gap-2.5 px-3 pb-4">
          <div className="w-8 h-8 rounded-lg bg-[#2BB3A3] flex items-center justify-center">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#16202B" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 17v5" />
              <path d="M9 3h6l-1 6 4 4H6l4-4z" />
            </svg>
          </div>
          <div>
            <div className="text-white font-bold text-lg leading-tight">Pinora</div>
            <div className="text-[#8E9BAA] text-xs">ลิงก์ โน้ต และ Checklist ของฝ่าย</div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setBoardId(null)}
          aria-current={boardId === null ? "page" : undefined}
          className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-left text-[15px] ${boardId === null ? "bg-[#24313F] text-white font-semibold" : "text-[#C9D2DC] hover:bg-[#1E2A36]"}`}
        >
          <span className="flex-1">ทั้งหมด</span>
          <span className="text-xs text-[#8E9BAA]">{total}</span>
        </button>
        {boards?.map((b) => (
          <button
            key={b.id}
            type="button"
            onClick={() => setBoardId(b.id)}
            aria-current={boardId === b.id ? "page" : undefined}
            className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-left text-[15px] ${boardId === b.id ? "bg-[#24313F] text-white font-semibold" : "text-[#C9D2DC] hover:bg-[#1E2A36]"}`}
          >
            <span className="w-2 h-2 rounded-sm shrink-0" style={{ background: colorOf(b.color) }} aria-hidden="true" />
            <span className="flex-1 min-w-0 truncate">{b.name}</span>
            <span className="text-xs text-[#8E9BAA]">{b.count}</span>
          </button>
        ))}
        {boards && boards.length === 0 && (
          <button
            type="button"
            onClick={async () => (await send("/api/pinora/boards", "POST", { defaults: true })) && loadBoards()}
            className="mt-2 mx-1 px-3 py-2.5 rounded-lg bg-[#2BB3A3] text-[#16202B] font-semibold text-sm"
          >
            สร้างบอร์ดตั้งต้น 7 บอร์ด
          </button>
        )}
        {newBoard === null ? (
          <button type="button" onClick={() => setNewBoard("")} className="mt-2 px-3 py-2.5 rounded-lg text-left text-[15px] text-[#8E9BAA] hover:bg-[#1E2A36]">
            + สร้างบอร์ด
          </button>
        ) : (
          <form onSubmit={addBoard} className="mt-2 flex gap-1.5 px-1">
            <label htmlFor="pinora-new-board" className="sr-only">
              ชื่อบอร์ดใหม่
            </label>
            <input
              id="pinora-new-board"
              autoFocus
              value={newBoard}
              onChange={(e) => setNewBoard(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && setNewBoard(null)}
              placeholder="ชื่อบอร์ด"
              className="flex-1 min-w-0 rounded-md px-2 py-2 text-sm bg-[#24313F] text-white placeholder:text-[#8E9BAA] border border-[#3A4654]"
            />
            <button type="submit" className="px-3 rounded-md bg-[#2BB3A3] text-[#16202B] text-sm font-semibold">
              เพิ่ม
            </button>
          </form>
        )}
      </nav>

      <main className="flex-[999_1_520px] min-w-0 p-5 md:p-8 flex flex-col gap-6">
        <div className="flex flex-wrap gap-3 items-center justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <h2 className="m-0 text-2xl font-bold text-slate-900 truncate">{board?.name ?? "ทั้งหมด"}</h2>
            {board && !editingBoard && (
              <button type="button" onClick={() => setEditingBoard({ name: board.name, color: board.color })} className="text-sm text-teal-800 underline">
                แก้บอร์ด
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="flex items-center gap-2.5 bg-white border border-slate-300 rounded-lg px-3.5 py-2.5 min-w-[260px] text-slate-600 text-[15px]"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <span className="flex-1 text-left">ค้นหาลิงก์ โน้ต Checklist…</span>
            <span className="font-mono text-xs border border-slate-300 rounded px-1.5 py-0.5">Ctrl K</span>
          </button>
        </div>

        {board && editingBoard && (
          <form onSubmit={saveBoard} className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap gap-3 items-end">
            <label className="flex flex-col gap-1 text-sm text-slate-700 flex-[1_1_220px]">
              ชื่อบอร์ด
              <input
                value={editingBoard.name}
                onChange={(e) => setEditingBoard({ ...editingBoard, name: e.target.value })}
                className="border border-slate-300 rounded-md px-3 py-2 text-[15px]"
              />
            </label>
            <fieldset className="flex flex-col gap-1 text-sm text-slate-700">
              <legend className="mb-1">สี</legend>
              <div className="flex gap-1.5">
                {Object.entries(BOARD_COLORS).map(([key, hex]) => (
                  <button
                    key={key}
                    type="button"
                    aria-label={`สี ${key}`}
                    aria-pressed={editingBoard.color === key}
                    onClick={() => setEditingBoard({ ...editingBoard, color: key })}
                    className={`w-8 h-8 rounded-md border-2 ${editingBoard.color === key ? "border-slate-900" : "border-transparent"}`}
                    style={{ background: hex }}
                  />
                ))}
              </div>
            </fieldset>
            <button type="submit" className="px-4 py-2 rounded-md bg-teal-800 text-white text-sm font-semibold min-h-[40px]">
              บันทึก
            </button>
            <button type="button" onClick={() => setEditingBoard(null)} className="px-3 py-2 rounded-md border border-slate-300 text-sm min-h-[40px]">
              ยกเลิก
            </button>
            <button type="button" onClick={() => setConfirmBoardDelete(true)} className="ml-auto px-3 py-2 rounded-md text-sm text-red-700 hover:bg-red-50 min-h-[40px]">
              ลบบอร์ด
            </button>
          </form>
        )}

        <form
          onSubmit={save}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes("Files")) {
              e.preventDefault();
              setDragOver(true);
            }
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            if (!e.dataTransfer.files.length) return;
            e.preventDefault();
            setDragOver(false);
            pickFile(e.dataTransfer.files[0]);
          }}
          className={`bg-white border-[1.5px] border-dashed rounded-2xl p-4 flex flex-wrap gap-3 items-center ${dragOver ? "border-teal-700 bg-teal-50" : "border-slate-400"}`}
        >
          <label htmlFor="pinora-capture" className="font-semibold text-[15px]">
            เก็บด่วน
          </label>
          <input
            id="pinora-capture"
            value={capture}
            onChange={(e) => setCapture(e.target.value)}
            placeholder="วางลิงก์ พิมพ์โน้ตสั้นๆ หรือลากไฟล์มาวาง ใส่ #แท็ก ได้"
            className="flex-[1_1_300px] min-w-0 text-[15px] border border-slate-300 rounded-lg px-3 py-2.5"
          />
          <label htmlFor="pinora-capture-board" className="sr-only">
            เก็บลงบอร์ด
          </label>
          <select
            id="pinora-capture-board"
            value={captureBoard}
            onChange={(e) => setCaptureBoard(e.target.value)}
            className="text-[15px] border border-slate-300 rounded-lg px-3 py-2.5 bg-white max-w-full"
          >
            <option value="">ไม่ใส่บอร์ด</option>
            {boards?.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <button type="submit" disabled={saving || !capture.trim()} className="font-semibold text-[15px] bg-teal-800 text-white rounded-lg px-5 min-h-[44px] disabled:opacity-50">
            {saving ? "กำลังบันทึก…" : "บันทึก"}
          </button>
          <label className="font-semibold text-[15px] border border-slate-300 rounded-lg px-4 min-h-[44px] flex items-center cursor-pointer hover:bg-slate-50 focus-within:ring-2 focus-within:ring-teal-700">
            แนบไฟล์
            <input
              type="file"
              className="sr-only"
              accept=".pdf,.png,.jpg,.jpeg,.gif,.webp,.docx,.pptx,.txt,.md"
              onChange={(e) => {
                pickFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
          <label className="basis-full flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={captureMember} onChange={(e) => setCaptureMember(e.target.checked)} className="w-4 h-4 accent-red-700" />
            มีข้อมูลสมาชิก (เช่น ลิงก์ไฟล์รายการหักในไดรฟ์ภายใน) — เปิดได้เฉพาะผู้มีสิทธิ์ และบันทึกทุกครั้งที่เปิด
          </label>
          {pendingFile && (
            <div className="basis-full rounded-xl border border-slate-200 bg-slate-50 p-3 flex flex-col gap-2" role="group" aria-label="ไฟล์ที่จะเก็บ">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-semibold break-all">{pendingFile.name}</span>
                <span className="text-slate-500">{humanSize(pendingFile.size)}</span>
                <button type="button" onClick={() => setPendingFile(null)} className="ml-auto text-slate-600 underline">
                  ยกเลิก
                </button>
              </div>
              {fileProblem ? (
                <p role="alert" className="m-0 text-sm text-red-700">
                  {fileProblem}
                </p>
              ) : (
                <>
                  <label className="flex flex-col gap-1 text-sm text-slate-700">
                    ชื่อบนการ์ด (เว้นว่าง = ใช้ชื่อไฟล์)
                    <input value={fileTitle} onChange={(e) => setFileTitle(e.target.value)} className="border border-slate-300 rounded-lg px-3 py-2 text-[15px] bg-white" />
                  </label>
                  <label className="flex items-start gap-2 text-sm text-slate-800">
                    <input type="checkbox" checked={fileConfirmed} onChange={(e) => setFileConfirmed(e.target.checked)} className="w-4 h-4 mt-0.5 accent-teal-800" />
                    ยืนยันว่าไฟล์นี้ไม่มีข้อมูลสมาชิก (ชื่อ เลขสมาชิก เลขบัตร ยอดเงินรายคน) — ไฟล์ที่มีให้เก็บเป็นลิงก์ไดรฟ์ภายในแทน
                  </label>
                  <button
                    type="button"
                    onClick={upload}
                    disabled={!fileConfirmed || uploading}
                    className="self-start font-semibold text-[15px] bg-teal-800 text-white rounded-lg px-5 min-h-[44px] disabled:opacity-50"
                  >
                    {uploading ? "กำลังอัปโหลด…" : "เก็บไฟล์"}
                  </button>
                </>
              )}
            </div>
          )}
          <div className="basis-full flex flex-wrap gap-x-4 gap-y-1 items-center text-sm text-slate-600">
            <span>มีลิงก์ = เก็บเป็นลิงก์ (คำที่เหลือเป็นชื่อ) · ไม่มีลิงก์ = เก็บเป็นโน้ต</span>
            <span className="flex flex-wrap gap-x-2 gap-y-1 items-center">
              <span>สร้าง Checklist:</span>
              {CHECKLIST_TEMPLATES.map((t) => (
                <button key={t.id} type="button" onClick={() => newChecklist(t.id)} className="text-teal-800 underline">
                  {t.name}
                </button>
              ))}
              <button type="button" onClick={() => newChecklist(null)} className="text-teal-800 underline">
                ว่าง
              </button>
            </span>
          </div>
        </form>

        {error && (
          <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {error}
          </p>
        )}

        {!boardId && pinned.length > 0 && (
          <section className="flex flex-col gap-3">
            <h3 className="m-0 text-base font-semibold text-slate-700">ปักหมุด</h3>
            <div className={grid}>
              {pinned.map((it) => card(it, true))}
            </div>
          </section>
        )}

        <section className="flex flex-col gap-3">
          <h3 className="m-0 text-base font-semibold text-slate-700">{boardId ? "รายการในบอร์ด" : "เพิ่มล่าสุด"}</h3>
          {loading ? (
            <p className="text-sm text-slate-500">กำลังโหลด…</p>
          ) : items.length === 0 ? (
            <p className="text-sm text-slate-600 bg-white border border-slate-200 rounded-xl p-4">
              {boardId ? "บอร์ดนี้ยังว่าง — วางลิงก์หรือพิมพ์โน้ตในช่องเก็บด่วนด้านบน" : "ยังไม่มีรายการ — วางลิงก์หรือพิมพ์โน้ตในช่องเก็บด่วนด้านบน"}
            </p>
          ) : (
            <div className={grid}>
              {(boardId ? [...items].sort((a, b) => Number(b.pinned) - Number(a.pinned)) : items).map((it) => card(it, !!boardId && it.pinned))}
            </div>
          )}
        </section>

        <details
          className="bg-white border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-700"
          open={lineOpen}
          onToggle={(e) => setLineOpen((e.currentTarget as HTMLDetailsElement).open)}
        >
          <summary className="cursor-pointer font-semibold">
            เก็บผ่าน LINE{" "}
            <span className="font-normal text-slate-500">
              {lineGroup ? `· รับจากกลุ่ม ${lineGroupName}` : "· ยังไม่ได้ตั้งกลุ่ม"}
            </span>
          </summary>
          <div className="mt-3 flex flex-col gap-2">
            <p className="m-0">
              ในกลุ่ม LINE ที่เลือกไว้ พิมพ์ <span className="font-mono bg-slate-100 px-1.5 rounded">pin ลิงก์หรือข้อความ #บอร์ด #แท็ก</span> บอตจะเก็บเข้า Pinora แล้วตอบลิงก์กลับ
              — #คำที่ตรงกับชื่อบอร์ดจะเลือกบอร์ดให้ #คำอื่นเป็นแท็ก
            </p>
            <p className="m-0 text-slate-500">
              รับได้กลุ่มเดียว กลุ่มอื่นบอตยังเงียบเหมือนเดิม · ยังรับไฟล์และรูปไม่ได้ · กลุ่มต้องมีบอตอยู่ก่อน (เชิญ LINE OA เข้ากลุ่มแล้วพิมพ์อะไรสักข้อความ)
            </p>
            <label className="flex flex-wrap items-center gap-2">
              <span>กลุ่มที่รับคำสั่ง pin</span>
              <select
                value={lineGroup}
                onChange={(e) => saveLineGroup(e.target.value)}
                className="border border-slate-300 rounded-lg px-3 py-2 bg-white max-w-full"
              >
                <option value="">ไม่รับจาก LINE</option>
                {lineGroups?.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.note ?? g.name ?? "กลุ่มไม่มีชื่อ"}
                    {g.note && g.name ? ` (${g.name})` : ""}
                  </option>
                ))}
              </select>
            </label>
            {lineNotice && <p className="m-0 text-green-700">{lineNotice}</p>}
          </div>
        </details>
      </main>

      {searchOpen && (
        <PinoraSearch
          boards={boards ?? []}
          onClose={() => setSearchOpen(false)}
          onOpenItem={(id) => {
            setSearchOpen(false);
            setOpenItem(id);
          }}
        />
      )}
      {openItem && (
        <PinoraItemDetail
          id={openItem}
          boards={boards ?? []}
          onClose={() => setOpenItem(null)}
          onChanged={reload}
          onOpenItem={setOpenItem}
        />
      )}
      <ConfirmDialog
        open={confirmBoardDelete}
        title={`ลบบอร์ด "${board?.name ?? ""}"?`}
        description="รายการในบอร์ดไม่หาย ยังอยู่ในทั้งหมด"
        confirmLabel="ลบบอร์ด"
        onCancel={() => setConfirmBoardDelete(false)}
        onConfirm={async () => {
          setConfirmBoardDelete(false);
          if (board && (await send(`/api/pinora/boards/${board.id}`, "DELETE"))) {
            setEditingBoard(null);
            setBoardId(null);
            reload();
          }
        }}
      />
      <ConfirmDialog
        open={!!confirmItemDelete}
        title={`ลบ "${confirmItemDelete?.title ?? ""}"?`}
        description={confirmItemDelete?.kind === "checklist" ? "ขั้นตอนทั้งหมดของ Checklist นี้จะหายไปด้วย" : undefined}
        confirmLabel="ลบ"
        onCancel={() => setConfirmItemDelete(null)}
        onConfirm={async () => {
          const it = confirmItemDelete;
          setConfirmItemDelete(null);
          if (it && (await send(`/api/pinora/items/${it.id}`, "DELETE"))) reload();
        }}
      />
    </div>
  );
}
