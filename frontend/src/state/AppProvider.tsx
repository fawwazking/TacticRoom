import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { TacticApi } from "@/api/http-api";
import { ApiRequestError, NetworkError } from "@/api/api-error";
import { isMock } from "@/api/provider";
import type { Session, TeamMembership, User } from "@/types";

type BootState = "loading" | "ready" | "error" | "unauthenticated";

interface AppCtx {
  api: TacticApi;
  session: Session | null;
  user: User | null;
  teams: TeamMembership[];
  boot: BootState;
  currentTeam: TeamMembership | null;
  setCurrentTeam: (id: string | null) => void;
  isOwner: boolean;
  isPlayer: boolean;
  refreshTeams: () => Promise<void>;
  login: (email: string, password: string) => Promise<Session>;
  register: (name: string, email: string, password: string) => Promise<Session>;
  logout: () => Promise<void>;
  hasTeam: boolean;
}

const Ctx = createContext<AppCtx | null>(null);

export function AppProvider({
  api,
  children,
}: {
  api: TacticApi;
  children: ReactNode;
}) {
  const [session, setSession] = useState<Session | null>(null);
  const [teams, setTeams] = useState<TeamMembership[]>([]);
  const [boot, setBoot] = useState<BootState>("loading");
  const [currentTeamId, setCurrentTeamId] = useState<string | null>(null);

  const refreshTeams = useCallback(async () => {
    try {
      const page = await api.listTeams();
      setTeams(page.items);
    } catch {
      // ignore: will be retried on next boot
    }
  }, [api]);

  const applySession = useCallback(
    async (s: Session) => {
      setSession(s);
      const page = await api.listTeams();
      setTeams(page.items);
      setCurrentTeamId((prev) => {
        const id = prev && page.items.some((t) => t.team.id === prev) ? prev : null;
        return id ?? page.items[0]?.team.id ?? null;
      });
      setBoot("ready");
    },
    [api],
  );

  // Boot: get an anonymous CSRF, then restore the session via /auth/me.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        await api.csrf();
        const me = await api.me();
        if (!alive) return;
        await applySession(me);
      } catch (e) {
        if (!alive) return;
        if (
          e instanceof ApiRequestError &&
          (e.code === "unauthenticated" || e.status === 401)
        ) {
          setBoot("unauthenticated");
        } else if (e instanceof NetworkError && !isMock) {
          setBoot("error");
        } else {
          setBoot("unauthenticated");
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [api, applySession]);

  const login = useCallback(
    async (email: string, password: string) => {
      const s = await api.login({ email, password });
      await applySession(s);
      return s;
    },
    [api, applySession],
  );

  const register = useCallback(
    async (name: string, email: string, password: string) => {
      const s = await api.register({ name, email, password });
      await applySession(s);
      return s;
    },
    [api, applySession],
  );

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // still clear local state
    }
    setSession(null);
    setTeams([]);
    setCurrentTeamId(null);
    setBoot("unauthenticated");
  }, [api]);

  const currentTeam = useMemo(
    () => teams.find((t) => t.team.id === currentTeamId) ?? null,
    [teams, currentTeamId],
  );
  const myRole = currentTeam?.membership.role;
  const ctx: AppCtx = {
    api,
    session,
    user: session?.user ?? null,
    teams,
    boot,
    currentTeam,
    setCurrentTeam: setCurrentTeamId,
    isOwner: myRole === "owner",
    isPlayer: myRole === "player",
    refreshTeams,
    login,
    register,
    logout,
    hasTeam: teams.length > 0,
  };
  return <Ctx.Provider value={ctx}>{children}</Ctx.Provider>;
}

export function useApp(): AppCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp must be used inside AppProvider");
  return v;
}
