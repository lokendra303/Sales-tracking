import { useEffect, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { PasswordField } from "../components/PasswordField";
import { api, apiBlob } from "../lib/api";
import { useAuth } from "../lib/auth";
import { roleLabel } from "../lib/roles";
import { mobileDigits } from "../lib/phone";

export type Person = {
  id: number;
  name: string;
  phone: string;
  email: string | null;
  employeeId: string | null;
  designation: string | null;
  city: string | null;
  address: string | null;
  joiningDate: string | null;
  loginPassword?: string | null;
  hasPhoto?: boolean;
  status: string;
  roles: string[];
  isOwner?: boolean;
};

type FormState = {
  name: string;
  phone: string;
  email: string;
  password: string;
  employeeId: string;
  designation: string;
  city: string;
  address: string;
  joiningDate: string;
  status: "ACTIVE" | "DISABLED";
};

function dayValue(iso: string | null) {
  if (!iso) return "";
  return iso.slice(0, 10);
}

function formFrom(person: Person): FormState {
  return {
    name: person.name,
    phone: person.phone,
    email: person.email ?? "",
    password: person.loginPassword ?? "",
    employeeId: person.employeeId ?? "",
    designation: person.designation ?? "",
    city: person.city ?? "",
    address: person.address ?? "",
    joiningDate: dayValue(person.joiningDate),
    status: person.status === "DISABLED" ? "DISABLED" : "ACTIVE",
  };
}

export function PersonPhoto({ id, token, hasPhoto, name }: { id: number; token: string; hasPhoto?: boolean; name: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (!hasPhoto) {
      setSrc(null);
      return;
    }
    let live = true;
    let url: string | null = null;
    apiBlob(`/users/${id}/photo`, token)
      .then((next) => {
        url = next;
        if (live) setSrc(next);
        else URL.revokeObjectURL(next);
      })
      .catch(() => {
        if (live) setSrc(null);
      });
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, token, hasPhoto]);
  if (src) {
    return <img src={src} alt={`${name} profile photo`} style={{ width: 88, height: 88, borderRadius: 44, objectFit: "cover" }} />;
  }
  return (
    <div
      aria-hidden
      style={{
        width: 88,
        height: 88,
        borderRadius: 44,
        background: "#1d4e89",
        color: "#fff",
        display: "grid",
        placeItems: "center",
        fontSize: 32,
        fontWeight: 600,
      }}
    >
      {(name || "?").slice(0, 1)}
    </div>
  );
}

