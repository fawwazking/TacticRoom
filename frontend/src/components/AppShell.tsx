import { type ReactNode } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { useApp } from "@/state/AppProvider";
import { isMock } from "@/api/provider";
import {
  IconLogout,
  IconPitch,
  IconBook,
  IconUsers,
} from "@/components/ui";

const NAV = [
  { to: "/dashboard", label: "Dashboard", icon: IconPitch, show: () => true },
  { to: "/pustaka", label: "Pustaka", icon: IconBook, show: () => true },
  { to: "/anggota", label: "Anggota", icon: IconUsers, show: () => true },
];

export function AppShell({ children }: { children: ReactNode }) {
  const { currentTeam, user, logout, teams, setCurrentTeam } = useApp();
  const nav = useNavigate();
  const location = useLocation();

  async function onLogout() {
    await logout();
    nav("/masuk", { replace: true });
  }

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <Topbar
        teamName={currentTeam?.team.name ?? "TacticRoom"}
        onLogout={onLogout}
        user={user?.name ?? ""}
      />
      <div className="flex min-h-[calc(100vh-56px)] flex-1">
        {/* Sidebar (desktop ≥1024). Mobile uses the bottom nav instead. */}
        <aside
          className="hidden w-54 shrink-0 border-r border-line bg-surface lg:block"
          aria-label="Navigasi utama"
        >
          <nav className="flex flex-col gap-1 p-3">
            <Link
              to="/dashboard"
              className="flex items-center gap-2 rounded-[12px] px-3 py-2.5 text-[15px] font-medium hover:bg-canvas"
            >
              <IconPitch className="h-5 w-5" />
              TacticRoom
            </Link>
            <div className="my-2 h-px bg-line" />
            <p className="px-3 py-1 text-[12px] font-semibold uppercase tracking-wide text-muted">
              Tim
            </p>
            {teams.map((t) => (
              <button
                key={t.team.id}
                onClick={() => setCurrentTeam(t.team.id)}
                className="flex items-center justify-between rounded-[12px] px-3 py-2 text-left text-[14px] hover:bg-canvas"
                aria-current={currentTeam?.team.id === t.team.id ? "page" : undefined}
              >
                <span className="truncate">{t.team.name}</span>
                <span className="text-[11px] text-muted">
                  {t.membership.role === "owner" ? "Pelatih" : "Pemain"}
                </span>
              </button>
            ))}
            <div className="my-2 h-px bg-line" />
            {NAV.filter((n) => n.show()).map((n) => (
              <Link
                key={n.to}
                to={n.to}
                className={`flex items-center gap-3 rounded-[12px] px-3 py-2.5 text-[15px] font-medium ${
                  location.pathname.startsWith(n.to)
                    ? "bg-canvas text-text"
                    : "text-muted hover:bg-canvas hover:text-text"
                }`}
              >
                <n.icon className="h-5 w-5" />
                {n.label}
              </Link>
            ))}
          </nav>
        </aside>

        <main className="flex-1 overflow-x-hidden pb-16 lg:pb-0">{children}</main>
      </div>

      {/* Mobile bottom nav */}
      <nav
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-line bg-surface lg:hidden"
        aria-label="Navigasi bawah"
        style={{ minHeight: 56 }}
      >
        {[
          { to: "/dashboard", label: "Beranda", icon: IconPitch },
          { to: "/pustaka", label: "Pustaka", icon: IconBook },
          { to: "/anggota", label: "Anggota", icon: IconUsers },
        ].map((n) => (
          <Link
            key={n.to}
            to={n.to}
            className="flex flex-col items-center justify-center gap-1 py-2 text-[11px] text-muted"
            aria-current={location.pathname.startsWith(n.to) ? "page" : undefined}
          >
            <n.icon className="h-5 w-5" />
            {n.label}
          </Link>
        ))}
        <button
          onClick={onLogout}
          className="flex flex-col items-center justify-center gap-1 py-2 text-[11px] text-muted"
        >
          <IconLogout className="h-5 w-5" />
          Keluar
        </button>
      </nav>
    </div>
  );
}

function Topbar({
  teamName,
  user,
  onLogout,
}: {
  teamName: string;
  user: string;
  onLogout: () => void;
}) {
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-line bg-surface px-4 lg:px-6">
      <div className="flex items-center gap-2">
        <IconPitch className="h-6 w-6 text-pitch" />
        <div>
          <p className="text-[15px] font-semibold leading-tight">{teamName}</p>
          {isMock && (
            <p className="text-[11px] text-muted">
              Mode demo · data fiktif (mock)
            </p>
          )}
        </div>
      </div>
      <div className="flex items-center gap-2">
        <span className="hidden text-[14px] text-muted sm:inline">{user}</span>
        <button
          onClick={onLogout}
          className="btn-ghost btn-sm"
          aria-label="Keluar dari sesi"
        >
          <IconLogout className="h-4 w-4" />
          Keluar
        </button>
      </div>
    </header>
  );
}
