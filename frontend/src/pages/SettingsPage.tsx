import { useEffect, useState, type FormEvent } from "react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { NAV_LABELS, NAV_LABEL_GROUPS, NAV_PURPOSE, useNavLabel, type NavLabelKey } from "../lib/nav-labels";

type Settings = {
  liveLocationEnabled: boolean;
  visitStartRadiusMeters: number | null;
  visitFinishRadiusMeters: number;
  navLabels: Record<string, string> | null;
  trackingIntervalSeconds: number;
  currency: string;
  timezone: string;
};

const emptyNames = () =>
  Object.fromEntries(Object.keys(NAV_LABELS).map((key) => [key, ""])) as Record<NavLabelKey, string>;

export function SettingsPage() {
  const { accessToken, user, refreshUser } = useAuth();
  const company = useNavLabel("company");
  const [settings, setSettings] = useState<Settings | null>(null);
  const [startRadius, setStartRadius] = useState("");
  const [finishRadius, setFinishRadius] = useState("300");
  const [names, setNames] = useState<Record<NavLabelKey, string>>(emptyNames);
  const [savingLive, setSavingLive] = useState(false);
  const [savingVisit, setSavingVisit] = useState(false);
  const [savingNames, setSavingNames] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!accessToken) return;
    api<Settings>("/settings", { token: accessToken })
      .then((row) => {
        setSettings(row);
        setStartRadius(row.visitStartRadiusMeters ? String(row.visitStartRadiusMeters) : "");
        setFinishRadius(String(row.visitFinishRadiusMeters || 300));
        const next = emptyNames();
        for (const key of Object.keys(NAV_LABELS) as NavLabelKey[]) {
          next[key] = row.navLabels?.[key] || NAV_LABELS[key];
        }
        setNames(next);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load company settings."));
  }, [accessToken]);

  async function toggle(enabled: boolean) {
    if (!accessToken || !settings) return;
    setSavingLive(true);
    setError("");
    try {
      await api("/settings/live-location", {
        method: "PATCH",
        token: accessToken,
        body: JSON.stringify({ enabled }),
      });
      setSettings({ ...settings, liveLocationEnabled: enabled });
      await refreshUser();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update live location.");
    } finally {
      setSavingLive(false);
    }
  }

  async function saveVisit(event: FormEvent) {
    event.preventDefault();
    if (!accessToken) return;
    setError("");
    setNotice("");
    const start = startRadius.trim() === "" ? null : Number(startRadius);
    const finish = Number(finishRadius);
    if (start != null && (!Number.isInteger(start) || start < 0 || start > 20000)) {
      setError("Start distance must be empty, or a whole number from 1 to 20000.");
      return;
    }
    if (!Number.isInteger(finish) || finish < 50 || finish > 5000) {
      setError("Finish distance must be a whole number from 50 to 5000.");
      return;
    }
    setSavingVisit(true);
    try {
      await api("/settings", {
        method: "PATCH",
        token: accessToken,
        body: JSON.stringify({
          visitStartRadiusMeters: start && start > 0 ? start : null,
          visitFinishRadiusMeters: finish,
        }),
      });
      setNotice("Visit distance saved. The phone uses it on the next check-in.");
      await refreshUser();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save visit distance.");
    } finally {
      setSavingVisit(false);
    }
  }

  async function saveNames(event: FormEvent) {
    event.preventDefault();
    if (!accessToken) return;
    const next = { ...names };
    for (const key of Object.keys(NAV_LABELS) as NavLabelKey[]) {
      const value = next[key].trim();
      if (value.length > 32) {
        setError(`${NAV_LABELS[key]} must be 32 characters or fewer.`);
        return;
      }
      next[key] = value || NAV_LABELS[key];
    }
    setSavingNames(true);
    setError("");
    setNotice("");
    try {
      await api("/settings", {
        method: "PATCH",
        token: accessToken,
        body: JSON.stringify({ navLabels: next }),
      });
      setNames(next);
      setNotice("Sidebar names updated.");
      await refreshUser();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update sidebar names.");
    } finally {
      setSavingNames(false);
    }
  }

  if (!settings) {
    return (
      <div className="page">
        <h1>{company}</h1>
        {error ? <p className="error">{error}</p> : <p className="muted">Loading settings…</p>}
      </div>
    );
  }

  return (
    <div className="page company-page">
      <p className="kicker">{user?.tenant.name}</p>
      <h1>{company}</h1>
      <p className="muted">Rules for this company. Sidebar names change the words on this desk. The pages stay the same.</p>
      {error ? <p className="error">{error}</p> : null}
      {notice ? <p className="on">{notice}</p> : null}

      <div className="company-stack">
        <article className="card">
          <div className="person">
            <div>
              <strong>Live location</strong>
              <p className="muted">Off by default. When on, GPS is sent when a salesperson starts field work, starts a visit, and completes a visit.</p>
            </div>
            <button className={settings.liveLocationEnabled ? "btn red" : "btn green"} disabled={savingLive} onClick={() => toggle(!settings.liveLocationEnabled)}>
              {settings.liveLocationEnabled ? "Turn off" : "Turn on"}
            </button>
          </div>
        </article>

        <form className="card form wide form-compact" onSubmit={saveVisit}>
          <h2>Visit distance</h2>
          <p className="muted">Leave start empty to allow a visit from anywhere. Finish is how close the phone must be to complete a visit.</p>
          <div className="company-fields">
            <label>
              Start within (meters)
              <input
                inputMode="numeric"
                value={startRadius}
                onChange={(e) => setStartRadius(e.target.value.replace(/[^\d]/g, ""))}
                placeholder="Anywhere"
              />
            </label>
            <label>
              Finish within (meters)
              <input
                inputMode="numeric"
                value={finishRadius}
                onChange={(e) => setFinishRadius(e.target.value.replace(/[^\d]/g, ""))}
                required
              />
            </label>
          </div>
          <p className="muted">Currency {settings.currency} · Timezone {settings.timezone}</p>
          <div className="actions">
            <button className="btn green" disabled={savingVisit}>
              {savingVisit ? "Saving…" : "Save visit distance"}
            </button>
          </div>
        </form>

        <form className="card form wide form-compact nav-names" onSubmit={saveNames}>
          <h2>Sidebar names</h2>
          <p className="muted">Every desk item can use this company’s own name. The page stays the same. Clear a name to put the default back.</p>
          {NAV_LABEL_GROUPS.map((group) => (
            <div key={group.title} className="nav-name-group">
              <h3>{group.title}</h3>
              <div className="nav-name-list">
                {group.keys.map((key) => (
                  <label key={key} className="nav-name-edit">
                    <span>
                      {NAV_PURPOSE[key]}
                      {names[key].trim() && names[key].trim() !== NAV_LABELS[key] ? <em>was {NAV_LABELS[key]}</em> : null}
                    </span>
                    <input
                      value={names[key]}
                      maxLength={32}
                      placeholder={NAV_LABELS[key]}
                      aria-label={`Name for ${NAV_PURPOSE[key]}`}
                      onChange={(e) => setNames((prev) => ({ ...prev, [key]: e.target.value }))}
                    />
                  </label>
                ))}
              </div>
            </div>
          ))}
          <div className="actions">
            <button className="btn green" disabled={savingNames}>
              {savingNames ? "Saving…" : "Update names"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
