import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useApp } from "@/state/AppProvider";
import { Button, IconPlus, IconBook, Spinner } from "@/components/ui";
import { TacticThumb } from "@/components/Pitch";
import { Onboarding } from "@/pages/Onboarding";
import type { Tactic } from "@/types";
import { TacticCard } from "@/components/TacticCard";

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.round(diff / 60000);
  if (min < 1) return "baru saja";
  if (min < 60) return `${min} menit lalu`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr} jam lalu`;
  return `${Math.round(hr / 24)} hari lalu`;
}

export function DashboardPage() {
  const { currentTeam, isOwner, api, hasTeam } = useApp();
  const nav = useNavigate();
  const teamId = currentTeam?.team.id ?? "";

  const tactics = useQuery({
    queryKey: ["tactics", teamId, "dashboard"],
    queryFn: () =>
      api.listTactics(teamId, {
        status: isOwner ? undefined : "shared",
      }),
    enabled: !!teamId,
  });

  const members = useQuery({
    queryKey: ["members", teamId],
    queryFn: () => api.listMembers(teamId),
    enabled: isOwner && !!teamId,
  });

  const activity = useQuery({
    queryKey: ["activity", teamId],
    queryFn: () => api.listRecentComments(teamId, 5),
    enabled: !!teamId,
  });

  if (!hasTeam || !currentTeam) return <Onboarding />;

  const items = tactics.data?.items ?? [];
  const latest = items[0] ?? null; // already sorted newest-first
  const memberCount = members.data?.items.length ?? 0;
  const players = members.data?.items.filter((m) => m.role === "player").length ?? 0;
  const coaches = members.data?.items.filter((m) => m.role === "owner").length ?? 0;
  const newestActivity = activity.data?.[0] ?? null;

  const today = new Date().toLocaleDateString("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  return (
    <div className="mx-auto max-w-5xl p-4 lg:p-8">
      <div>
        <h1 className="text-[24px] font-bold text-text">Siap untuk rencana berikutnya?</h1>
        <p className="text-[14px] text-muted">
          {today} · {currentTeam.team.name}
        </p>
      </div>

      {/* Hero row: latest tactic (dark card) + team summary (light card) */}
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[1.6fr_1fr]">
        <HeroTacticCard
          tactic={latest}
          loading={tactics.isLoading}
          onContinue={() => latest && nav(`/taktik/${latest.id}`)}
          onCreate={() => nav("/pustaka?new=1")}
          isOwner={isOwner}
        />
        <TeamSummaryCard
          isOwner={isOwner}
          total={memberCount}
          players={players}
          coaches={coaches}
          loading={members.isLoading && isOwner}
          onInvite={() => nav("/undang")}
        />
      </div>

      {/* Tactic grid */}
      <section className="mt-6">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-[16px] font-semibold text-text">
            {items.length ? "Papan taktik tim" : "Belum ada taktik"}
          </h2>
          <Button variant="ghost" size="sm" onClick={() => nav("/pustaka")}>
            <IconBook className="h-4 w-4" /> Pustaka
          </Button>
        </div>

        {tactics.isLoading && (
          <div className="flex justify-center py-10">
            <Spinner className="h-6 w-6 text-pitch" />
          </div>
        )}

        {tactics.isError && (
          <p className="text-[14px] text-danger" role="alert">
            Gagal memuat taktik.{" "}
            <button onClick={() => void tactics.refetch()} className="underline">
              Coba lagi
            </button>
          </p>
        )}

        {!tactics.isLoading && items.length === 0 && (
          <div className="card flex flex-col items-center gap-3 p-8 text-center">
            <IconBook className="h-8 w-8 text-muted" />
            <p className="text-[15px] text-muted">
              {isOwner
                ? "Belum ada taktik di tim ini. Buat taktik pertama untuk mulai menyusun strategi."
                : "Belum ada taktik yang dibagikan pelatih. Tunggu instruksi, atau buka Pustaka."}
            </p>
            {isOwner && (
              <Button onClick={() => nav("/pustaka?new=1")}>
                <IconPlus className="h-5 w-5" /> Buat taktik pertama
              </Button>
            )}
          </div>
        )}

        {items.length > 0 && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((t) => (
              <TacticCard key={t.id} tactic={t} onOpen={() => nav(`/taktik/${t.id}`)} />
            ))}
          </div>
        )}
      </section>

      {/* Activity feed */}
      {newestActivity && (
        <section className="mt-6">
          <div className="card flex items-center justify-between gap-3 px-4 py-3">
            <span className="text-[14px] font-semibold text-text">Aktivitas terbaru</span>
            <span className="min-w-0 truncate text-[13px] text-muted">
              {newestActivity.comment.author.name} memberi komentar di “
              {newestActivity.tactic.title}” · {timeAgo(newestActivity.comment.created_at)}
            </span>
          </div>
        </section>
      )}
    </div>
  );
}

function HeroTacticCard({
  tactic,
  loading,
  onContinue,
  onCreate,
  isOwner,
}: {
  tactic: Tactic | null;
  loading: boolean;
  onContinue: () => void;
  onCreate: () => void;
  isOwner: boolean;
}) {
  return (
    <div className="flex min-h-[220px] items-center gap-6 rounded-[16px] bg-sidebar p-6 text-white">
      <div className="min-w-0 flex-1">
        <span className="inline-block rounded bg-accent px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-sidebar">
          Taktik terakhir
        </span>
        {loading && !tactic ? (
          <p className="mt-3 text-[15px] text-white/60">Memuat…</p>
        ) : tactic ? (
          <>
            <h3 className="mt-3 truncate text-[26px] font-bold leading-tight">{tactic.title}</h3>
            <p className="mt-1 text-[13px] text-white/60">
              {tactic.formation} · {tactic.status === "draft" ? "Draf" : "Dibagikan"}
            </p>
            <Button variant="secondary" className="mt-4" onClick={onContinue}>
              Lanjutkan taktik
            </Button>
          </>
        ) : (
          <>
            <p className="mt-3 text-[15px] text-white/60">Belum ada taktik.</p>
            {isOwner && (
              <Button variant="secondary" className="mt-4" onClick={onCreate}>
                <IconPlus className="h-4 w-4" /> Buat taktik
              </Button>
            )}
          </>
        )}
      </div>
      {tactic && <TacticThumb players={tactic.players} arrows={tactic.arrows} className="hidden h-[190px] w-[320px] shrink-0 sm:block" />}
    </div>
  );
}

function TeamSummaryCard({
  isOwner,
  total,
  players,
  coaches,
  loading,
  onInvite,
}: {
  isOwner: boolean;
  total: number;
  players: number;
  coaches: number;
  loading: boolean;
  onInvite: () => void;
}) {
  return (
    <div className="flex flex-col rounded-[16px] border border-line bg-surface p-6">
      <h3 className="text-[16px] font-semibold text-text">Tim dalam satu ruang</h3>
      <div className="mt-4">
        {loading ? (
          <div className="h-10 w-16 animate-pulse rounded bg-canvas" />
        ) : (
          <div className="flex items-end gap-2">
            <span className="text-[40px] font-bold leading-none text-text">{total}</span>
            <span className="text-[13px] text-muted">anggota tim</span>
          </div>
        )}
      </div>
      <p className="mt-2 text-[13px] text-muted">
        {coaches} pelatih · {players} pemain
      </p>
      {isOwner && (
        <Button variant="secondary" className="mt-4 w-full" onClick={onInvite}>
          Undang pemain
        </Button>
      )}
    </div>
  );
}