export function TeamPersonPage() {
  const { id } = useParams();
  const { accessToken, user } = useAuth();
  const [person, setPerson] = useState<Person | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [editing, setEditing] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [error, setError] = useState("");
  const [issued, setIssued] = useState("");
  const [busy, setBusy] = useState(false);
  const iAmOwner = Boolean(user?.isOwner);
  const canToggleStatus =
    Boolean(person) &&
    person!.id !== user?.id &&
    !person!.isOwner &&
    (iAmOwner || !person!.roles.includes("MANAGER"));

  async function load() {
    if (!accessToken || !id) return;
    const next = await api<Person>(`/users/${id}`, { token: accessToken });
    setPerson(next);
  }

  useEffect(() => {
    setEditing(false);
    setIssued("");
    setError("");
    load().catch((err) => setError(err instanceof Error ? err.message : "Could not load this profile."));
  }, [accessToken, id]);

  function setField<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  function startEdit() {
    if (!person) return;
    setForm(formFrom(person));
    setShowMore(Boolean(person.address || person.joiningDate));
    setIssued("");
    setError("");
    setEditing(true);
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!accessToken || !person || !form) return;
    setError("");
    setIssued("");
    if (form.password.trim() && form.password.trim().length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }
    const nextPassword = form.password.trim();
    const passwordChanged = nextPassword !== (person.loginPassword ?? "").trim();
    setBusy(true);
    try {
      await api(`/users/${person.id}`, {
        method: "PUT",
        token: accessToken,
        body: JSON.stringify({
          name: form.name,
          phone: form.phone,
          email: form.email,
          employeeId: form.employeeId,
          designation: form.designation,
          city: form.city,
          address: form.address || null,
          joiningDate: form.joiningDate || null,
          ...(canToggleStatus ? { status: form.status } : {}),
          ...(passwordChanged && nextPassword ? { password: nextPassword } : {}),
        }),
      });
      setIssued(passwordChanged && nextPassword ? `Details updated. Password is now ${nextPassword}.` : "Details updated.");
      setEditing(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <p className="kicker">
        <Link to="/team">Sales team</Link>
      </p>
      <h1>{person?.name || "Profile"}</h1>
      {error ? <p className="error">{error}</p> : null}
      {issued ? <p className="on">{issued}</p> : null}

      {person && !editing ? (
        <div className="card" style={{ display: "flex", gap: 16, alignItems: "flex-start" }}>
          {accessToken ? <PersonPhoto id={person.id} token={accessToken} hasPhoto={person.hasPhoto} name={person.name} /> : null}
          <div style={{ flex: 1 }}>
            <div className="toolbar" style={{ marginTop: 0 }}>
              <h2 style={{ margin: 0 }}>{person.name}</h2>
              <button className="btn green" type="button" onClick={startEdit}>
                Edit
              </button>
              <Link className="btn" to="/team">
                Back
              </Link>
            </div>
            <p className="muted" style={{ margin: "4px 0 10px" }}>
              {person.designation || roleLabel(person.roles)} · {person.status === "ACTIVE" ? "Active" : "Off"}
            </p>
            <p style={{ margin: "4px 0" }}>Employee ID: {person.employeeId || "—"}</p>
            <p style={{ margin: "4px 0" }}>Phone: {person.phone}</p>
            <p style={{ margin: "4px 0" }}>
              Password: {person.loginPassword || "Not saved. Set a new password in Edit to see it here."}
            </p>
            <p style={{ margin: "4px 0" }}>Email: {person.email || "—"}</p>
            <p style={{ margin: "4px 0" }}>City: {person.city || "—"}</p>
            <p style={{ margin: "4px 0" }}>Address: {person.address || "—"}</p>
            <p style={{ margin: "4px 0" }}>Joining date: {person.joiningDate ? person.joiningDate.slice(0, 10) : "—"}</p>
            {!person.hasPhoto ? <p className="muted">No profile photo yet.</p> : null}
          </div>
        </div>
      ) : null}

      {person && editing && form ? (
        <form className="card form wide form-compact" onSubmit={onSubmit}>
          <div className="toolbar">
            <h2 style={{ margin: 0 }}>Edit {person.name}</h2>
            <button className="btn" type="button" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
          <div className="grid-3">
            <label>
              Full name *
              <input value={form.name} onChange={(e) => setField("name", e.target.value)} required />
            </label>
            <label>
              Employee ID *
              <input value={form.employeeId} onChange={(e) => setField("employeeId", e.target.value)} required />
            </label>
            <label>
              Mobile *
              <input
                value={form.phone}
                onChange={(e) => setField("phone", mobileDigits(e.target.value))}
                inputMode="numeric"
                autoComplete="tel"
                required
              />
            </label>
            <label>
              Email *
              <input type="email" value={form.email} onChange={(e) => setField("email", e.target.value)} autoComplete="email" required />
            </label>
            <label>
              Designation *
              <input value={form.designation} onChange={(e) => setField("designation", e.target.value)} required />
            </label>
            <label>
              City *
              <input value={form.city} onChange={(e) => setField("city", e.target.value)} required />
            </label>
            {canToggleStatus ? (
              <label>
                Status
                <select value={form.status} onChange={(e) => setField("status", e.target.value as FormState["status"])}>
                  <option value="ACTIVE">Active</option>
                  <option value="DISABLED">Off</option>
                </select>
              </label>
            ) : (
              <label>
                Status
                <input value={person.isOwner ? "Main manager (cannot turn off)" : form.status === "ACTIVE" ? "Active" : "Off"} disabled />
              </label>
            )}
            <label>
              Current password
              <PasswordField value={form.password} onChange={(value) => setField("password", value)} placeholder="" autoComplete="off" startVisible />
            </label>
          </div>
          <button type="button" className="link more-toggle" onClick={() => setShowMore((value) => !value)}>
            {showMore ? "Hide optional details" : "More details (joining date, address)"}
          </button>
          {showMore ? (
            <div className="grid-3">
              <label>
                Joining date
                <input type="date" value={form.joiningDate} onChange={(e) => setField("joiningDate", e.target.value)} />
              </label>
              <label style={{ gridColumn: "span 2" }}>
                Address
                <input value={form.address} onChange={(e) => setField("address", e.target.value)} />
              </label>
            </div>
          ) : null}
          <div className="actions">
            <button className="btn green" disabled={busy}>
              {busy ? "Saving…" : "Save changes"}
            </button>
            <button type="button" className="btn" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
