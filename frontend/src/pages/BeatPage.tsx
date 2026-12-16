import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useNavLabel } from "../lib/nav-labels";

type Person = { userId: number; name: string; stopCount?: number };
type Member = {
  id: number;
  sequence: number;
  leadId: number | null;
  customerId: number | null;
  name: string;
  phone: string | null;
  city: string | null;
  address: string | null;
};
type Beat = {
  id: number;
  name: string;
  territory?: string | null;
  hqId?: number | null;
  repeatDays?: number[] | null;
  repeatEvery?: number | null;
  planDates?: string[];
  assigneeId: number | null;
  assigneeName: string | null;
  notes: string | null;
  size: number;
  members: Member[];
};
type Hq = { id: number; name: string; beatCount: number };
type Place = {
  id: number;
  kind: "lead" | "customer";
  name: string;
  phone: string;
  city: string | null;
  status?: string;
  approvalStatus?: string;
  assigneeId?: number | null;
};

const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
const DAY_LABEL = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function formatPlanDate(iso: string, withYear = false) {
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return iso;
  return new Date(year, month - 1, day).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" as const } : {}),
  });
}

function isoToday() {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
}

function AssignmentCalendar({
  month,
  dates,
  onMonth,
  onToggle,
}: {
  month: Date;
  dates: string[];
  onMonth: (next: Date) => void;
  onToggle: (iso: string) => void;
}) {
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const first = new Date(year, monthIndex, 1);
  const pad = (first.getDay() + 6) % 7;
  const count = new Date(year, monthIndex + 1, 0).getDate();
  const today = isoToday();
  const cells: Array<{ iso: string; day: number } | null> = [];
  for (let i = 0; i < pad; i++) cells.push(null);
  for (let day = 1; day <= count; day++) {
    cells.push({
      iso: `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
      day,
    });
  }
  return (
    <div className="cal">
      <div className="cal-head">
        <button className="btn" type="button" onClick={() => onMonth(new Date(year, monthIndex - 1, 1))}>
          Prev
        </button>
        <strong>{month.toLocaleDateString("en-IN", { month: "long", year: "numeric" })}</strong>
        <button className="btn" type="button" onClick={() => onMonth(new Date(year, monthIndex + 1, 1))}>
          Next
        </button>
      </div>
      <div className="cal-grid cal-names">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((name) => (
          <span key={name}>{name}</span>
        ))}
      </div>
      <div className="cal-grid">
        {cells.map((cell, index) =>
          cell ? (
            <button
              key={cell.iso}
              type="button"
              className={`cal-day${dates.includes(cell.iso) ? " on" : ""}${cell.iso === today ? " today" : ""}`}
              onClick={() => onToggle(cell.iso)}
            >
              {cell.day}
            </button>
          ) : (
            <span key={`pad-${index}`} />
          ),
        )}
      </div>
    </div>
  );
}

function HqPicker({
  hqs,
  value,
  onChange,
  disabled,
}: {
  hqs: Hq[];
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const chosen = value === "new" ? null : hqs.find((hq) => String(hq.id) === value);

  useEffect(() => {
    if (!open) return;
    function onPointer(event: MouseEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className={`hq-picker${open ? " open" : ""}`} ref={root}>
      <button
        type="button"
        className="hq-picker-btn"
        disabled={disabled}
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => setOpen((next) => !next)}
      >
        <span className={chosen || value === "new" ? "" : "muted"}>{value === "new" ? "New headquarters" : chosen?.name ?? "Select HQ"}</span>
        <span className="hq-picker-caret" aria-hidden="true" />
      </button>
      {open ? (
        <div className="hq-picker-menu" role="listbox">
          <button type="button" role="option" aria-selected={value === ""} className={value === "" ? "on" : ""} onClick={() => { onChange(""); setOpen(false); }}>
            Select HQ
          </button>
          <div className="hq-picker-list">
            {hqs.map((hq) => (
              <button
                key={hq.id}
                type="button"
                role="option"
                aria-selected={value === String(hq.id)}
                className={value === String(hq.id) ? "on" : ""}
                onClick={() => {
                  onChange(String(hq.id));
                  setOpen(false);
                }}
              >
                {hq.name}
              </button>
            ))}
            {!hqs.length ? <p className="muted">No headquarters yet.</p> : null}
          </div>
          <button
            type="button"
            role="option"
            aria-selected={value === "new"}
            className={`hq-picker-add${value === "new" ? " on" : ""}`}
            onClick={() => {
              onChange("new");
              setOpen(false);
            }}
          >
            + Add new HQ
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function BeatPage() {
  const { accessToken } = useAuth();
  const title = useNavLabel("beat");
  const planName = useNavLabel("visitPlan");
  const [people, setPeople] = useState<Person[]>([]);
  const [beats, setBeats] = useState<Beat[]>([]);
  const [selectedBeatId, setSelectedBeatId] = useState<number | null>(null);
  const [places, setPlaces] = useState<Place[]>([]);
  const [q, setQ] = useState("");
  const [newName, setNewName] = useState("");
  const [hqs, setHqs] = useState<Hq[]>([]);
  const [hqDraft, setHqDraft] = useState("");
  const [hqChoice, setHqChoice] = useState<string>("");
  const [newHqName, setNewHqName] = useState("");
  const [planDays, setPlanDays] = useState<number[]>([1, 2, 3, 4, 5, 6, 0]);
  const [repeatEvery, setRepeatEvery] = useState(7);
  const [planDates, setPlanDates] = useState<string[]>([]);
  const [calMonth, setCalMonth] = useState(() => new Date());
  const [hqFilter, setHqFilter] = useState<"all" | "none" | string>("all");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [hqFormOpen, setHqFormOpen] = useState(false);
  const [beatFormOpen, setBeatFormOpen] = useState(false);
  const [manageHqs, setManageHqs] = useState(false);
  const [detailTab, setDetailTab] = useState<"shops" | "plan">("shops");
  const [planMode, setPlanMode] = useState<"dates" | "repeat">("dates");
  const [editOpen, setEditOpen] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [hqEdit, setHqEdit] = useState<number | "">("");
  /** Draft salesperson before OK — selecting a name alone does not save. */
  const [assigneeDraft, setAssigneeDraft] = useState<number | "">("");

  const selected = beats.find((b) => b.id === selectedBeatId) ?? null;

  const matchesHq = (beat: Beat) => {
    if (hqFilter === "all") return true;
    if (hqFilter === "none") return !beat.hqId;
    return beat.hqId === Number(hqFilter);
  };

  const listedBeats = useMemo(
    () => beats.filter((b) => matchesHq(b)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [beats, hqFilter],
  );

  const dateRows = useMemo(() => {
    const rows: { iso: string; beatId: number; beatName: string; person: string; hq: string }[] = [];
    for (const beat of listedBeats) {
      for (const iso of beat.planDates ?? []) {
        rows.push({
          iso,
          beatId: beat.id,
          beatName: beat.name,
          person: beat.assigneeName ?? "No salesperson",
          hq: beat.territory || "No HQ",
        });
      }
    }
    rows.sort((a, b) => a.iso.localeCompare(b.iso) || a.beatName.localeCompare(b.beatName));
    return rows;
  }, [listedBeats]);

  useEffect(() => {
    if (selectedBeatId && !listedBeats.some((b) => b.id === selectedBeatId)) {
      setSelectedBeatId(listedBeats[0]?.id ?? null);
    }
  }, [listedBeats, selectedBeatId]);

  const taken = useMemo(() => {
    const keys = new Set<string>();
    for (const stop of selected?.members ?? []) {
      if (stop.leadId) keys.add(`lead:${stop.leadId}`);
      if (stop.customerId) keys.add(`customer:${stop.customerId}`);
    }
    return keys;
  }, [selected]);

  const available = places.filter((place) => {
    if (place.status === "LOST") return false;
    if (place.kind === "lead" && place.approvalStatus && place.approvalStatus !== "APPROVED") return false;
    if (taken.has(`${place.kind}:${place.id}`)) return false;
    if (!q.trim()) return true;
    const hay = `${place.name} ${place.phone} ${place.city ?? ""}`.toLowerCase();
    return hay.includes(q.trim().toLowerCase());
  });

  async function loadPeople() {
    if (!accessToken) return;
    const data = await api<{ date: string; people: Person[] }>("/beat", { token: accessToken });
    setPeople(data.people ?? []);
  }

  async function loadHqs() {
    if (!accessToken) return;
    const data = await api<Hq[]>("/hqs", { token: accessToken });
    setHqs(data);
  }

  async function loadBeats() {
    if (!accessToken) return;
    const data = await api<Beat[]>("/beats", { token: accessToken });
    setBeats(data);
    if (selectedBeatId && !data.some((b) => b.id === selectedBeatId)) setSelectedBeatId(null);
    if (!selectedBeatId && data[0]) setSelectedBeatId(data[0].id);
  }

  async function loadPlaces() {
    if (!accessToken) return;
    const data = await api<{ leads: Place[]; customers: Place[] }>("/leads", { token: accessToken });
    setPlaces([
      ...(data.leads ?? []).map((lead) => ({ ...lead, kind: "lead" as const })),
      ...(data.customers ?? []).map((customer) => ({ ...customer, kind: "customer" as const })),
    ]);
  }

  useEffect(() => {
    if (!accessToken) return;
    Promise.all([loadPeople(), loadBeats(), loadPlaces(), loadHqs()]).catch((err) =>
      setError(err instanceof Error ? err.message : "Could not load."),
    );
  }, [accessToken]);

  // Only reset the Days tab when switching beats. Refreshing after assign/OK used to wipe
  // unsaved calendar clicks, so Visit plan never got today’s date.
  useEffect(() => {
    if (!selected) {
      setRepeatEvery(7);
      setPlanDays([1, 2, 3, 4, 5, 6, 0]);
      setPlanDates([]);
      return;
    }
    const every = selected.repeatEvery && selected.repeatEvery >= 2 ? selected.repeatEvery : 7;
    setRepeatEvery(every);
    setPlanDays(selected.repeatDays?.length ? selected.repeatDays : every === 7 ? [1, 2, 3, 4, 5, 6, 0] : [0]);
    setPlanDates(selected.planDates ?? []);
  }, [selected?.id]);

  useEffect(() => {
    setAssigneeDraft(selected?.assigneeId ?? "");
  }, [selected?.id, selected?.assigneeId]);

  useEffect(() => {
    setEditOpen(false);
  }, [selectedBeatId]);

  useEffect(() => {
    if (!editOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setEditOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editOpen]);

  async function addHq() {
    if (!accessToken || !hqDraft.trim()) return;
    setBusy(true);
    setError("");
    try {
      const data = await api<Hq>("/hqs", {
        method: "POST",
        token: accessToken,
        body: JSON.stringify({ name: hqDraft.trim() }),
      });
      setHqDraft("");
      setHqChoice(String(data.id));
      setHqFilter(String(data.id));
      setHqFormOpen(false);
      setNotice(`HQ “${data.name}” is ready. Create a beat under it.`);
      await loadHqs();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add HQ.");
    } finally {
      setBusy(false);
    }
  }

  async function createBeat() {
    if (!accessToken || !newName.trim()) return;
    if (!hqChoice) {
      setError("Select an HQ, or add a new one.");
      return;
    }
    if (hqChoice === "new" && !newHqName.trim()) {
      setError("Enter the new HQ name.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const data = await api<Beat>("/beats", {
        method: "POST",
        token: accessToken,
        body: JSON.stringify({
          name: newName.trim(),
          ...(hqChoice === "new" ? { hqName: newHqName.trim() } : { hqId: Number(hqChoice) }),
        }),
      });
      setNewName("");
      setHqChoice("");
      setNewHqName("");
      setBeatFormOpen(false);
      setDetailTab("shops");
      setNotice(`Created “${data.name}”. Add the shops, then assign a salesperson.`);
      await Promise.all([loadBeats(), loadHqs()]);
      setSelectedBeatId(data.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create beat.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteHq(hq: Hq) {
    if (!accessToken) return;
    if (hq.beatCount > 0) {
      setError(`“${hq.name}” still has ${hq.beatCount} beat${hq.beatCount === 1 ? "" : "s"}. Remove those beats first.`);
      return;
    }
    const ok = window.confirm(`Remove “${hq.name}”? It has no beats.`);
    if (!ok) return;
    setBusy(true);
    setError("");
    try {
      await api("/hqs/delete", {
        method: "POST",
        token: accessToken,
        body: JSON.stringify({ ids: [hq.id] }),
      });
      if (hqFilter === String(hq.id)) setHqFilter("all");
      if (hqChoice === String(hq.id)) setHqChoice("");
      setNotice(`Removed “${hq.name}”.`);
      await loadHqs();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove that headquarters.");
    } finally {
      setBusy(false);
    }
  }

  async function removeBeat() {
    if (!accessToken || !selected) return;
    if (selected.size > 0) {
      setError(`“${selected.name}” still has ${selected.size} shop${selected.size === 1 ? "" : "s"}. Remove those first.`);
      return;
    }
    const ok = window.confirm(`Delete the beat “${selected.name}”? It has no shops.`);
    if (!ok) return;
    setBusy(true);
    setError("");
    try {
      await api(`/beats/${selected.id}`, { method: "DELETE", token: accessToken });
      setNotice(`Deleted “${selected.name}”.`);
      setSelectedBeatId(null);
      await Promise.all([loadBeats(), loadHqs()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete that beat.");
    } finally {
      setBusy(false);
    }
  }

  function datesDirty(against: string[] | undefined) {
    const saved = [...(against ?? [])].sort().join(",");
    const draft = [...planDates].sort().join(",");
    return saved !== draft;
  }

  function openEdit() {
    if (!selected) return;
    setNameDraft(selected.name);
    setHqEdit(selected.hqId ?? "");
    setAssigneeDraft(selected.assigneeId ?? "");
    setDetailTab("shops");
    setEditOpen(true);
  }

  async function saveIdentity() {
    if (!accessToken || !selected) return;
    const name = nameDraft.trim();
    if (name.length < 2) {
      setError("Give the beat a name.");
      return;
    }
    const hqId = hqEdit === "" ? null : hqEdit;
    if (name === selected.name && (selected.hqId ?? null) === hqId) {
      setNotice("Name and headquarters are already saved.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api(`/beats/${selected.id}`, {
        method: "PATCH",
        token: accessToken,
        body: JSON.stringify({ name, hqId }),
      });
      setNotice(`Saved “${name}”.`);
      await Promise.all([loadBeats(), loadHqs()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the beat.");
    } finally {
      setBusy(false);
    }
  }

  async function assignBeat(assigneeId: number | null) {
    if (!accessToken || !selected) return;
    const current = selected.assigneeId ?? null;
    const assigneeChanged = assigneeId !== current;
    const datesChanged = datesDirty(selected.planDates);
    if (!assigneeChanged && !datesChanged) {
      setNotice("Nothing to save. Pick a salesperson or click dates on the calendar, then OK.");
      return;
    }
    if (datesChanged && !assigneeId && !current) {
      setError("Pick a salesperson, then press OK. Dates save with that OK.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (assigneeChanged) {
        await api(`/beats/${selected.id}`, {
          method: "PATCH",
          token: accessToken,
          body: JSON.stringify({ assigneeId }),
        });
      }
      const ownerId = assigneeId ?? current;
      let savedDates = selected.planDates ?? [];
      if (datesChanged && ownerId) {
        const data = await api<Beat>(`/beats/${selected.id}/dates`, {
          method: "PUT",
          token: accessToken,
          body: JSON.stringify({ dates: planDates }),
        });
        savedDates = data.planDates ?? [];
        setPlanDates(savedDates);
      }
      const who =
        (assigneeId ? people.find((person) => person.userId === assigneeId)?.name : null) ??
        selected.assigneeName ??
        "The salesperson";
      const today = isoToday();
      if (!ownerId) {
        setNotice("Beat is unassigned.");
      } else if (datesChanged && savedDates.length) {
        const hasToday = savedDates.includes(today);
        setNotice(
          `${who} gets “${selected.name}” on ${savedDates.length} date${savedDates.length === 1 ? "" : "s"}.${
            hasToday ? ` Today shows on ${planName}.` : " Future days are upcoming."
          }`,
        );
      } else if (datesChanged && !savedDates.length) {
        setNotice(`${who} is on “${selected.name}”. Date plan cleared.`);
      } else {
        setNotice(`${who} assigned to “${selected.name}”. Click dates on Days, then OK again to lock them.`);
      }
      await loadBeats();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save salesperson or dates.");
      setAssigneeDraft(selected.assigneeId ?? "");
    } finally {
      setBusy(false);
    }
  }

  async function saveRepeat() {
    if (!accessToken || !selected) return;
    setBusy(true);
    setError("");
    try {
      const data = await api<Beat>(`/beats/${selected.id}/repeat`, {
        method: "PUT",
        token: accessToken,
        body: JSON.stringify({ weekdays: planDays.filter((day) => day < repeatEvery), every: repeatEvery }),
      });
      const who = data.assigneeName ?? "The salesperson";
      const cycle = data.repeatEvery && data.repeatEvery >= 2 ? data.repeatEvery : 7;
      setNotice(
        !data.repeatDays?.length
          ? "Daily plan cleared."
          : cycle === 7
            ? `${who} gets “${data.name}” on the selected days every week. It shows up as today’s beat on its own.`
            : data.repeatDays.length === 1 && data.repeatDays[0] === 0
              ? `${who} gets “${data.name}” every ${cycle} days. It shows up as today’s beat on its own.`
              : `${who} gets “${data.name}” on the selected days of every ${cycle} days.`,
      );
      await loadBeats();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the daily plan.");
    } finally {
      setBusy(false);
    }
  }

  async function addPlace(place: Place) {
    if (!accessToken || !selected) return;
    setBusy(true);
    setError("");
    try {
      await api(`/beats/${selected.id}/members`, {
        method: "POST",
        token: accessToken,
        body: JSON.stringify(place.kind === "lead" ? { leadId: place.id } : { customerId: place.id }),
      });
      await loadBeats();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add stop.");
    } finally {
      setBusy(false);
    }
  }

  async function removeMember(memberId: number) {
    if (!accessToken || !selected) return;
    const shop = selected.members.find((item) => item.id === memberId);
    const name = shop?.name ?? "this shop";
    const ok = window.confirm(
      `Remove “${name}” from this beat? The shop stays in Leads. It is only taken off this beat.`,
    );
    if (!ok) return;
    setBusy(true);
    try {
      await api(`/beats/members/${memberId}`, { method: "DELETE", token: accessToken });
      await loadBeats();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove.");
    } finally {
      setBusy(false);
    }
  }

  async function moveMember(index: number, dir: -1 | 1) {
    if (!accessToken || !selected) return;
    const next = [...selected.members];
    const swap = index + dir;
    if (swap < 0 || swap >= next.length) return;
    [next[index], next[swap]] = [next[swap], next[index]];
    setBusy(true);
    try {
      await api(`/beats/${selected.id}/reorder`, {
        method: "POST",
        token: accessToken,
        body: JSON.stringify({ memberIds: next.map((m) => m.id) }),
      });
      await loadBeats();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reorder.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page wide beat-desk">
      {notice ? <p className="on">{notice}</p> : null}
      {error ? <p className="error">{error}</p> : null}

      <section>
            <div className="hq-bar">
              <h1>{title}</h1>
              <label className="hq-filter">
                <span>Headquarters</span>
                <select value={hqFilter} onChange={(event) => setHqFilter(event.target.value)}>
                  <option value="all">All · {beats.length}</option>
                  {hqs.map((hq) => (
                    <option key={hq.id} value={String(hq.id)}>
                      {hq.name} · {hq.beatCount}
                    </option>
                  ))}
                </select>
              </label>
              <div className="toolbar" style={{ margin: 0 }}>
                <button className="btn" type="button" onClick={() => setHqFormOpen((open) => !open)}>
                  {hqFormOpen ? "Close" : "Add HQ"}
                </button>
                <button
                  className="btn green"
                  type="button"
                  onClick={() => {
                    setNewName("");
                    setHqChoice("");
                    setNewHqName("");
                    setBeatFormOpen((open) => !open);
                  }}
                >
                  {beatFormOpen ? "Close" : "Create beat"}
                </button>
                <button className="btn" type="button" onClick={() => setManageHqs((open) => !open)}>
                  {manageHqs ? "Done" : "Remove HQ"}
                </button>
              </div>
            </div>

            {hqFormOpen ? (
              <div className="toolbar">
                <input
                  value={hqDraft}
                  onChange={(e) => setHqDraft(e.target.value)}
                  placeholder="New HQ e.g. New Delhi"
                  style={{ flex: 1, minWidth: 180 }}
                />
                <button className="btn green" type="button" disabled={busy || !hqDraft.trim()} onClick={addHq}>
                  Save HQ
                </button>
              </div>
            ) : null}

            {beatFormOpen ? (
              <div className="toolbar">
                <input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Beat name e.g. Beat 1"
                  style={{ flex: 1, minWidth: 140 }}
                />
                <HqPicker hqs={hqs} value={hqChoice} onChange={setHqChoice} disabled={busy} />
                {hqChoice === "new" ? (
                  <input
                    value={newHqName}
                    onChange={(e) => setNewHqName(e.target.value)}
                    placeholder="New HQ name"
                    style={{ flex: 1, minWidth: 140 }}
                  />
                ) : null}
                <button className="btn green" type="button" disabled={busy || !newName.trim()} onClick={createBeat}>
                  Create
                </button>
              </div>
            ) : null}

            {manageHqs ? (
              <div className="hq-manage">
                <p className="muted">An HQ can be removed only when it has no beats.</p>
                {!hqs.length ? (
                  <p className="muted">No headquarters yet. Add one, then create beats under it.</p>
                ) : (
                  <div className="hq-manage-list">
                    {hqs.map((hq) => (
                      <div key={hq.id} className="hq-manage-row">
                        <div>
                          <strong>{hq.name}</strong>
                          <div className="muted">
                            {hq.beatCount} beat{hq.beatCount === 1 ? "" : "s"}
                          </div>
                        </div>
                        {hq.beatCount === 0 ? (
                          <button className="btn red" type="button" disabled={busy} onClick={() => deleteHq(hq)}>
                            Remove
                          </button>
                        ) : (
                          <span className="muted small">Remove its beats first</span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : null}

            <div className="beat-layout">
              <div className="beat-side">
                <div className="beat-side-head">
                  <strong>Beats</strong>
                  <span>{listedBeats.length}</span>
                </div>
                <div className="beat-rail">
                  {listedBeats.map((b) => (
                    <div
                      key={b.id}
                      className={`beat-row pick ${selectedBeatId === b.id ? "picked" : ""}`}
                      role="button"
                      tabIndex={0}
                      aria-pressed={selectedBeatId === b.id}
                      onClick={() => setSelectedBeatId(b.id)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          setSelectedBeatId(b.id);
                        }
                      }}
                    >
                      <span>
                        <strong>{b.name}</strong>
                        <div className="muted">{b.assigneeName ?? "No salesperson"}</div>
                      </span>
                      <em>{b.size}</em>
                    </div>
                  ))}
                  {!listedBeats.length ? (
                    <p className="muted">
                      {hqFilter === "all"
                        ? "No beats yet. Create one above."
                        : `No beats for ${hqFilter === "none" ? "No HQ" : hqs.find((hq) => String(hq.id) === hqFilter)?.name ?? "this HQ"}.`}
                    </p>
                  ) : null}
                </div>
              </div>

              {selected ? (
                <section className="card beat-panel">
                  <div className="beat-panel-head">
                    <div>
                      <h2 style={{ margin: 0 }}>{selected.name}</h2>
                      <p className="muted">{selected.members.length} shop{selected.members.length === 1 ? "" : "s"}</p>
                    </div>
                    <button className="btn green" type="button" onClick={openEdit}>
                      Edit
                    </button>
                  </div>
                  <div className="beat-facts">
                    <div>
                      <span>Salesperson</span>
                      <strong>{selected.assigneeName ?? "Not assigned"}</strong>
                    </div>
                    <div>
                      <span>Headquarters</span>
                      <strong>{selected.territory || "None"}</strong>
                    </div>
                    <div>
                      <span>Days</span>
                      <strong>
                        {(selected.planDates ?? []).length
                          ? (selected.planDates ?? [])
                              .slice(0, 4)
                              .map((iso) => formatPlanDate(iso))
                              .join(", ") +
                            ((selected.planDates ?? []).length > 4 ? ` +${(selected.planDates ?? []).length - 4}` : "")
                          : selected.repeatDays?.length
                            ? (selected.repeatEvery && selected.repeatEvery !== 7
                                ? `Every ${selected.repeatEvery} days`
                                : `Weekly · ${selected.repeatDays.map((day) => DAY_LABEL[day] ?? day).join(", ")}`)
                            : "Not set"}
                      </strong>
                    </div>
                  </div>
                  <div className="list beat-shops">
                    {selected.members.map((stop) => (
                      <article key={stop.id} className="beat-shop">
                        <span>{stop.sequence}</span>
                        <div>
                          <strong>{stop.name}</strong>
                          <div className="muted">
                            {[stop.phone, stop.city, stop.address].filter(Boolean).join(" · ") || "No phone or address"}
                          </div>
                        </div>
                      </article>
                    ))}
                    {!selected.members.length ? <p className="muted">No shops on this beat yet. Use Edit to add them.</p> : null}
                  </div>
                </section>
              ) : (
                <section className="card beat-panel">
                  <h2>Open a beat</h2>
                  <p className="muted">Pick a beat on the left to see its shops.</p>
                </section>
              )}
            </div>
          </section>
          {editOpen && selected ? (
            <div className="plan-unassign-mask" role="dialog" aria-modal="true" aria-labelledby="beat-edit-title" onClick={() => setEditOpen(false)}>
              <section className="card beat-editor" onClick={(event) => event.stopPropagation()}>
                <div className="beat-panel-head">
                  <h2 id="beat-edit-title" style={{ margin: 0 }}>
                    Edit {selected.name}
                  </h2>
                  <button className="btn" type="button" onClick={() => setEditOpen(false)}>
                    Close
                  </button>
                </div>
                <div className="beat-editor-body">
                  <div className="beat-edit-form">
                    <label className="muted beat-assign-label">
                      Beat name
                      <input value={nameDraft} onChange={(event) => setNameDraft(event.target.value)} disabled={busy} />
                    </label>
                    <label className="muted beat-assign-label">
                      Headquarters
                      <select
                        value={hqEdit}
                        onChange={(event) => setHqEdit(event.target.value ? Number(event.target.value) : "")}
                        disabled={busy}
                      >
                        <option value="">No HQ</option>
                        {hqs.map((hq) => (
                          <option key={hq.id} value={hq.id}>
                            {hq.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="muted beat-assign-label">
                      Salesperson
                      <select
                        value={assigneeDraft}
                        onChange={(e) => setAssigneeDraft(e.target.value ? Number(e.target.value) : "")}
                        disabled={busy}
                      >
                        <option value="">Not assigned</option>
                        {people.map((person) => (
                          <option key={person.userId} value={person.userId}>
                            {person.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="beat-edit-actions">
                      <button className="btn green" type="button" disabled={busy} onClick={saveIdentity}>
                        Save
                      </button>
                      <button
                        className="btn"
                        type="button"
                        disabled={
                          busy ||
                          ((selected.assigneeId ?? "") === assigneeDraft && !datesDirty(selected.planDates))
                        }
                        onClick={() => assignBeat(assigneeDraft === "" ? null : assigneeDraft)}
                      >
                        Assign
                      </button>
                      {selected.size === 0 ? (
                        <button className="btn red" type="button" disabled={busy} onClick={() => removeBeat()}>
                          Delete
                        </button>
                      ) : null}
                    </div>
                  </div>
                  <div className="beat-edit-work">
                    <div className="beat-tabs">
                      <button type="button" className={detailTab === "shops" ? "chip on" : "chip"} onClick={() => setDetailTab("shops")}>
                        Shops · {selected.size}
                      </button>
                      <button type="button" className={detailTab === "plan" ? "chip on" : "chip"} onClick={() => setDetailTab("plan")}>
                        Days
                      </button>
                    </div>
                    {detailTab === "shops" ? (
                      <div className="beat-edit-split">
                        <div className="beat-edit-col">
                          <strong>On this beat</strong>
                          <div className="list beat-edit-list">
                            {selected.members.map((stop, index) => (
                              <article key={stop.id} className="person stop-row beat-edit-stop">
                                <div>
                                  <strong>
                                    {stop.sequence}. {stop.name}
                                  </strong>
                                  <div className="muted">{[stop.phone, stop.city].filter(Boolean).join(" · ") || "—"}</div>
                                </div>
                                <div className="seq-btns">
                                  <button className="ghost" type="button" onClick={() => moveMember(index, -1)} disabled={index === 0 || busy}>
                                    Up
                                  </button>
                                  <button
                                    className="ghost"
                                    type="button"
                                    onClick={() => moveMember(index, 1)}
                                    disabled={index === selected.members.length - 1 || busy}
                                  >
                                    Down
                                  </button>
                                  <button className="link" type="button" onClick={() => removeMember(stop.id)} disabled={busy}>
                                    Remove
                                  </button>
                                </div>
                              </article>
                            ))}
                            {!selected.members.length ? <p className="muted">No shops yet. Add a lead from the list on the right.</p> : null}
                          </div>
                        </div>
                        <div className="beat-edit-col">
                          <strong>Add a lead</strong>
                          <input
                            className="search"
                            value={q}
                            onChange={(e) => setQ(e.target.value)}
                            placeholder="Search name or phone"
                          />
                          <div className="list beat-edit-list">
                            {available.slice(0, 40).map((place) => (
                              <article key={`${place.kind}-${place.id}`} className="person stop-row beat-edit-stop">
                                <div>
                                  <strong>{place.name}</strong>
                                  <div className="muted">
                                    {place.kind === "lead" ? "Lead" : "Customer"} · {place.phone}
                                    {place.city ? ` · ${place.city}` : ""}
                                  </div>
                                </div>
                                <button className="btn green" type="button" disabled={busy} onClick={() => addPlace(place)}>
                                  Add
                                </button>
                              </article>
                            ))}
                            {!available.length ? <p className="muted">No matching leads left to add.</p> : null}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="beat-edit-days">
                      <div className="beat-plan-modes">
                        <button
                          type="button"
                          className={planMode === "dates" ? "chip on" : "chip"}
                          onClick={() => setPlanMode("dates")}
                        >
                          Exact dates
                        </button>
                        <button
                          type="button"
                          className={planMode === "repeat" ? "chip on" : "chip"}
                          onClick={() => setPlanMode("repeat")}
                        >
                          Repeat
                        </button>
                      </div>

                      {planMode === "dates" ? (
                        <div className="beat-plan-box">
                          <p className="muted beat-plan-help">
                            Tap the dates, then press Assign. Several beats can share a day.
                          </p>
                          <AssignmentCalendar
                            month={calMonth}
                            dates={planDates}
                            onMonth={setCalMonth}
                            onToggle={(iso) =>
                              setPlanDates((current) =>
                                current.includes(iso) ? current.filter((day) => day !== iso) : [...current, iso].sort(),
                              )
                            }
                          />
                          <p className="muted beat-plan-help">
                            {planDates.length
                              ? `${planDates.length} day${planDates.length === 1 ? "" : "s"} picked${
                                  planDates.includes(isoToday()) ? " · today included" : ""
                                }. Press OK to lock.`
                              : selected.assigneeId
                                ? "No days picked yet."
                                : "Pick days, then salesperson + OK."}
                          </p>
                          {dateRows.length ? (
                            <details className="beat-plan-details">
                              <summary>
                                All saved dates · {dateRows.length}
                              </summary>
                              <div className="list plan-list">
                                {dateRows.map((row) => (
                                  <button
                                    key={`${row.beatId}-${row.iso}`}
                                    type="button"
                                    className={`card person pick stop-row ${selectedBeatId === row.beatId ? "picked" : ""}`}
                                    onClick={() => {
                                      setSelectedBeatId(row.beatId);
                                      setDetailTab("plan");
                                      setPlanMode("dates");
                                      const [year, month] = row.iso.split("-").map(Number);
                                      if (year && month) setCalMonth(new Date(year, month - 1, 1));
                                    }}
                                  >
                                    <div>
                                      <strong>{formatPlanDate(row.iso, true)}</strong>
                                      <div className="muted">
                                        {row.beatName} · {row.person}
                                      </div>
                                    </div>
                                  </button>
                                ))}
                              </div>
                            </details>
                          ) : null}
                        </div>
                      ) : (
                        <div className="beat-plan-box">
                          <p className="muted beat-plan-help">
                            Auto-repeat every week / cycle. {planName} picks today’s slot from this.
                          </p>
                          <div className="toolbar" style={{ marginTop: 0 }}>
                            {[7, 15, 30].map((count) => (
                              <button
                                key={count}
                                className={`btn ${repeatEvery === count ? "blue" : ""}`}
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  setRepeatEvery(count);
                                  setPlanDays(count === 7 ? [1, 2, 3, 4, 5, 6, 0] : [0]);
                                }}
                              >
                                Every {count}d
                              </button>
                            ))}
                          </div>
                          <div className="chips">
                            {repeatEvery === 7
                              ? DAY_ORDER.map((day) => (
                                  <button
                                    key={day}
                                    type="button"
                                    className={planDays.includes(day) ? "chip on" : "chip"}
                                    onClick={() =>
                                      setPlanDays((current) =>
                                        current.includes(day) ? current.filter((item) => item !== day) : [...current, day],
                                      )
                                    }
                                  >
                                    {DAY_LABEL[day]}
                                  </button>
                                ))
                              : Array.from({ length: repeatEvery }, (_, index) => (
                                  <button
                                    key={index}
                                    type="button"
                                    className={planDays.includes(index) ? "chip on" : "chip"}
                                    onClick={() =>
                                      setPlanDays((current) =>
                                        current.includes(index)
                                          ? current.filter((item) => item !== index)
                                          : [...current, index],
                                      )
                                    }
                                  >
                                    Day {index + 1}
                                  </button>
                                ))}
                          </div>
                          <button
                            className="btn green"
                            type="button"
                            disabled={busy || !selected.assigneeId}
                            onClick={saveRepeat}
                          >
                            Save repeat
                          </button>
                          {!selected.assigneeId ? (
                            <p className="muted beat-plan-help">Assign a salesperson first.</p>
                          ) : null}
                        </div>
                      )}
                      </div>
                    )}
                  </div>
                </div>
              </section>
            </div>
          ) : null}
    </div>
  );
}
