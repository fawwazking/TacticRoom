import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useApp } from "@/state/AppProvider";
import { ApiRequestError, NetworkError } from "@/api/api-error";
import { TacticCard } from "@/components/TacticCard";
import { Button, IconPlus, IconBook, Spinner } from "@/components/ui";
import type { Formation, Phase } from "@/types";
import { FORMATIONS } from "@/lib/preset";

type Filter = "all" | "draft" | "shared";

export function LibraryPage() {
  const { currentTeam, isOwner, api } = useApp();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [showCreate, setShowCreate] = useState(params.get("new") === "1");
  const teamId = currentTeam?.team.id ?? "";

  useEffect(() => {
    if (params.get("new") === "1") {
      setShowCreate(true);
      setParams({}, { replace: true });
    }
  }, [params, setParams]);

  const list = useQuery({
    queryKey: ["tactics", teamId, q, filter],
    queryFn: () =>
      api.listTactics(teamId, {
        limit: 50,
        q: q.trim() || undefined,
        status: filter === "all" ? undefined : (filter as "draft" | "shared"),
      }),
    enabled: !!teamId,
  });

  if (!currentTeam) return <div className="p-8 text-muted">Pilih tim dulu.</div>;

  // Players never see drafts; the filter is hidden.
  const visibleFilters: Filter[] = isOwner ? ["all", "draft", "shared"] : ["all", "shared"];

  return (
    <div className="mx-auto max-w-5xl p-4 lg:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[24px] font-semibold">Pustaka taktik</h1>
        {isOwner && (
          <Button onClick={() => setShowCreate(true)} icon={<IconPlus className="h-5 w-5" />}>
            Buat taktik
          </Button>
        )}
      </div>

      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <input
          className="input sm:max-w-xs"
          placeholder="Cari judul taktik…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Cari taktik"
        />
        <div className="flex gap-2" role="tablist" aria-label="Filter status">
          {visibleFilters.map((f) => (
            <button
              key={f}
              role="tab"
              aria-selected={filter === f}
              onClick={() => setFilter(f)}
              className={`rounded-full px-3 py-1.5 text-[13px] font-medium transition-colors ${
                filter === f
                  ? "bg-pitch text-white"
                  : "bg-surface text-muted hover:bg-canvas"
              }`}
            >
              {f === "all" ? "Semua" : f === "draft" ? "Draf" : "Dibagikan"}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-5">
        {list.isLoading && (
          <div className="flex justify-center py-12">
            <Spinner className="h-6 w-6 text-pitch" />
          </div>
        )}

        {list.isError && (
          <p className="text-[14px] text-danger" role="alert">
            Gagal memuat pustaka.{" "}
            <button onClick={() => void list.refetch()} className="underline">
              Coba lagi
            </button>
          </p>
        )}

        {list.data && list.data.items.length === 0 && !list.isLoading && (
          <div className="card flex flex-col items-center gap-3 p-10 text-center">
            <IconBook className="h-8 w-8 text-muted" />
            <p className="text-[15px] text-muted">
              {q
                ? `Tidak ada taktik untuk “${q}”.`
                : isOwner
                  ? "Belum ada taktik di tim ini."
                  : "Belum ada taktik yang dibagikan."}
            </p>
            {isOwner && (
              <Button onClick={() => setShowCreate(true)}>
                <IconPlus className="h-5 w-5" /> Buat taktik
              </Button>
            )}
          </div>
        )}

        {list.data && list.data.items.length > 0 && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {list.data.items.map((t) => (
              <TacticCard key={t.id} tactic={t} onOpen={() => nav(`/taktik/${t.id}`)} />
            ))}
          </div>
        )}
      </div>

      {showCreate && isOwner && (
        <CreateTacticDialog
          teamId={teamId}
          onClose={() => setShowCreate(false)}
          onCreated={(id) => {
            setShowCreate(false);
            nav(`/taktik/${id}`);
          }}
        />
      )}
    </div>
  );
}

function CreateTacticDialog({
  teamId,
  onClose,
  onCreated,
}: {
  teamId: string;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const { api } = useApp();
  const qc = useQueryClient();
  const [title, setTitle] = useState("");
  const [formation, setFormation] = useState<Formation>("4-3-3");
  const [phase, setPhase] = useState<Phase>("attacking");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErr, setFieldErr] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: async () => {
      const res = await api.createTactic(teamId, {
        title: title.trim(),
        formation,
        phase,
        client_mutation_id: crypto.randomUUID(),
      });
      return res;
    },
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["tactics", teamId] });
      onCreated(res.tactic.id);
    },
  });

  async function submit() {
    const t = title.trim();
    if (t.length < 2 || t.length > 120) {
      setFieldErr("Judul 2–120 karakter.");
      return;
    }
    setBusy(true);
    setError(null);
    setFieldErr(null);
    create.mutate();
    // close busy on settle via observer
  }

  useEffect(() => {
    if (create.isSuccess || create.isError) {
      if (create.isError) {
        const e = create.error;
        if (e instanceof ApiRequestError && e.fields?.length) {
          setFieldErr(e.fields[0].message);
        } else if (e instanceof NetworkError) {
          setError("Tidak dapat terhubung ke server.");
        } else {
          setError("Gagal membuat taktik.");
        }
        setBusy(false);
      }
    }
  }, [create.isSuccess, create.isError, create.error]);

  const PHASES: { v: Phase; l: string }[] = [
    { v: "attacking", l: "Menyerang" },
    { v: "defending", l: "Bertahan" },
    { v: "transition", l: "Transisi" },
    { v: "set_piece", l: "Bola mati" },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="presentation"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-tactic-title"
        className="card w-full max-w-md p-5"
      >
        <h2 id="create-tactic-title" className="text-[18px] font-semibold">
          Buat taktik baru
        </h2>
        <p className="mt-1 text-[13px] text-muted">
          11 pemain dibuat otomatis mengikuti formasi. Kamu bisa menyusunnya
          setelah ini.
        </p>

        <div className="mt-4 space-y-3">
          <div>
            <label className="label" htmlFor="tt-title">
              Judul
            </label>
            <input
              id="tt-title"
              className="input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="cth. Build up dari belakang"
              autoFocus
              maxLength={120}
            />
            {fieldErr && (
              <p className="field-error" role="alert">
                {fieldErr}
              </p>
            )}
          </div>

          <div>
            <span className="label">Formasi</span>
            <div className="flex gap-2">
              {FORMATIONS.map((f) => (
                <button
                  key={f}
                  onClick={() => setFormation(f)}
                  className={`flex-1 rounded-[10px] border py-2.5 text-[14px] font-medium ${
                    formation === f
                      ? "border-pitch bg-pitch text-white"
                      : "border-line bg-surface text-text hover:bg-canvas"
                  }`}
                  aria-pressed={formation === f}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="label">Fase permainan</span>
            <div className="grid grid-cols-2 gap-2">
              {PHASES.map((p) => (
                <button
                  key={p.v}
                  onClick={() => setPhase(p.v)}
                  className={`rounded-[10px] border py-2 text-[13px] font-medium ${
                    phase === p.v
                      ? "border-pitch bg-pitch text-white"
                      : "border-line bg-surface text-text hover:bg-canvas"
                  }`}
                  aria-pressed={phase === p.v}
                >
                  {p.l}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <p className="text-[14px] text-danger" role="alert">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={onClose}>
              Batal
            </Button>
            <Button onClick={submit} loading={busy || create.isPending}>
              Buat taktik
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
