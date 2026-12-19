import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { PasswordField } from "../components/PasswordField";
import { api, apiBlob } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useNavLabel } from "../lib/nav-labels";
import { roleLabel } from "../lib/roles";
import { mobileDigits } from "../lib/phone";
import type { Person } from "./TeamPersonPage";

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
};

const emptyForm: FormState = {
  name: "",
  phone: "",
  email: "",
  password: "",
  employeeId: "",
  designation: "",
  city: "",
  address: "",
  joiningDate: "",
};

function RequestPhoto({ id, token }: { id: number; token: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    apiBlob(`/users/profile-requests/${id}/photo`, token)
      .then((url) => {
        if (live) setSrc(url);
      })
      .catch(() => {
        if (live) setSrc(null);
      });
    return () => {
      live = false;
    };
  }, [id, token]);
  if (!src) return null;
  return <img src={src} alt="New profile photo" style={{ width: 56, height: 56, borderRadius: 28, objectFit: "cover" }} />;
}

export function TeamPage() {
  const { accessToken } = useAuth();
  const title = useNavLabel("team");
  const [people, setPeople] = useState<Person[]>([]);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [error, setError] = useState("");
  const [issued, setIssued] = useState("");
  const [busy, setBusy] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [requests, setRequests] = useState<
    { id: number; userName: string; name: string; phone: string; hasPhoto: boolean; hasPassword?: boolean }[]
  >([]);
  const salesPeople = people.filter((person) => person.roles.includes("SALES_EXECUTIVE") && !person.roles.includes("MANAGER"));

  async function load() {
    if (!accessToken) return;
    setPeople(await api<Person[]>("/users", { token: accessToken }));
    setRequests(
      await api<{ id: number; userName: string; name: string; phone: string; hasPhoto: boolean; hasPassword?: boolean }[]>(
        "/users/profile-requests",
        { token: accessToken },
      ).catch(() => []),
    );
  }

  async function decideProfile(id: number, decision: "APPROVED" | "REJECTED") {
    if (!accessToken) return;
    setError("");
    try {
      await api(`/users/profile-requests/${id}/decide`, {
        method: "POST",
        token: accessToken,
        body: JSON.stringify({ decision }),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the profile request.");
    }
  }

  useEffect(() => {
    load().catch(() => undefined);
  }, [accessToken]);

  function setField<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function openAdd() {
    setForm(emptyForm);
    setError("");
    setShowMore(false);
    setFormOpen(true);
  }

  function closeForm() {
    setFormOpen(false);
    setForm(emptyForm);
    setError("");
    setShowMore(false);
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!accessToken) return;
    setError("");
    setIssued("");
    if (form.password.trim().length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }
    setBusy(true);
    try {
      await api("/users", {
        method: "POST",
        token: accessToken,
        body: JSON.stringify({
          name: form.name,
          phone: form.phone,
          email: form.email,
          password: form.password,
          employeeId: form.employeeId,
          designation: form.designation,
          city: form.city,
          address: form.address || undefined,
          joiningDate: form.joiningDate || undefined,
          role: "SALES_EXECUTIVE",
        }),
      });
      setIssued(`Give this salesperson ${form.phone} / ${form.password}. They log in only on the SalesTrack phone app.`);
      closeForm();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <p className="kicker">Sales team</p>
      <h1>{title}</h1>
      <p className="muted">
        {salesPeople.length} {salesPeople.length === 1 ? "person" : "people"}. Add salespeople for the phone app. They sign
        in with their mobile number and password.
      </p>

      {requests.map((item) => (
        <div className="card" key={item.id} style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center" }}>
          <div>
            <strong>{item.userName}</strong> asked to update their profile
            <p className="muted" style={{ margin: "4px 0 0" }}>
              {item.name} · {item.phone}
              {item.hasPassword ? " · new password" : ""}
            </p>
            {item.hasPhoto && accessToken ? <RequestPhoto id={item.id} token={accessToken} /> : null}
          </div>
          <div className="toolbar">
            <button className="btn green" type="button" onClick={() => decideProfile(item.id, "APPROVED")}>
              Approve
            </button>
            <button className="btn" type="button" onClick={() => decideProfile(item.id, "REJECTED")}>
              Reject
            </button>
          </div>
        </div>
      ))}

      {!formOpen ? (
        <div className="toolbar">
          <button className="btn green" type="button" onClick={openAdd}>
            Add person
          </button>
        </div>
      ) : null}

      {formOpen ? (
        <form className="card form wide form-compact" onSubmit={onSubmit}>
          <div className="toolbar">
            <h2 style={{ margin: 0 }}>Add person</h2>
            <button className="btn" type="button" onClick={closeForm}>
              Close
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
            <label>
              App password *
              <PasswordField value={form.password} onChange={(value) => setField("password", value)} required autoComplete="new-password" />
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
              {busy ? "Saving…" : "Add person"}
            </button>
            <button type="button" className="btn" onClick={closeForm}>
              Close
            </button>
          </div>
        </form>
      ) : null}
      {error ? <p className="error">{error}</p> : null}
      {issued ? <p className="on">{issued}</p> : null}

      <div className="table-scroll">
        <table className="table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Employee ID</th>
              <th>Phone</th>
              <th>City</th>
              <th>Status</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {salesPeople.map((item) => (
              <tr key={item.id}>
                <td>
                  <strong>{item.name}</strong>
                  <div className="muted">{item.designation || roleLabel(item.roles)}</div>
                </td>
                <td>{item.employeeId || "—"}</td>
                <td>{item.phone}</td>
                <td>{item.city || "—"}</td>
                <td className={item.status === "ACTIVE" ? "on" : "off"}>{item.status === "ACTIVE" ? "Active" : "Off"}</td>
                <td>
                  <Link to={`/team/${item.id}`}>View</Link>
                  {" · "}
                  <Link to={`/leads?assigneeId=${item.id}`}>Leads</Link>
                  {" · "}
                  <Link to={`/visits?userId=${item.id}`}>Visits</Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
