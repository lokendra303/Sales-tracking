import { Suspense } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { isAdmin, isManager, isPlatformAdmin, roleLabel } from "../lib/roles";

export function AppLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const admin = isAdmin(user?.roles);
  const manager = isManager(user?.roles);
  const platform = isPlatformAdmin(user);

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
            Overview
          </NavLink>
          {manager ? (
            <>
              <span className="nav-label">Plan</span>
              <NavLink to="/team">Team</NavLink>
              <NavLink to="/beat">Beat desk</NavLink>
              <NavLink to="/visit-plan">Visit plan</NavLink>
              <span className="nav-label">Review</span>
              <NavLink to="/visits">Visit proof</NavLink>
              <NavLink to="/sales">Sales book</NavLink>
              <NavLink to="/map">Live map</NavLink>
              <NavLink to="/leads">Pipeline</NavLink>
              <NavLink to="/new-leads">New leads</NavLink>
              <NavLink to="/reports">Reports</NavLink>
            </>
          ) : null}
          {platform || admin || manager ? <span className="nav-label">Setup</span> : null}
          {platform ? <NavLink to="/registrations">Managers</NavLink> : null}
          {admin || manager ? <NavLink to="/settings">Company</NavLink> : null}
          <NavLink to="/profile">Account</NavLink>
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
