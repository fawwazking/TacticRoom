import { Navigate, Outlet, useLocation, Route } from "react-router-dom";
import { useApp } from "@/state/AppProvider";
import { AppShell } from "@/components/AppShell";
import { LoginPage } from "@/pages/Login";
import { JoinPage } from "@/pages/Join";
import { DashboardPage } from "@/pages/Dashboard";
import { LibraryPage } from "@/pages/Library";
import { TacticPage } from "@/pages/Tactic";
import { MembersPage } from "@/pages/Members";
import { InvitationsPage } from "@/pages/Invitations";
import { Button, IconPitch, Spinner } from "@/components/ui";

// Route guard: app routes require a logged-in session. While booting we show a
// spinner; once unauthenticated we redirect to /masuk.
export function RequireAuth({ children }: { children: React.ReactNode }) {
  const { boot } = useApp();
  const loc = useLocation();
  if (boot === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner className="h-7 w-7 text-pitch" />
      </div>
    );
  }
  if (boot === "error") {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
        <IconPitch className="h-10 w-10 text-muted" />
        <p className="text-[15px] text-muted">
          Server tidak dapat dihubungi. Periksa apakah backend berjalan.
        </p>
        <Button onClick={() => location.reload()}>Muat ulang</Button>
      </div>
    );
  }
  if (boot === "unauthenticated" || !children) {
    return <Navigate to="/masuk" replace state={{ from: loc.pathname }} />;
  }
  return <>{children}</>;
}

// Public routes: allow logged-in users through but bounce to their home.
export function GuestOnly({ children }: { children: React.ReactNode }) {
  const { boot } = useApp();
  if (boot === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner className="h-7 w-7 text-pitch" />
      </div>
    );
  }
  if (boot === "ready") return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

// Protected shell: the AppShell (sidebar + topbar) wraps every authenticated
// page. Nested child routes render into the layout's <Outlet />.
export const PageRoutes = (
  <>
    <Route path="/" element={<Root />} />
    <Route path="/masuk" element={<GuestOnly><LoginPage /></GuestOnly>} />
    <Route path="/join" element={<JoinPage />} />
    <Route element={<RequireAuth><AppShell><Outlet /></AppShell></RequireAuth>}>
      <Route path="/dashboard" element={<DashboardPage />} />
      <Route path="/pustaka" element={<LibraryPage />} />
      <Route path="/anggota" element={<MembersPage />} />
      <Route path="/undang" element={<InvitationsPage />} />
      <Route path="/taktik/:tacticId" element={<TacticPage />} />
    </Route>
    <Route path="*" element={<NotFound />} />
  </>
);

function Root() {
  const { boot, hasTeam } = useApp();
  if (boot === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner className="h-7 w-7 text-pitch" />
      </div>
    );
  }
  if (boot === "unauthenticated") return <Navigate to="/masuk" replace />;
  return <Navigate to={hasTeam ? "/dashboard" : "/dashboard"} replace />;
}

function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center p-6 text-center">
      <IconPitch className="h-10 w-10 text-muted" />
      <h1 className="mt-3 text-[18px] font-semibold">Halaman tidak ditemukan</h1>
      <Button className="mt-4" onClick={() => (window.location.href = "/dashboard")}>
        Ke dashboard
      </Button>
    </div>
  );
}
