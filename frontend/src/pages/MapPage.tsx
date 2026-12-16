import { useEffect, useState } from "react";
import { ExecFilter, useExecutives, type ExecValue } from "../components/ExecFilter";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useNavLabel } from "../lib/nav-labels";
import { MapView } from "../components/MapView";
import type { FieldActivity, FieldActivityItem, FieldTeammate } from "../lib/types";

function eventLabel(event: string) {
  if (event === "FIELD_START") return "Started field work";
  if (event === "VISIT_START") return "Started visit";
  if (event === "VISIT_COMPLETE") return "Completed visit";
  return "Location";
}

function when(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function todayIso() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

function age(seconds: number | null) {
  if (seconds == null) return "No GPS yet";
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min ago`;
  return `${Math.round(seconds / 3600)} h ago`;
}

export function MapPage() {
  const { user, accessToken } = useAuth();
  const title = useNavLabel("map");
  const company = useNavLabel("company");
  const executives = useExecutives();
  const [people, setPeople] = useState<FieldTeammate[]>([]);
  const [activity, setActivity] = useState<FieldActivity | null>(null);
  const [historyExec, setHistoryExec] = useState<ExecValue>("all");
  const [historyFrom, setHistoryFrom] = useState(todayIso);
  const [historyTo, setHistoryTo] = useState(todayIso);
  const [exec, setExec] = useState<ExecValue>("all");
  const [tab, setTab] = useState<"live" | "history">("live");
  const [spot, setSpot] = useState<(FieldActivityItem & { personName: string }) | null>(null);
  const [error, setError] = useState("");

  async function load() {
    if (!accessToken) return;
    try {
      setPeople(await api<FieldTeammate[]>("/field/team", { token: accessToken }));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the team map.");
    }
  }

  useEffect(() => {
    load();
    const timer = window.setInterval(load, 30000);
    return () => window.clearInterval(timer);
  }, [accessToken]);

  useEffect(() => {
    if (!accessToken || typeof historyExec !== "number" || !historyFrom || !historyTo) {
      setActivity(null);
      return;
    }
    let stop = false;
    async function loadActivity() {
      try {
        const data = await api<FieldActivity>(
          `/field/activity?userId=${historyExec}&from=${historyFrom}&to=${historyTo}`,
          { token: accessToken },
        );
        if (!stop) setActivity(data);
      } catch (err) {
        if (!stop) setError(err instanceof Error ? err.message : "Could not load this person's activity.");
      }
    }
    loadActivity();
    const timer = window.setInterval(loadActivity, 30000);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, [accessToken, historyExec, historyFrom, historyTo]);

  useEffect(() => {
    setSpot(null);
  }, [historyExec, historyFrom, historyTo]);

  const liveOn = Boolean(user?.liveLocationEnabled);
  const visible = (typeof exec === "number" ? people.filter((person) => person.userId === exec) : people)
    .slice()
    .sort((a, b) => {
      const onMap = (row: FieldTeammate) => row.fieldStatus === "ACTIVE" && row.lastLat != null && row.lastLng != null;
      const rank = (row: FieldTeammate) => (onMap(row) ? 0 : row.fieldStatus === "ACTIVE" ? 1 : 2);
      return rank(a) - rank(b) || a.name.localeCompare(b.name);
    });
  const pins = visible
    .filter((person) => person.lastLat != null && person.lastLng != null)
    .map((person) => ({
      lat: Number(person.lastLat),
      lng: Number(person.lastLng),
      label: person.name,
      extra: person.lastAccuracy != null ? `±${Math.round(person.lastAccuracy)} m · ${age(person.lastSeenAgeSeconds)}` : age(person.lastSeenAgeSeconds),
      accuracy: person.lastAccuracy,
      named: true,
    }));
  const spotPin =
    spot?.lat != null && spot.lng != null
      ? [
          {
            lat: Number(spot.lat),
            lng: Number(spot.lng),
            label: spot.personName,
            extra: `${eventLabel(spot.event)}${spot.note ? ` · ${spot.note}` : ""} · ${when(spot.capturedAt)}`,
            accuracy: spot.accuracy,
            named: true,
          },
        ]
      : null;

  function openOnMap(item: FieldActivityItem) {
    if (item.lat == null || item.lng == null) return;
    setSpot({ ...item, personName: activity?.name ?? "Location" });
  }

  return (
    <div className="page wide">
      <h1>{title}</h1>
      <div className="page-tabs" role="tablist">
        <button type="button" className={tab === "live" ? "on" : ""} onClick={() => setTab("live")}>
          Live
        </button>
        <button type="button" className={tab === "history" ? "on" : ""} onClick={() => setTab("history")}>
          History
        </button>
      </div>
      {error ? <p className="error">{error}</p> : null}
      {tab === "history" ? (
        <div className="activity-log">
          <p className="muted">Pick a person and a date range. Tap a coordinate to see it on this map.</p>
          <div className="filters">
            <ExecFilter people={executives} value={historyExec} onChange={setHistoryExec} allLabel="Choose a person" />
            <label>
              From
              <input
                type="date"
                value={historyFrom}
                max={historyTo || todayIso()}
                onChange={(event) => {
                  const next = event.target.value || todayIso();
                  setHistoryFrom(next);
                  if (historyTo < next) setHistoryTo(next);
                }}
              />
            </label>
            <label>
              To
              <input
                type="date"
                value={historyTo}
                min={historyFrom}
                max={todayIso()}
                onChange={(event) => {
                  const next = event.target.value || historyFrom || todayIso();
                  setHistoryTo(next < historyFrom ? historyFrom : next);
                }}
              />
            </label>
          </div>
          <div className="history-layout">
            {spotPin ? (
              <MapView pins={spotPin} height={480} />
            ) : (
              <div className="card muted history-map-empty">Tap a coordinate to see it on this map.</div>
            )}
            {typeof historyExec === "number" ? (
            activity && activity.items.length ? (
              <div className="activity-scroll">
                <table className="table">
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>Activity</th>
                      <th>Coordinates</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activity.items.map((item) => (
                      <tr key={item.id} className={spot?.id === item.id ? "picked" : undefined}>
                        <td>{when(item.capturedAt)}</td>
                        <td>
                          {eventLabel(item.event)}
                          {item.note ? <div className="muted">{item.note}</div> : null}
                        </td>
                        <td>
                          {item.lat != null && item.lng != null ? (
                            <button type="button" className="coord-link" onClick={() => openOnMap(item)}>
                              {Number(item.lat).toFixed(6)}, {Number(item.lng).toFixed(6)}
                            </button>
                          ) : (
                            "—"
                          )}
                          {item.accuracy != null ? <div className="muted">±{Math.round(item.accuracy)} m</div> : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted">No location saved for this person in this range.</p>
            )
          ) : (
            <p className="muted">Choose a person to see that day’s locations.</p>
          )}
          </div>
        </div>
      ) : (
      <>
      <p className="muted">
        {liveOn
          ? "Who is in the field right now."
          : `Live location is Off. Visit photos still prove the stop. Turn live on in ${company}.`}
      </p>
      <ExecFilter people={executives} value={exec} onChange={setExec} />
      <div className="map-layout">
        {liveOn ? <MapView pins={pins} height={560} /> : (
          <div className="card muted">Map stays empty until live location is On.</div>
        )}
        <div className="list map-roster">
          {visible.map((person) => (
            <article
              key={person.userId}
              className={exec === person.userId ? "card person person-pick picked" : "card person person-pick"}
              onClick={() => setExec(exec === person.userId ? "all" : person.userId)}
            >
              <div>
                <strong>{person.name}</strong>
                <div className="muted">
                  {person.fieldStatus === "ACTIVE" ? `In field · ${person.durationMinutes} min` : "Not in field"}
                  {person.lastSeenAt ? ` · ${age(person.lastSeenAgeSeconds)}` : ""}
                  {person.lastLat != null && person.lastLng != null
                    ? ` · ${Number(person.lastLat).toFixed(6)}, ${Number(person.lastLng).toFixed(6)}`
                    : ""}
                  {person.lastAccuracy != null ? ` · ±${Math.round(person.lastAccuracy)} m` : ""}
                </div>
              </div>
              <span className={person.fieldStatus === "ACTIVE" && person.lastLat != null ? "on" : person.fieldStatus === "ACTIVE" ? "muted" : "off"}>
                {person.fieldStatus === "ACTIVE" && person.lastLat != null
                  ? "Live"
                  : person.fieldStatus === "ACTIVE"
                    ? "No GPS"
                    : liveOn
                      ? "Not live"
                      : "Live off"}
              </span>
            </article>
          ))}
          {!visible.length ? <p className="muted empty-row">No one in this view.</p> : null}
        </div>
      </div>
      </>
      )}
    </div>
  );
}
