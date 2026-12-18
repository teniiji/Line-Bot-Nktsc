"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { formatAmount } from "@/lib/format";
import { DeductionRoundSummary, DeductionUnitRow } from "@/lib/types";
import ConfirmDialog from "@/components/ConfirmDialog";
import { describeDeductionPeriod } from "@/lib/deductionPeriod";
import {
  filesForPeriod,
  isDeductionWorkbook,
  notForUnits,
  keysToRemember,
  matchFolderFile,
  suggestUnitName,
  type MatchVia,
  dropShortMonths,
} from "@/lib/deductionFileMatch";
import {
  UNIT_FILTERS,
  UNIT_FILTER_LABELS,
  filterUnits,
  type UnitFilter,
} from "@/lib/listSearch";

interface BulkRow {
  file: File;
  // Where it came from inside what was dropped or chosen — the folder names
  // are what match most units (lib/deductionFileMatch.ts).
  path: string;
  unitName: string | null;
  via: MatchVia | "staff" | null;
  keys: string[];
  // Whether to upload it. Off by default for a unit that already has a file:
  // uploading again would reset a file already sent back to ยังไม่ส่ง.
  include: boolean;
}

const VIA_TEXT: Record<string, string> = {
  remembered: "จำจากครั้งก่อน",
  file: "จากชื่อไฟล์",
  folder: "จากชื่อโฟลเดอร์",
  staff: "เลือกเอง",
};

// Every file under what was dropped, folders included, with its path —
// browsers hand a dropped folder over as an entry to walk, not as files.
async function filesFromDrop(items: DataTransferItemList): Promise<{ file: File; path: string }[]> {
  const out: { file: File; path: string }[] = [];
  const walk = async (entry: FileSystemEntry, prefix: string): Promise<void> => {
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) =>
        (entry as FileSystemFileEntry).file(resolve, reject)
      );
      out.push({ file, path: `${prefix}${entry.name}` });
      return;
    }
    if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      // readEntries hands back a batch at a time; empty means done.
      for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
          reader.readEntries(resolve, reject)
        );
        if (batch.length === 0) break;
        for (const child of batch) await walk(child, `${prefix}${entry.name}/`);
      }
    }
  };
  const entries = Array.from(items)
    .map((item) => item.webkitGetAsEntry?.())
    .filter((e): e is FileSystemEntry => !!e);
  for (const entry of entries) await walk(entry, "");
  return out;
}

// Uploads run with limited concurrency instead of all at once — Vercel Blob
// and the round's units table both cope fine with a handful in flight, but
// firing 60 requests simultaneously from the browser has no benefit and
// makes the progress count jump unreadably.
const BULK_UPLOAD_CONCURRENCY = 4;

const STATUS_LABEL: Record<string, string> = {
  pending: "ยังไม่ส่ง",
  sent: "ส่งแล้ว",
  failed: "ส่งไม่สำเร็จ",
  skipped: "ข้ามรอบนี้",
};

const STATUS_CLASS: Record<string, string> = {
  pending: "bg-slate-100 text-slate-600 border-slate-200",
  sent: "bg-green-50 text-green-700 border-green-200",
  failed: "bg-red-50 text-red-700 border-red-200",
  skipped: "bg-amber-50 text-amber-700 border-amber-200",
};

const VIA_LABEL: Record<string, string> = { line: "LINE", manual: "ส่งเอง" };

