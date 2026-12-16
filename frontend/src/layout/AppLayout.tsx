import { Suspense } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { navLabel } from "../lib/nav-labels";
import { isAdmin, isManager, isPlatformAdmin, roleLabel } from "../lib/roles";

export function AppLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const admin = isAdmin(user?.roles);
  const manager = isManager(user?.roles);
  const platform = isPlatformAdmin(user);
  const label = (key: Parameters<typeof navLabel>[1]) => navLabel(user?.navLabels, key);

  async function onLogout() {
    await logout();
    navigate("/login");
  }

  return (
    <div className="shell">
      <aside className="side">
        <div className="brand">
          <img className="logo" src="/salesorbit-logo.png" alt="SalesOrbit" />
          <div>
            <strong>SalesOrbit Desk</strong>
            <div className="muted small">{user?.tenant.name}</div>
          </div>
        </div>
        <nav>
          <NavLink to="/" end>
            {label("overview")}
          </NavLink>
          {manager ? (
            <>
              <span className="nav-label">{label("plan")}</span>
              <NavLink to="/team">{label("team")}</NavLink>
              <NavLink to="/beat">{label("beat")}</NavLink>
              <NavLink to="/visit-plan">{label("visitPlan")}</NavLink>
              <span className="nav-label">{label("review")}</span>
              <NavLink to="/visits">{label("visits")}</NavLink>
              <NavLink to="/sales">{label("sales")}</NavLink>
              <NavLink to="/map">{label("map")}</NavLink>
              <NavLink to="/leads">{label("leads")}</NavLink>
              <NavLink to="/new-leads">{label("newLeads")}</NavLink>
              <NavLink to="/reports">{label("reports")}</NavLink>
            </>
          ) : null}
          {platform || admin || manager ? <span className="nav-label">{label("setup")}</span> : null}
          {platform ? <NavLink to="/registrations">Managers</NavLink> : null}
          {admin || manager ? <NavLink to="/settings">{label("company")}</NavLink> : null}
          <NavLink to="/profile">{label("account")}</NavLink>
        </nav>
        <div className="side-foot">
          <NavLink to="/profile" className="who">
            <strong>{user?.name}</strong>
            <div className="muted small">{roleLabel(user?.roles)}</div>
          </NavLink>
          <button className="link" onClick={onLogout}>
            Sign out
          </button>
        </div>
      </aside>
      <div className="workspace">
        <main className="main">
          <Suspense fallback={<div className="center muted">Loading…</div>}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}
