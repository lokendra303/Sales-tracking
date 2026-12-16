import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useNavLabel } from "../lib/nav-labels";
import { isAdmin, isManager, isPlatformAdmin } from "../lib/roles";
import type { HomeData } from "../lib/types";

function money(value: number | undefined) {
  return `₹${(value ?? 0).toLocaleString("en-IN")}`;
}

export function HomePage() {
  const { user, accessToken } = useAuth();
  const admin = isAdmin(user?.roles);
  const manager = isManager(user?.roles);
  const platform = isPlatformAdmin(user);
  const [home, setHome] = useState<HomeData | null>(null);
  const [people, setPeople] = useState(0);
  const [pending, setPending] = useState(0);

  useEffect(() => {
    if (!accessToken) return;
    api<HomeData>("/home", { token: accessToken }).then(setHome).catch(() => undefined);
    api<{ id: number }[]>("/users", { token: accessToken })
      .then((rows) => setPeople(rows.length))
      .catch(() => undefined);
    if (platform) {
      api<{ status: string }[]>("/registrations", { token: accessToken })
        .then((rows) => setPending(rows.filter((row) => row.status === "pending").length))
        .catch(() => undefined);
    }
  }, [accessToken, platform]);

  const monthPct = home?.targetPercent ?? 0;
  const first = user?.name.split(" ")[0] ?? "";
  const teamName = useNavLabel("team");
  const leadsName = useNavLabel("leads");
  const newLeadsName = useNavLabel("newLeads");
  const visitsName = useNavLabel("visits");
  const salesName = useNavLabel("sales");
  const beatName = useNavLabel("beat");
  const planName = useNavLabel("visitPlan");
  const mapName = useNavLabel("map");
  const reportsName = useNavLabel("reports");

  return (
    <div className="page dash">
      <header className="dash-head">
        <div>
          <p className="kicker">Good day</p>
          <h1>{first}</h1>
        </div>
        <p className="muted">
          {admin
            ? "Review manager details, approve companies, and suspend a company when you need to."
            : "Plan the beat and review proof here. Field work stays on the phone."}
        </p>
      </header>

      <section className="dash-kpis">
        {manager ? (
          <Link to="/team" className="card kpi">
            <span className="kicker">{teamName}</span>
            <span className="stat">{people}</span>
            <span className="muted">People on the roster</span>
          </Link>
        ) : null}
        {manager ? (
          <Link to="/leads?approval=pending" className="card kpi">
            <span className="kicker">Waiting</span>
            <span className="stat">{home?.pendingApprovals ?? 0}</span>
            <span className="muted">Leads to approve</span>
          </Link>
        ) : null}
        {manager ? (
          <Link to="/leads" className="card kpi">
            <span className="kicker">Today</span>
            <span className="stat">{home?.todayLeads ?? 0}</span>
            <span className="muted">{newLeadsName}</span>
          </Link>
        ) : null}
        {manager ? (
          <Link to="/visits" className="card kpi">
            <span className="kicker">{visitsName}</span>
            <span className="stat">{home?.todayVisits ?? 0}</span>
            <span className="muted">Checked in today</span>
          </Link>
        ) : null}
        {manager ? (
          <Link to="/sales" className="card kpi">
            <span className="kicker">{salesName}</span>
            <span className="stat">{money(home?.todaySalesAmount)}</span>
            <span className="muted">Booked today</span>
          </Link>
        ) : null}
        {manager ? (
          <Link to="/reports" className="card kpi">
            <span className="kicker">Month</span>
            <span className="stat">{monthPct}%</span>
            <span className="barBg">
              <span className="barFill" style={{ width: `${Math.min(100, monthPct)}%` }} />
            </span>
            <span className="muted">
              {money(home?.monthSalesAmount)} of {home?.monthTarget ? money(home.monthTarget) : "no target"}
            </span>
          </Link>
        ) : null}
        {platform ? (
          <Link to="/registrations" className="card kpi">
            <span className="kicker">Approvals</span>
            <span className="stat">{pending}</span>
            <span className="muted">Companies waiting</span>
          </Link>
        ) : null}
        {admin ? (
          <Link to="/settings" className="card kpi">
            <span className="kicker">Live location</span>
            <span className="stat">{user?.liveLocationEnabled ? "On" : "Off"}</span>
            <span className="muted">
              {user?.liveLocationEnabled ? "GPS after field work starts" : "Visit photos still prove the stop"}
            </span>
          </Link>
        ) : null}
      </section>

      {manager ? (
        <nav className="dash-links">
          <Link to="/beat">{beatName}</Link>
          <Link to="/visit-plan">{planName}</Link>
          <Link to="/visits">{visitsName}</Link>
          <Link to="/map">{mapName}</Link>
          <Link to="/leads">{leadsName}</Link>
          <Link to="/new-leads">{newLeadsName}</Link>
          <Link to="/reports">{reportsName}</Link>
        </nav>
      ) : null}

      {manager && (home?.overdueItems?.length || home?.overdueFollowUps) ? (
        <article className="card alert">
          <h2>Overdue follow-ups</h2>
          <p className="muted">{home.overdueFollowUps} need a call or visit.</p>
          <div className="list">
            {(home.overdueItems ?? []).map((item) => (
              <div key={item.id} className="person">
                <div>
                  <strong>{item.name}</strong>
                  <div className="muted">
                    {item.type} · due {new Date(item.dueAt).toLocaleString()}
                  </div>
                </div>
                <Link to="/leads">Open leads</Link>
              </div>
            ))}
          </div>
        </article>
      ) : null}
    </div>
  );
}