const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString("th-TH", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

export default function DeductionRoundsPanel() {
  const [rounds, setRounds] = useState<DeductionRoundSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [units, setUnits] = useState<DeductionUnitRow[]>([]);
  const [loadingRounds, setLoadingRounds] = useState(true);
  const [loadingUnits, setLoadingUnits] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // What the last upload read off its file — the total and where from.
  const [notice, setNotice] = useState<string | null>(null);
  const [busyUnit, setBusyUnit] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<DeductionRoundSummary | null>(null);

  // 105 units in one table, read once a month by eye. See lib/listSearch.ts.
  const [unitSearch, setUnitSearch] = useState("");
  // The units table folds away (and stays so on this browser): with sixty-odd
  // units it pushes the letters and the unit list far down the tab.
  const [tableOpen, setTableOpen] = useState(true);
  useEffect(() => {
    try {
      setTableOpen(localStorage.getItem("deduction-units-open") !== "0");
    } catch {
      // stays open
    }
  }, []);
  const toggleTable = () =>
    setTableOpen((o) => {
      try {
        localStorage.setItem("deduction-units-open", o ? "0" : "1");
      } catch {
        // remembered for this visit only
      }
      return !o;
    });
  const [unitFilter, setUnitFilter] = useState<UnitFilter>("all");

  const [showNew, setShowNew] = useState(false);
  const [newPeriod, setNewPeriod] = useState("");
  const [newLabel, setNewLabel] = useState("");
  const [labelTouched, setLabelTouched] = useState(false);
  const [creating, setCreating] = useState(false);

  // One hidden input reused for every row: the row that opened it is held here
  // so the change handler knows which unit the chosen file belongs to.
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadTargetRef = useRef<string | null>(null);

  // Bulk upload: pick every unit's file at once instead of the per-row
  // click → find file → confirm cycle, matching each file to a unit by name
  // (lib/deductionFileMatch.ts) and letting staff fix any file the matcher
  // wasn't confident about before anything is actually sent.
  const bulkFileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [bulkFound, setBulkFound] = useState<{
    total: number;
    inPeriod: boolean;
    // Workbooks that are not a unit's file (lib/deductionFileMatch.ts
    // notForUnits), left out of the matching, and why.
    skipped: { path: string; reason: string }[];
  } | null>(null);
  const [confirmSendAll, setConfirmSendAll] = useState(false);
  // The name a file with no unit to match would be added under, by row.
  const [newUnitNames, setNewUnitNames] = useState<Record<number, string>>({});
  const [addingUnit, setAddingUnit] = useState<number | null>(null);
  const [sendingAll, setSendingAll] = useState<{ done: number; total: number } | null>(null);
  const [showBulk, setShowBulk] = useState(false);
  const [bulkRows, setBulkRows] = useState<BulkRow[]>([]);
  const [bulkUploading, setBulkUploading] = useState(false);
  const [bulkProgress, setBulkProgress] = useState({ done: 0, total: 0 });
  const [bulkSummary, setBulkSummary] = useState<{ ok: number; failed: string[] } | null>(null);

  const fetchRounds = useCallback(async () => {
    setLoadingRounds(true);
    const res = await fetch("/api/deduction-rounds");
    const body = await res.json();
    setRounds(body.data ?? []);
    setLoadingRounds(false);
    return body.data as DeductionRoundSummary[] | undefined;
  }, []);

  // Renaming a unit from its row (lib/unitRename.ts): the name moves with
  // the unit to every round and to the file names remembered for it.
  const [renaming, setRenaming] = useState<{ fileId: string; unitId: string; name: string } | null>(null);
  // A unit being taken out of the round (lib/unitRemove.ts); moveTo is the
  // unit its file goes to, "" to drop the file with it.
  const [removing, setRemoving] = useState<{ unitName: string; hasFile: boolean; moveTo: string } | null>(null);
  const startRemove = (u: { unitName: string; fileUrl: string | null }) => {
    // The unit a month-named copy ("… ธค") was split off from: of the units
    // not named for a month themselves, the one whose name shares the
    // longest beginning with this one's.
    const shared = (a: string, b: string) => {
      let i = 0;
      while (i < a.length && a[i] === b[i]) i++;
      return i;
    };
    const bare = dropShortMonths(u.unitName).replace(/\s+/g, " ").trim();
    const best = units
      .filter((o) => o.unitName !== u.unitName && o.sendStatus !== "sent" && (!u.fileUrl || !o.fileUrl))
      .filter((o) => dropShortMonths(o.unitName).replace(/\s+/g, " ").trim() === o.unitName.trim())
      .map((o) => ({ name: o.unitName, n: shared(o.unitName, bare) }))
      .sort((a, b) => b.n - a.n)[0];
    setRemoving({ unitName: u.unitName, hasFile: Boolean(u.fileUrl), moveTo: u.fileUrl && best && best.n >= 4 ? best.name : "" });
  };
  const confirmRemove = async () => {
    if (!removing || !selectedId) return;
    setBusyUnit(removing.unitName);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/deduction-rounds/${selectedId}/units`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ unitName: removing.unitName, moveTo: removing.moveTo || null }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(`${removing.unitName}: ${body.error || "ลบไม่สำเร็จ"}`);
        return;
      }
      setNotice(
        body.moved
          ? `ลบ "${removing.unitName}" แล้ว — ย้ายไฟล์ไปที่ "${removing.moveTo}"`
          : `ลบ "${removing.unitName}" ออกจากรอบนี้และรายชื่อหน่วยงานแล้ว`
      );
      setRemoving(null);
      await Promise.all([fetchUnits(selectedId), fetchRounds()]);
    } finally {
      setBusyUnit(null);
    }
  };
  const saveRename = async () => {
    if (!renaming) return;
    setError(null);
    setNotice(null);
    const res = await fetch(`/api/organization-units/${renaming.unitId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: renaming.name }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(body.error || "เปลี่ยนชื่อไม่สำเร็จ");
      return;
    }
    setNotice(`เปลี่ยนชื่อหน่วยงานเป็น "${body.name}" แล้ว — ทุกรอบและชื่อไฟล์ที่จำไว้ใช้ชื่อใหม่`);
    setRenaming(null);
    if (selectedId) await fetchUnits(selectedId);
  };

  const fetchUnits = useCallback(async (roundId: string) => {
    setLoadingUnits(true);
    const res = await fetch(`/api/deduction-rounds/${roundId}`);
    const body = await res.json();
    setUnits(body.data ?? []);
    setLoadingUnits(false);
  }, []);

  useEffect(() => {
    fetchRounds().then((data) => {
      if (data && data.length > 0) setSelectedId((prev) => prev ?? data[0].id);
    });
  }, [fetchRounds]);

  useEffect(() => {
    if (selectedId) fetchUnits(selectedId);
    else setUnits([]);
    // Switching rounds mid-review would otherwise leave bulk rows matched
    // against the previous round's unit list, silently uploading into the
    // wrong round if confirmed.
    setShowBulk(false);
    setBulkRows([]);
    setBulkSummary(null);
  }, [selectedId, fetchUnits]);

  const createRound = async () => {
    setCreating(true);
    setError(null);
    try {
      const res = await fetch("/api/deduction-rounds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ period: newPeriod.trim(), label: newLabel.trim() }),
      });
      const body = await res.json();
      if (!res.ok) {
        setError(body.error || "สร้างรอบไม่สำเร็จ");
        return;
      }
      setShowNew(false);
      setNewPeriod("");
      setNewLabel("");
      setLabelTouched(false);
      await fetchRounds();
      setSelectedId(body.id);
    } finally {
      setCreating(false);
    }
  };

  const openFilePicker = (unitName: string) => {
    uploadTargetRef.current = unitName;
    fileInputRef.current?.click();
  };

  const handleFileChosen = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const unitName = uploadTargetRef.current;
    // Reset immediately so picking the same file twice in a row still fires.
    e.target.value = "";
    if (!file || !unitName || !selectedId) return;

    setBusyUnit(unitName);
    setError(null);
    setNotice(null);
    try {
      const form = new FormData();
      form.append("unitName", unitName);
      form.append("file", file);
      const res = await fetch(`/api/deduction-rounds/${selectedId}/upload`, {
        method: "POST",
        body: form,
      });
      const body = await res.json();
      if (!res.ok) {
        setError(`${unitName}: ${body.error || "อัปโหลดไม่สำเร็จ"}`);
        return;
      }
      setNotice(
        body.amount != null
          ? `${unitName}: ยอดรวม ${formatAmount(body.amount)}${
              body.memberCount != null ? ` · ${body.memberCount} ราย` : ""
            }${body.amountColumn ? ` (อ่านจากคอลัมน์ "${body.amountColumn}")` : ""}`
          : `${unitName}: อัปโหลดแล้ว แต่หาคอลัมน์ยอดเงินในไฟล์ไม่เจอ จึงไม่มียอดรวม`
      );
      await Promise.all([fetchUnits(selectedId), fetchRounds()]);
    } finally {
      setBusyUnit(null);
    }
  };

  // Totals for files uploaded before they were read on upload.
  const unreadTotals = units.filter((u) => u.fileUrl && u.amount == null).length;
  const readTotals = async () => {
    if (!selectedId) return;
    setError(null);
    setNotice(null);
    setBusyUnit("*");
    try {
      const res = await fetch(`/api/deduction-rounds/${selectedId}/read-totals`, { method: "POST" });
      const body = await res.json();
      if (!res.ok) {
        setError(body.error || "อ่านยอดไม่สำเร็จ");
        return;
      }
      setNotice(
        `อ่านยอดรวมได้ ${body.read} ไฟล์` +
          (body.unreadable?.length ? ` · อ่านไม่ได้ ${body.unreadable.length} ไฟล์: ${body.unreadable.join(", ")}` : "")
      );
      await fetchUnits(selectedId);
    } finally {
      setBusyUnit(null);
    }
  };

  const openBulkPicker = () => {
    setBulkSummary(null);
    bulkFileInputRef.current?.click();
  };

  const openFolderPicker = () => {
    setBulkSummary(null);
    folderInputRef.current?.click();
  };

  // Files from the picker, a chosen folder, or a drop: keep this month's
  // workbooks, match each to a unit, and lay them out for a look first.
  const ingest = async (entries: { file: File; path: string }[]) => {
    const selectedRound = rounds.find((r) => r.id === selectedId);
    const workbooks = entries.filter((e) => isDeductionWorkbook(e.file.name));
    if (workbooks.length === 0) {
      setError("ไม่พบไฟล์ Excel (.xlsx / .xls) ในที่เลือก");
      return;
    }
    const inRound = selectedRound ? filesForPeriod(workbooks, selectedRound.period) : workbooks;
    const skipped = inRound
      .map((e) => ({ path: e.path, reason: notForUnits(e.file.name) }))
      .filter((x): x is { path: string; reason: string } => x.reason !== null);
    const chosen = inRound.filter((e) => notForUnits(e.file.name) === null);
    if (chosen.length === 0) {
      setError(`ไม่พบไฟล์รายการหักของหน่วยงานในที่เลือก — ข้าม ${skipped.length} ไฟล์ที่เป็นไฟล์รวม ผลหักไม่ได้ หรือ Statement`);
      return;
    }
    let remembered = new Map<string, string>();
    try {
      const res = await fetch("/api/deduction-rounds/aliases");
      const body = await res.json();
      remembered = new Map((body.data ?? []).map((a: { key: string; unitName: string }) => [a.key, a.unitName]));
    } catch {
      // Matching still works without the memory, just less of it.
    }
    const unitNames = units.map((u) => u.unitName);
    const hasFile = new Set(units.filter((u) => u.fileUrl).map((u) => u.unitName));
    const rows: BulkRow[] = chosen.map(({ file, path }) => {
      const match = matchFolderFile(path, unitNames, remembered);
      return {
        file,
        path,
        unitName: match.unitName,
        via: match.via,
        keys: match.keys,
        include: !!match.unitName && !hasFile.has(match.unitName),
      };
    });
    // The ones needing a person first, then by unit.
    rows.sort((a, b) =>
      a.unitName === b.unitName
        ? a.path.localeCompare(b.path, "th")
        : !a.unitName
          ? -1
          : !b.unitName
            ? 1
            : a.unitName.localeCompare(b.unitName, "th")
    );
    setError(null);
    setBulkFound({ total: workbooks.length, inPeriod: inRound.length !== workbooks.length, skipped });
    setNewUnitNames({});
    setBulkRows(rows);
    setBulkSummary(null);
    setShowBulk(true);
  };

  const handleBulkFilesChosen = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;
    // A chosen folder gives each file its path inside it.
    void ingest(files.map((file) => ({ file, path: file.webkitRelativePath || file.name })));
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (!selectedId) return;
    const entries = await filesFromDrop(e.dataTransfer.items);
    if (entries.length > 0) void ingest(entries);
  };

  const updateBulkRowUnit = (index: number, unitName: string | null) => {
    const hasFile = new Set(units.filter((u) => u.fileUrl).map((u) => u.unitName));
    setBulkRows((prev) =>
      prev.map((r, i) =>
        i === index ? { ...r, unitName, via: unitName ? "staff" : null, include: !!unitName && !hasFile.has(unitName) } : r
      )
    );
  };

  // A file for a recipient the round does not list yet: add it, then put the
  // file on it (app/api/deduction-rounds/[id]/units).
  const addUnitForRow = async (index: number, name: string) => {
    if (!selectedId || !name.trim()) return;
    setAddingUnit(index);
    setError(null);
    try {
      const res = await fetch(`/api/deduction-rounds/${selectedId}/units`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error || "เพิ่มหน่วยงานไม่สำเร็จ");
        return;
      }
      await Promise.all([fetchUnits(selectedId), fetchRounds()]);
      setBulkRows((prev) =>
        prev.map((r, i) => (i === index ? { ...r, unitName: body.unitName, via: "staff", include: true } : r))
      );
    } finally {
      setAddingUnit(null);
    }
  };

  const toggleBulkRow = (index: number) => {
    setBulkRows((prev) => prev.map((r, i) => (i === index ? { ...r, include: !r.include } : r)));
  };

  const removeBulkRow = (index: number) => {
    setBulkRows((prev) => prev.filter((_, i) => i !== index));
  };

  const cancelBulk = () => {
    setNewUnitNames({});
    setShowBulk(false);
    setBulkRows([]);
    setBulkSummary(null);
    setBulkFound(null);
  };

  // Units assigned to more than one selected file — uploading would just let
  // the last one silently win, which is worse than making staff resolve it
  // up front while every file is still on screen together.
  const duplicateUnitNames = (() => {
    const seen = new Set<string>();
    const dupes = new Set<string>();
    for (const row of bulkRows) {
      if (!row.unitName || !row.include) continue;
      if (seen.has(row.unitName)) dupes.add(row.unitName);
      seen.add(row.unitName);
    }
    return dupes;
  })();

  const runBulkUpload = async () => {
    if (!selectedId) return;
    const toUpload = bulkRows.filter((r) => r.include && r.unitName && !duplicateUnitNames.has(r.unitName));
    if (toUpload.length === 0) return;

    setBulkUploading(true);
    setBulkProgress({ done: 0, total: toUpload.length });
    const failed: string[] = [];
    const uploaded: BulkRow[] = [];

    let cursor = 0;
    const worker = async () => {
      while (cursor < toUpload.length) {
        const row = toUpload[cursor];
        cursor += 1;
        const form = new FormData();
        form.append("unitName", row.unitName as string);
        form.append("file", row.file);
        try {
          const res = await fetch(`/api/deduction-rounds/${selectedId}/upload`, {
            method: "POST",
            body: form,
          });
          if (!res.ok) {
            const body = await res.json().catch(() => ({}));
            failed.push(`${row.unitName}: ${body.error || "อัปโหลดไม่สำเร็จ"}`);
          } else {
            uploaded.push(row);
          }
        } catch {
          failed.push(`${row.unitName}: เชื่อมต่อไม่สำเร็จ`);
        }
        setBulkProgress((prev) => ({ ...prev, done: prev.done + 1 }));
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(BULK_UPLOAD_CONCURRENCY, toUpload.length) }, worker)
    );

    // Remember where each unit's file came from, so next month's match by
    // themselves. Files left unmatched go in too, to keep a name they share
    // from being remembered for one unit.
    const aliases = keysToRemember([...uploaded, ...bulkRows.filter((r) => !r.unitName)]);
    if (aliases.length > 0) {
      await fetch("/api/deduction-rounds/aliases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ aliases }),
      }).catch(() => undefined);
    }

    setBulkUploading(false);
    setBulkSummary({ ok: toUpload.length - failed.length, failed });
    setBulkRows([]);
    setBulkFound(null);
    setShowBulk(false);
    await Promise.all([fetchUnits(selectedId), fetchRounds()]);
  };

  // Units with a file, a LINE to send it to, and not sent yet.
  const readyForLine = units.filter(
    (u) => u.fileUrl && u.hasLineId && (u.sendStatus === "pending" || u.sendStatus === "failed")
  );
  const sendAllLine = async () => {
    if (!selectedId) return;
    setConfirmSendAll(false);
    setError(null);
    setNotice(null);
    const targets = readyForLine.map((u) => u.unitName);
    const failed: string[] = [];
    setSendingAll({ done: 0, total: targets.length });
    // One at a time: these go out to a hundred people, and a failure
    // partway is easier to read in order.
    for (const unitName of targets) {
      try {
        const res = await fetch(`/api/deduction-rounds/${selectedId}/send`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ unitName, channel: "line" }),
        });
        if (!res.ok) failed.push(unitName);
      } catch {
        failed.push(unitName);
      }
      setSendingAll((prev) => (prev ? { ...prev, done: prev.done + 1 } : prev));
    }
    setSendingAll(null);
    setNotice(
      `ส่ง LINE สำเร็จ ${targets.length - failed.length} หน่วยงาน` +
        (failed.length ? ` · ไม่สำเร็จ ${failed.length}: ${failed.join(", ")}` : "")
    );
    await Promise.all([fetchUnits(selectedId), fetchRounds()]);
  };

  const send = async (unitName: string, channel: "line" | "manual") => {
    if (!selectedId) return;
    setBusyUnit(unitName);
    setError(null);
    try {
      const res = await fetch(`/api/deduction-rounds/${selectedId}/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ unitName, channel }),
      });
      const body = await res.json();
      if (!res.ok) {
        setError(`${unitName}: ${body.error || "ส่งไม่สำเร็จ"}`);
      }
      await Promise.all([fetchUnits(selectedId), fetchRounds()]);
    } finally {
      setBusyUnit(null);
    }
  };

  const setStatus = async (unitName: string, sendStatus: "pending" | "skipped") => {
    if (!selectedId) return;
    setBusyUnit(unitName);
    setError(null);
    try {
      const res = await fetch(`/api/deduction-rounds/${selectedId}/send`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ unitName, sendStatus }),
      });
      if (!res.ok) {
        const body = await res.json();
        setError(`${unitName}: ${body.error || "อัปเดตสถานะไม่สำเร็จ"}`);
      }
      await Promise.all([fetchUnits(selectedId), fetchRounds()]);
    } finally {
      setBusyUnit(null);
    }
  };

  const confirmDeleteRound = async () => {
    if (!pendingDelete) return;
    const id = pendingDelete.id;
    setPendingDelete(null);
    await fetch(`/api/deduction-rounds/${id}`, { method: "DELETE" });
    const data = await fetchRounds();
    setSelectedId(data && data.length > 0 ? data[0].id : null);
  };

  const selected = rounds.find((r) => r.id === selectedId) ?? null;
  const totalAmount = units.reduce((sum, u) => sum + (u.amount ?? 0), 0);
  // The rows actually on screen. The totals above the table stay the round's
  // own — they are what the month is measured against, and a figure that moved
  // when a search box was typed in could not be read as progress.
  const shownUnits = filterUnits(units, unitSearch, unitFilter, (s) => STATUS_LABEL[s] ?? s);
  const unitsNarrowed = unitSearch.trim() !== "" || unitFilter !== "all";

  return (
    <div className="bg-white rounded-lg shadow">
      <div className="flex items-start justify-between gap-3 px-4 py-3 border-b border-slate-100">
        <div>
          <h2 className="font-semibold">รายการหักประจำเดือน</h2>
          <p className="text-xs text-slate-500 mt-1">
            ติดตามว่าหน่วยงานไหนมีไฟล์แล้ว ส่งแล้วหรือยัง ส่งเมื่อไร ทางไหน — สร้างรอบใหม่แล้วอัปโหลดไฟล์
            ของแต่ละหน่วยงานที่สร้างจากเครื่อง (ยังต้องสร้างไฟล์ด้วย workflow เดิม เพราะไฟล์เดือนก่อนอยู่ในเครื่อง
            ระบบบนเว็บเข้าไม่ถึง) หน่วยงานที่มี LINE UserID กดส่งจากหน้านี้ได้เลย
            ที่เหลือส่งเองแล้วกด "บันทึกว่าส่งแล้ว" เพื่อไม่ให้ตกหล่น
          </p>
        </div>
        <button
          onClick={() => setShowNew((v) => !v)}
          className="text-sm px-3 py-1.5 border border-slate-300 rounded whitespace-nowrap"
        >
          {showNew ? "ยกเลิก" : "+ สร้างรอบใหม่"}
        </button>
      </div>

      {showNew && (
        <div className="flex flex-wrap items-end gap-3 px-4 py-3 border-b border-slate-100 bg-slate-50">
          <label className="text-sm">
            <span className="block text-xs text-slate-500 mb-1">รหัสรอบ (MMYY)</span>
            <input
              value={newPeriod}
              onChange={(e) => {
                const period = e.target.value;
                setNewPeriod(period);
                // Fill the label in as they type, but stop as soon as they
                // edit it themselves so a deliberate name isn't overwritten.
                if (!labelTouched) setNewLabel(describeDeductionPeriod(period.trim()));
              }}
              placeholder="0969"
              className="border border-slate-300 rounded px-3 py-1.5 w-28 font-mono"
            />
          </label>
          <label className="text-sm">
            <span className="block text-xs text-slate-500 mb-1">ชื่อรอบ</span>
            <input
              value={newLabel}
              onChange={(e) => {
                setLabelTouched(true);
                setNewLabel(e.target.value);
              }}
              placeholder="กันยายน 2569"
              className="border border-slate-300 rounded px-3 py-1.5 w-48"
            />
          </label>
          <button
            onClick={createRound}
            disabled={creating || !newPeriod.trim() || !newLabel.trim()}
            className="text-sm px-3 py-1.5 bg-slate-900 text-white rounded disabled:opacity-50"
          >
            สร้างรอบ
          </button>
          <p className="text-xs text-slate-500">
            ระบบจะสร้างรายการครบทุกหน่วยงานให้เอง เพื่อให้เห็นว่าหน่วยไหนยังไม่ได้ทำ
          </p>
        </div>
      )}

      {error && (
        <p className="text-sm text-red-600 bg-red-50 rounded px-3 py-2 mx-4 mt-3">{error}</p>
      )}
      {notice && (
        <p className="text-sm text-green-700 bg-green-50 rounded px-3 py-2 mx-4 mt-3">{notice}</p>
      )}

      {loadingRounds ? (
        <p className="text-slate-500 text-sm py-8 text-center">กำลังโหลด…</p>
      ) : rounds.length === 0 ? (
        <p className="text-slate-500 text-sm py-8 text-center">
          ยังไม่มีรอบการหัก — กด "สร้างรอบใหม่" เพื่อเริ่ม
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2 px-4 py-3 border-b border-slate-100">
            {rounds.map((r) => (
              <button
                key={r.id}
                onClick={() => setSelectedId(r.id)}
                className={`text-sm px-3 py-1.5 rounded border ${
                  r.id === selectedId
                    ? "bg-slate-900 text-white border-slate-900"
                    : "border-slate-300 text-slate-600"
                }`}
              >
                {r.label}{" "}
                <span className={r.id === selectedId ? "text-slate-300" : "text-slate-400"}>
                  ({r.sentUnits}/{r.totalUnits})
                </span>
              </button>
            ))}
          </div>

          {selected && (
            <div className="flex flex-wrap items-center gap-4 px-4 py-3 border-b border-slate-100 text-sm">
              <span>
                มีไฟล์แล้ว <strong>{selected.readyUnits}</strong>/{selected.totalUnits}
              </span>
              <span>
                ส่งแล้ว <strong className="text-green-700">{selected.sentUnits}</strong>/
                {selected.totalUnits}
              </span>
              {selected.failedUnits > 0 && (
                <span className="text-red-600">ส่งไม่สำเร็จ {selected.failedUnits}</span>
              )}
              {totalAmount > 0 && <span>ยอดรวมที่อัปโหลด {formatAmount(totalAmount)}</span>}
              {readyForLine.length > 0 && (
                <button
                  onClick={() => setConfirmSendAll(true)}
                  disabled={sendingAll !== null}
                  className="text-white bg-green-700 rounded px-2.5 py-1 hover:bg-green-800 disabled:opacity-50"
                  title="ส่งไฟล์ทาง LINE ให้ทุกหน่วยงานที่มีไฟล์แล้ว มี LINE และยังไม่ได้ส่ง (รวมที่ส่งไม่สำเร็จ)"
                >
                  {sendingAll
                    ? `กำลังส่ง… (${sendingAll.done}/${sendingAll.total})`
                    : `📤 ส่ง LINE ทุกหน่วยที่พร้อม (${readyForLine.length})`}
                </button>
              )}
              {unreadTotals > 0 && (
                <button
                  onClick={readTotals}
                  disabled={busyUnit !== null}
                  className="text-slate-900 hover:underline disabled:opacity-50"
                  title="ไฟล์ที่อัปโหลดไว้ก่อนระบบอ่านยอดรวมได้ — อ่านจากไฟล์ที่เก็บไว้ ไม่ต้องอัปโหลดใหม่ และสถานะการส่งไม่เปลี่ยน"
                >
                  {busyUnit === "*" ? "กำลังอ่านยอด…" : `อ่านยอดจากไฟล์ที่อัปโหลดแล้ว (${unreadTotals})`}
                </button>
              )}
              <button
                onClick={() => setPendingDelete(selected)}
                className="ml-auto text-red-600 hover:underline"
              >
                ลบรอบนี้
              </button>
            </div>
          )}

          {bulkSummary && (
            <div
              className={`mx-4 mt-3 rounded px-3 py-2 text-sm ${
                bulkSummary.failed.length > 0
                  ? "bg-amber-50 text-amber-800"
                  : "bg-green-50 text-green-700"
              }`}
            >
              อัปโหลดสำเร็จ {bulkSummary.ok} ไฟล์
              {bulkSummary.failed.length > 0 && (
                <>
                  , ไม่สำเร็จ {bulkSummary.failed.length} ไฟล์:
                  <ul className="list-disc pl-5 mt-1">
                    {bulkSummary.failed.map((f, i) => (
                      <li key={i}>{f}</li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}

          {selected && !showBulk && (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
              className={`mx-4 mt-3 rounded-lg border-2 border-dashed px-4 py-5 text-center text-sm transition-colors ${
                dragging ? "border-slate-900 bg-slate-100" : "border-slate-300 bg-slate-50"
              }`}
            >
              <p className="font-medium text-slate-700">
                📁 ลากโฟลเดอร์รายการหักทั้งโฟลเดอร์มาวางที่นี่
              </p>
              <p className="text-xs text-slate-500 mt-1">
                วางโฟลเดอร์ใหญ่ที่มีโฟลเดอร์ของทุกหน่วยงานได้เลย — ระบบหยิบเฉพาะไฟล์ในโฟลเดอร์เดือน{" "}
                <strong>{selected.period}</strong> และจับคู่หน่วยงานจากชื่อไฟล์/ชื่อโฟลเดอร์ให้เอง
              </p>
              <div className="flex justify-center gap-2 mt-3">
                <button
                  onClick={openFolderPicker}
                  className="text-sm px-3 py-1.5 bg-slate-900 text-white rounded"
                >
                  เลือกโฟลเดอร์
                </button>
                <button
                  onClick={openBulkPicker}
                  className="text-sm px-3 py-1.5 border border-slate-300 rounded bg-white"
                >
                  เลือกไฟล์
                </button>
              </div>
            </div>
          )}

          {showBulk && (() => {
            const matched = bulkRows.filter((r) => r.unitName).length;
            const unmatched = bulkRows.length - matched;
            const willUpload = bulkRows.filter(
              (r) => r.include && r.unitName && !duplicateUnitNames.has(r.unitName)
            ).length;
            const covered = new Set([
              ...units.filter((u) => u.fileUrl).map((u) => u.unitName),
              ...bulkRows.filter((r) => r.include && r.unitName).map((r) => r.unitName as string),
            ]);
            const stillMissing = units.filter((u) => u.sendStatus !== "skipped" && !covered.has(u.unitName));
            return (
            <div className="mx-4 mt-3 border border-slate-200 rounded-lg p-3 bg-slate-50">
              <div className="flex flex-wrap items-start justify-between gap-3 mb-2">
                <div className="text-sm">
                  <p className="font-medium">
                    พบไฟล์ {bulkRows.length} ไฟล์
                    {bulkFound?.inPeriod && (
                      <span className="text-slate-500 font-normal">
                        {" "}(เฉพาะโฟลเดอร์ {selected?.period} จากทั้งหมด {bulkFound.total} ไฟล์)
                      </span>
                    )}
                  </p>
                  {bulkFound && bulkFound.skipped.length > 0 && (
                    <details className="mt-0.5 text-xs text-slate-600">
                      <summary className="cursor-pointer">
                        ข้าม {bulkFound.skipped.length} ไฟล์ที่ไม่ใช่รายการหักของหน่วยงาน (
                        {[...new Set(bulkFound.skipped.map((x) => x.reason))].join(", ")})
                      </summary>
                      <ul className="mt-1 ml-4 list-disc">
                        {bulkFound.skipped.map((x) => (
                          <li key={x.path} className="break-all">
                            {x.path} <span className="text-slate-400">— {x.reason}</span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                  <p className="mt-0.5">
                    <span className="text-green-700">จับคู่ได้ {matched}</span>
                    {unmatched > 0 && <span className="text-amber-700"> · ยังไม่ได้จับคู่ {unmatched}</span>}
                    {duplicateUnitNames.size > 0 && (
                      <span className="text-red-600"> · ซ้ำ {duplicateUnitNames.size} หน่วยงาน</span>
                    )}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    ไฟล์ที่ยังไม่ได้จับคู่อยู่บนสุด — เลือกหน่วยงานให้ ระบบจะจำไว้ใช้เดือนหน้า ·
                    หน่วยงานที่มีไฟล์อยู่แล้วจะไม่ติ๊กไว้ เพื่อไม่ให้สถานะ &quot;ส่งแล้ว&quot; หาย
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={openFolderPicker}
                    disabled={bulkUploading}
                    className="text-sm px-3 py-1.5 border border-slate-300 rounded whitespace-nowrap bg-white disabled:opacity-50"
                  >
                    เลือกโฟลเดอร์ใหม่
                  </button>
                  <button
                    onClick={openBulkPicker}
                    disabled={bulkUploading}
                    className="text-sm px-3 py-1.5 border border-slate-300 rounded whitespace-nowrap bg-white disabled:opacity-50"
                  >
                    เลือกไฟล์ใหม่
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto max-h-[28rem] overflow-y-auto">
                <table className="w-full text-sm min-w-[760px]">
                  <thead className="text-slate-500 text-left sticky top-0 bg-slate-50">
                    <tr>
                      <th className="px-2 py-1 w-8"></th>
                      <th className="px-2 py-1">ไฟล์</th>
                      <th className="px-2 py-1">หน่วยงาน</th>
                      <th className="px-2 py-1"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {bulkRows.map((row, i) => {
                      const hasFile = units.some((u) => u.unitName === row.unitName && u.fileUrl);
                      return (
                        <tr key={`${row.path}-${i}`} className="border-t border-slate-200 align-top">
                          <td className="px-2 py-1.5">
                            <input
                              type="checkbox"
                              checked={row.include}
                              disabled={!row.unitName || bulkUploading}
                              onChange={() => toggleBulkRow(i)}
                              title={row.unitName ? "อัปโหลดไฟล์นี้" : "เลือกหน่วยงานก่อน"}
                            />
                          </td>
                          <td className="px-2 py-1.5 break-all">
                            {row.file.name}
                            {row.path !== row.file.name && (
                              <span className="block text-xs text-slate-400">{row.path}</span>
                            )}
                          </td>
                          <td className="px-2 py-1.5">
                            <select
                              value={row.unitName ?? ""}
                              onChange={(e) => updateBulkRowUnit(i, e.target.value || null)}
                              disabled={bulkUploading}
                              className={`border rounded px-2 py-1 text-sm w-64 ${
                                !row.unitName
                                  ? "border-amber-300 bg-amber-50"
                                  : row.include && duplicateUnitNames.has(row.unitName)
                                    ? "border-red-300 bg-red-50"
                                    : "border-slate-300 bg-white"
                              }`}
                            >
                              <option value="">— เลือกหน่วยงาน —</option>
                              {units.map((u) => (
                                <option key={u.id} value={u.unitName}>
                                  {u.unitName}
                                </option>
                              ))}
                            </select>
                            <span className="block text-xs mt-0.5">
                              {row.via && <span className="text-slate-400">{VIA_TEXT[row.via]}</span>}
                              {hasFile && (
                                <span className="text-amber-700">
                                  {row.via ? " · " : ""}มีไฟล์อยู่แล้ว — ติ๊กถ้าจะแทนที่
                                </span>
                              )}
                              {row.include && row.unitName && duplicateUnitNames.has(row.unitName) && (
                                <span className="text-red-600"> · มีไฟล์อื่นจับคู่หน่วยงานนี้ซ้ำ — ติ๊กไว้ไฟล์เดียว</span>
                              )}
                            </span>
                            {/* Also for any file put on a unit together with others
                                — by a folder holding several agencies' files, or a
                                name that starts with a unit's ("เทศบาล…"): each is
                                likely a recipient of its own. */}
                            {(!row.unitName || (row.include && duplicateUnitNames.has(row.unitName))) && (
                              <span className="flex flex-wrap items-center gap-1.5 mt-1 text-xs">
                                <span className="text-slate-500">
                                  {row.unitName ? "หรือแยกเป็นหน่วยงานของไฟล์นี้:" : "ไม่มีในรายชื่อ? เพิ่มเป็นหน่วยงานใหม่:"}
                                </span>
                                <input
                                  value={newUnitNames[i] ?? suggestUnitName(row.file.name)}
                                  onChange={(e) => setNewUnitNames((prev) => ({ ...prev, [i]: e.target.value }))}
                                  disabled={bulkUploading || addingUnit !== null}
                                  className="border border-slate-300 rounded px-1.5 py-0.5 w-48 bg-white"
                                />
                                <button
                                  type="button"
                                  onClick={() => addUnitForRow(i, newUnitNames[i] ?? suggestUnitName(row.file.name))}
                                  disabled={
                                    bulkUploading ||
                                    addingUnit !== null ||
                                    !(newUnitNames[i] ?? suggestUnitName(row.file.name)).trim()
                                  }
                                  className="border border-sky-300 text-sky-800 bg-sky-50 rounded px-2 py-0.5 hover:bg-sky-100 disabled:opacity-50"
                                  title="เพิ่มหน่วยงานนี้ในรอบนี้และรอบถัดไป แล้วจับคู่ไฟล์นี้ให้ — ใส่ LINE / อีเมลของหน่วยงานได้ที่ ผู้รับรายการหัก ด้านล่าง"
                                >
                                  {addingUnit === i ? "กำลังเพิ่ม…" : "➕ เพิ่มหน่วยงาน"}
                                </button>
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-1.5 text-right">
                            <button
                              onClick={() => removeBulkRow(i)}
                              disabled={bulkUploading}
                              className="text-slate-400 hover:underline disabled:opacity-40"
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

              {stillMissing.length > 0 && (
                <p className="text-xs text-slate-500 mt-2">
                  หลังอัปโหลดยังไม่มีไฟล์ {stillMissing.length} หน่วยงาน:{" "}
                  {stillMissing.slice(0, 12).map((u) => u.unitName).join(", ")}
                  {stillMissing.length > 12 ? ` และอีก ${stillMissing.length - 12}` : ""}
                </p>
              )}

              <div className="flex items-center gap-3 mt-3">
                <button
                  onClick={runBulkUpload}
                  disabled={bulkUploading || willUpload === 0}
                  className="text-sm px-3 py-1.5 bg-slate-900 text-white rounded disabled:opacity-50"
                >
                  {bulkUploading
                    ? `กำลังอัปโหลด… (${bulkProgress.done}/${bulkProgress.total})`
                    : `อัปโหลด ${willUpload} ไฟล์`}
                </button>
                <button
                  onClick={cancelBulk}
                  disabled={bulkUploading}
                  className="text-sm text-slate-500 hover:underline disabled:opacity-50"
                >
                  ยกเลิก
                </button>
              </div>
            </div>
            );
          })()}

          {selected && !loadingUnits && units.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 border-b border-slate-100 text-sm">
              <button
                type="button"
                onClick={toggleTable}
                aria-expanded={tableOpen}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded border border-slate-300 text-xs text-slate-700 hover:bg-slate-50"
              >
                <span aria-hidden className={`inline-block transition-transform ${tableOpen ? "rotate-90" : ""}`}>
                  ▶
                </span>
                {tableOpen ? "ย่อตารางหน่วยงาน" : `ขยายตารางหน่วยงาน (${units.length})`}
              </button>
              {tableOpen && (
              <>
              <input
                type="search"
                value={unitSearch}
                onChange={(e) => setUnitSearch(e.target.value)}
                placeholder="ค้นหาหน่วยงาน ชื่อไฟล์ อีเมล…"
                className="border border-slate-300 rounded px-3 py-1.5 text-sm w-full sm:w-72"
              />
              <div className="flex flex-wrap gap-1">
                {UNIT_FILTERS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    onClick={() => setUnitFilter(option)}
                    className={`px-2.5 py-1 rounded border text-xs ${
                      unitFilter === option
                        ? "bg-slate-900 text-white border-slate-900"
                        : "bg-white text-slate-600 border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    {UNIT_FILTER_LABELS[option]}
                  </button>
                ))}
              </div>
              {unitsNarrowed && (
                <span className="text-xs text-slate-500">
                  แสดง <strong className="num text-slate-900">{shownUnits.length}</strong> จาก{" "}
                  {units.length} หน่วยงาน
                  <button
                    type="button"
                    onClick={() => {
                      setUnitSearch("");
                      setUnitFilter("all");
                    }}
                    className="ml-2 text-slate-500 hover:underline"
                  >
                    ล้างตัวกรอง
                  </button>
                </span>
              )}
              </>
              )}
            </div>
          )}

          {!tableOpen && !loadingUnits && units.length > 0 ? null : loadingUnits ? (
            <p className="text-slate-500 text-sm py-8 text-center">กำลังโหลด…</p>
          ) : unitsNarrowed && shownUnits.length === 0 ? (
            <p className="text-slate-500 text-sm py-8 text-center">
              ไม่มีหน่วยงานที่ตรงกับที่ค้นหา
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[900px]">
                <thead className="bg-slate-100 text-slate-600 text-left">
                  <tr>
                    <th className="px-4 py-2">หน่วยงาน</th>
                    <th className="px-4 py-2">ไฟล์</th>
                    <th className="px-4 py-2">ยอดรวม</th>
                    <th className="px-4 py-2">สถานะ</th>
                    <th className="px-4 py-2">ส่งเมื่อ</th>
                    <th className="px-4 py-2"></th>
                  </tr>
                </thead>
                <tbody>
                  {shownUnits.map((u) => (
                    <tr key={u.id} className="border-t border-slate-100">
                      <td className="px-4 py-2">
                        {renaming?.fileId === u.id ? (
                          <span className="flex flex-wrap items-center gap-1.5">
                            <label htmlFor={`rename-${u.id}`} className="sr-only">
                              ชื่อหน่วยงานใหม่
                            </label>
                            <input
                              id={`rename-${u.id}`}
                              value={renaming.name}
                              onChange={(e) => setRenaming({ ...renaming, name: e.target.value })}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") saveRename();
                                if (e.key === "Escape") setRenaming(null);
                              }}
                              autoFocus
                              className="border border-slate-300 rounded px-2 py-1 text-sm w-56"
                            />
                            <button type="button" onClick={saveRename} className="px-2 py-1 rounded bg-slate-900 text-white text-xs">
                              บันทึก
                            </button>
                            <button type="button" onClick={() => setRenaming(null)} className="text-xs text-slate-500 hover:underline">
                              ยกเลิก
                            </button>
                          </span>
                        ) : (
                          <>
                            {u.unitName}
                            {u.unitId && (
                              <button
                                type="button"
                                onClick={() => setRenaming({ fileId: u.id, unitId: u.unitId!, name: u.unitName })}
                                className="ml-1.5 text-xs text-slate-500 hover:text-slate-900 hover:underline"
                                aria-label={`แก้ชื่อหน่วยงาน ${u.unitName}`}
                              >
                                แก้ชื่อ
                              </button>
                            )}
                          </>
                        )}
                        {u.groupName && (
                          <span className="text-xs text-slate-400"> · {u.groupName}</span>
                        )}
                        <div className="text-xs text-slate-400">
                          {u.hasLineId ? "มี LINE" : "ไม่มี LINE"}
                          {u.email ? ` · ${u.email}` : ""}
                        </div>
                        {removing?.unitName === u.unitName && (
                          <div className="mt-2 rounded border border-red-200 bg-red-50 p-2 text-xs text-red-800 space-y-1.5 max-w-md">
                            <p>ลบ &quot;{u.unitName}&quot; ออกจากรอบนี้และรายชื่อหน่วยงาน (รอบถัดไปจะไม่ขึ้นอีก)</p>
                            {removing.hasFile && (
                              <label className="flex flex-wrap items-center gap-1.5">
                                ย้ายไฟล์ไปที่
                                <select
                                  value={removing.moveTo}
                                  onChange={(e) => setRemoving({ ...removing, moveTo: e.target.value })}
                                  className="border border-slate-300 rounded px-1.5 py-0.5 text-xs text-slate-900 bg-white max-w-[16rem]"
                                >
                                  <option value="">ไม่ย้าย — ทิ้งไฟล์นี้</option>
                                  {units
                                    .filter((o) => o.unitName !== u.unitName && !o.fileUrl && o.sendStatus !== "sent")
                                    .map((o) => (
                                      <option key={o.id} value={o.unitName}>
                                        {o.unitName}
                                      </option>
                                    ))}
                                </select>
                              </label>
                            )}
                            <div className="flex gap-2">
                              <button
                                type="button"
                                onClick={confirmRemove}
                                disabled={busyUnit === u.unitName}
                                className="px-2 py-1 rounded bg-red-600 text-white disabled:opacity-40"
                              >
                                ยืนยันลบ
                              </button>
                              <button type="button" onClick={() => setRemoving(null)} className="text-slate-600 hover:underline">
                                ยกเลิก
                              </button>
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2">
                        {u.fileUrl ? (
                          <a
                            href={u.fileUrl}
                            className="text-slate-900 hover:underline break-all"
                          >
                            {u.fileName}
                          </a>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-2 whitespace-nowrap">
                        {u.amount != null ? formatAmount(u.amount) : "—"}
                        {u.memberCount != null && (
                          <span className="block text-xs text-slate-400">{u.memberCount} ราย</span>
                        )}
                      </td>
                      <td className="px-4 py-2">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-xs border ${
                            STATUS_CLASS[u.sendStatus] ?? STATUS_CLASS.pending
                          }`}
                          title={u.sendError ?? undefined}
                        >
                          {STATUS_LABEL[u.sendStatus] ?? u.sendStatus}
                        </span>
                      </td>
                      <td className="px-4 py-2 whitespace-nowrap text-slate-500">
                        {u.sentAt ? (
                          <>
                            {formatDateTime(u.sentAt)}
                            {u.sentVia && (
                              <span className="text-xs text-slate-400">
                                {" "}
                                · {VIA_LABEL[u.sentVia] ?? u.sentVia}
                              </span>
                            )}
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-4 py-2 whitespace-nowrap text-right space-x-2">
                        <button
                          onClick={() => openFilePicker(u.unitName)}
                          disabled={busyUnit === u.unitName}
                          className="text-slate-600 hover:underline disabled:opacity-40"
                        >
                          {u.fileUrl ? "เปลี่ยนไฟล์" : "อัปโหลด"}
                        </button>
                        {u.fileUrl && u.hasLineId && (
                          <button
                            onClick={() => send(u.unitName, "line")}
                            disabled={busyUnit === u.unitName}
                            className="text-slate-900 hover:underline disabled:opacity-40"
                          >
                            ส่ง LINE
                          </button>
                        )}
                        {u.fileUrl && u.sendStatus !== "sent" && (
                          <button
                            onClick={() => send(u.unitName, "manual")}
                            disabled={busyUnit === u.unitName}
                            className="text-slate-600 hover:underline disabled:opacity-40"
                          >
                            บันทึกว่าส่งแล้ว
                          </button>
                        )}
                        {u.sendStatus === "pending" ? (
                          <button
                            onClick={() => setStatus(u.unitName, "skipped")}
                            disabled={busyUnit === u.unitName}
                            className="text-slate-400 hover:underline disabled:opacity-40"
                          >
                            ข้าม
                          </button>
                        ) : (
                          <button
                            onClick={() => setStatus(u.unitName, "pending")}
                            disabled={busyUnit === u.unitName}
                            className="text-slate-400 hover:underline disabled:opacity-40"
                          >
                            รีเซ็ต
                          </button>
                        )}
                        {u.sendStatus !== "sent" && (
                          <button
                            type="button"
                            onClick={() => startRemove(u)}
                            disabled={busyUnit === u.unitName}
                            aria-label={`ลบหน่วยงาน ${u.unitName}`}
                            className="text-red-500 hover:underline disabled:opacity-40"
                          >
                            ลบ
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx,.xls"
        onChange={handleFileChosen}
        className="hidden"
      />

      <input
        ref={folderInputRef}
        type="file"
        multiple
        onChange={handleBulkFilesChosen}
        className="hidden"
        // Not in React's typings, but every current browser takes it: the
        // picker chooses a folder and hands back everything inside it.
        {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
      />

      <input
        ref={bulkFileInputRef}
        type="file"
        accept=".xlsx,.xls"
        multiple
        onChange={handleBulkFilesChosen}
        className="hidden"
      />

      <ConfirmDialog
        open={confirmSendAll}
        title={`ส่ง LINE ให้ ${readyForLine.length} หน่วยงาน?`}
        description="ส่งข้อความพร้อมลิงก์ไฟล์รายการหักถึงทุกหน่วยงานในรายการนี้ ทีละหน่วย — ส่งแล้วเรียกคืนไม่ได้"
        confirmLabel="ส่งทั้งหมด"
        tone="neutral"
        onConfirm={sendAllLine}
        onCancel={() => setConfirmSendAll(false)}
      >
        <ul className="text-sm max-h-60 overflow-y-auto list-disc pl-5">
          {readyForLine.map((u) => (
            <li key={u.id}>
              {u.unitName}
              {u.amount != null && <span className="text-slate-500"> · {formatAmount(u.amount)}</span>}
            </li>
          ))}
        </ul>
      </ConfirmDialog>

      <ConfirmDialog
        open={pendingDelete !== null}
        title="ลบรอบการหักนี้?"
        description={
          pendingDelete
            ? `${pendingDelete.label} — จะลบสถานะการส่งของทุกหน่วยงานในรอบนี้ทิ้งทั้งหมด ` +
              `(ไฟล์ที่อัปโหลดไว้ยังอยู่ แต่จะไม่มีลิงก์ในระบบอีก) ถ้าแค่ทำรอบนี้เสร็จแล้ว ไม่ต้องลบ`
            : undefined
        }
        confirmLabel="ลบรอบ"
        onConfirm={confirmDeleteRound}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
