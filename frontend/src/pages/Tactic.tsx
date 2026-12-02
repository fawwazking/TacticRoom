import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useApp } from "@/state/AppProvider";
import { useTacticEdit } from "@/state/editTactic";
import { useTacticStream } from "@/state/useTacticStream";
import { Pitch } from "@/components/Pitch";
import {
  Button,
  StatusBadge,
  IconBack,
  IconUndo,
  IconUsers,
  Textarea,
  Spinner,
  IconPlus,
} from "@/components/ui";
import { ApiRequestError } from "@/api/api-error";
import type { Comment, Phase, Formation, Tactic, PlayerMarker } from "@/types";
import { FORMATIONS, MAX_COMMENT } from "@/lib/preset";

// motion-spec.json timing rules (ms). selection/formation/viewerUpdate drive
// CSS transitions; data updates never wait for them (spec rule 4).
const T_SELECTION = 120;
const T_FORMATION = 500;
const T_SAVE = 650;
const T_FLASH = 1800;

const PHASES: { v: Phase; l: string }[] = [
  { v: "attacking", l: "Menyerang" },
  { v: "defending", l: "Bertahan" },
  { v: "transition", l: "Transisi" },
  { v: "set_piece", l: "Bola mati" },
];

export function TacticPage() {
  const { tacticId } = useParams();
  const { api, isOwner, currentTeam, logout } = useApp();
  const nav = useNavigate();
  const edit = useTacticEdit(tacticId ?? "", api);
  const [tool, setTool] = useState<"select" | "arrow">("select");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<"tactic" | "player">("tactic");
  const [shareOpen, setShareOpen] = useState(false);
  const [confirmFormation, setConfirmFormation] = useState<Formation | null>(null);
  const [saveFlash, setSaveFlash] = useState(false);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [flash, setFlash] = useState<{ id: string | null; label?: string }>({ id: null });
  const teamId = edit.baseline?.team_id ?? currentTeam?.team.id ?? "";

  const stream = useTacticStream({
    teamId,
    tacticId: tacticId ?? "",
    enabled: !!tacticId && !!teamId,
    isOwner,
    onRevoked: () => {
      logout();
      nav("/masuk", { replace: true });
    },
    onMoveFlash: (id) => {
      if (id) {
        setFlash({ id, label: "bergerak" });
        if (flashTimer.current) clearTimeout(flashTimer.current);
        flashTimer.current = setTimeout(() => {
          setFlash({ id: null });
        }, T_FLASH);
      }
    },
  });

  // Save-state flash feedback (T_SAVE ms) when a save acknowledges.
  const prevSaveState = useRef(edit.saveState);
  useEffect(() => {
    if (prevSaveState.current === "saving" && edit.saveState === "saved") {
      setSaveFlash(true);
      const t = setTimeout(() => setSaveFlash(false), T_SAVE);
      prevSaveState.current = edit.saveState;
      return () => clearTimeout(t);
    }
    prevSaveState.current = edit.saveState;
  }, [edit.saveState]);

  const loadedTactic = useMemo<Tactic | null>(() => {
    if (isOwner) return edit.baseline ?? stream.tactic ?? edit.query.data ?? null;
    return stream.tactic ?? edit.query.data ?? null;
  }, [isOwner, edit.baseline, edit.query.data, stream.tactic]);

  if (edit.query.isLoading && !loadedTactic) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center" role="status" aria-label="Memuat taktik">
        <Spinner className="h-7 w-7 text-pitch" />
      </div>
    );
  }

  if (edit.query.isError || !loadedTactic) {
    const e = edit.query.error as ApiRequestError | undefined;
    return (
      <div className="mx-auto flex min-h-[50vh] max-w-md flex-col items-center justify-center p-6 text-center" role="alert">
        <IconBack className="h-8 w-8 text-muted" />
        <h1 className="mt-2 text-[18px] font-semibold">
          {e?.code === "version_conflict"
            ? "Konflik versi"
            : e?.status === 404
              ? "Taktik tidak ditemukan"
              : e?.status === 401
                ? "Sesi berakhir"
                : "Tidak dapat membuka taktik"}
        </h1>
        <p className="mt-1 text-[14px] text-muted">
          {e?.message ?? "Pastikan kamu punya akses ke tim ini."}
        </p>
        <div className="mt-4 flex gap-2">
          {e?.isUnauthorized && (
            <Button onClick={() => nav("/masuk")}>Masuk ulang</Button>
          )}
          <Button variant="secondary" onClick={() => nav("/pustaka")}>
            Kembali ke pustaka
          </Button>
        </div>
      </div>
    );
  }

  const view = loadedTactic;
  const selected = view.players.find((p) => p.marker_id === selectedId) ?? null;
  const editing = edit.saveState === "unsaved" || edit.saveState === "saving";
  const offline = stream.status === "disconnected" || stream.status === "connecting";
  const editBlocked = isOwner && offline && editing;

  function selectPlayer(id: string) {
    setSelectedId(id);
    setTab("player");
  }

  function pickFormation(next: Formation) {
    if (next === view.formation) return;
    const positionsChanged = !sameFormation(view.formation, next);
    const hasDirty = edit.state.dirty.size > 0;
    if (positionsChanged && hasDirty) setConfirmFormation(next);
    else commitFormation(next);
  }
  function commitFormation(next: Formation) {
    edit.setFormation(next);
    setConfirmFormation(null);
  }

  const wsBadge =
    stream.status === "live" ? "Terhubung" : stream.status === "connecting" ? "Menyambung…" : "Terputus";
  const saveLabel =
    edit.saveState === "saved"
      ? "Semua perubahan tersimpan"
      : edit.saveState === "saving"
        ? "Menyimpan…"
        : edit.saveState === "failed"
          ? "Gagal — coba lagi"
          : "Belum tersimpan";

  return (
    <div className="flex min-h-[calc(100vh-56px)] flex-col">
      {/* Header */}
      <header className="flex flex-wrap items-center gap-3 border-b border-line bg-surface px-4 py-3 lg:px-6">
        <Link to="/pustaka" className="btn-ghost btn-sm" aria-label="Kembali ke pustaka">
          <IconBack className="h-4 w-4" />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[20px] font-bold leading-tight text-text lg:text-[24px]">
            {view.title}
          </h1>
          <p className="truncate text-[12px] text-muted">
            {currentTeam?.team.name} / Papan taktik
          </p>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge status={view.status} extra={isOwner ? undefined : "Hanya lihat"} />
          {isOwner && (
            <span
              className={`rounded-full px-2 py-0.5 text-[12px] font-medium ${
                saveFlash
                  ? "bg-success/15 text-success"
                  : edit.saveState === "saving"
                    ? "bg-warning/15 text-warning"
                    : edit.saveState === "failed"
                      ? "bg-danger/15 text-danger"
                      : "bg-canvas text-muted"
              }`}
              role="status"
            >
              {saveLabel}
            </span>
          )}
        </div>
        {isOwner && (
          <div className="flex items-center gap-2">
            <Button size="sm" variant="secondary" onClick={edit.undo} aria-label="Urungkan perubahan">
              <IconUndo className="h-4 w-4" />
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setShareOpen(true)} disabled={view.status === "shared" || edit.isSaving || edit.conflict}>
              {view.status === "shared" ? "Dibagikan" : "Bagikan"}
            </Button>
            <Button size="sm" onClick={edit.save} disabled={!edit.canSave || edit.isSaving || edit.conflict}>
              Simpan
            </Button>
          </div>
        )}
      </header>

      {/* 3-column body: roster | pitch | panel */}
      <div className="flex flex-1 flex-col lg:flex-row">
        {isOwner && (
          <Roster
            players={view.players}
            formation={view.formation}
            selectedId={selectedId}
            onSelect={selectPlayer}
          />
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface px-4 py-2.5">
            {isOwner && (
              <>
                <ToolButton active={tool === "select"} onClick={() => setTool("select")}>
                  Pilih
                </ToolButton>
                <ToolButton
                  active={tool === "arrow"}
                  onClick={() => setTool(tool === "arrow" ? "select" : "arrow")}
                >
                  <IconPlus className="h-4 w-4" /> Panah
                </ToolButton>
                <ToolButton onClick={edit.undo} aria-label="Urungkan">
                  <IconUndo className="h-4 w-4" />
                </ToolButton>
                <div className="hidden items-center gap-1 sm:flex">
                  {FORMATIONS.map((f) => (
                    <button
                      key={f}
                      onClick={() => pickFormation(f)}
                      aria-pressed={view.formation === f}
                      className={`rounded-[8px] px-2 py-1 text-[12px] font-medium transition-colors ${
                        view.formation === f ? "bg-pitch text-white" : "text-muted hover:bg-canvas"
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </>
            )}
            {!isOwner && (
              <span className="rounded-full bg-canvas px-2.5 py-1 text-[12px] font-medium text-muted">
                Lihat saja
              </span>
            )}
            <span className="ml-auto inline-flex items-center gap-1.5 text-[12px] text-muted">
              <span
                className={`h-2 w-2 rounded-full ${
                  stream.status === "live" ? "bg-success" : "bg-warning"
                }`}
                aria-hidden
              />
              {wsBadge}
            </span>
          </div>

          {/* Phase + pitch */}
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-4 lg:p-6">
            <div className="flex items-center gap-2 text-[13px] text-muted">
              <span className="rounded-full bg-accent/40 px-3 py-1 font-medium text-sidebar">
                {PHASES.find((p) => p.v === view.phase)?.l ?? "Menyerang"}
              </span>
              <span>Bangun rencana dengan ruang yang jelas.</span>
            </div>
            <div className="aspect-[5/3] w-full max-w-[808px]">
              <Pitch
                players={view.players}
                arrows={view.arrows}
                selectedId={selectedId}
                interactive={isOwner}
                editingArrow={isOwner && tool === "arrow"}
                onEditingArrowChange={() => setTool("select")}
                onCommitArrow={(a) => {
                  edit.addArrow(a);
                  setTool("select");
                }}
                onArrowRemove={isOwner ? edit.removeArrow : undefined}
                flashId={flash.id}
                transitionMs={T_SELECTION}
                formationMs={T_FORMATION}
                handlers={
                  isOwner
                    ? {
                        onSelect: selectPlayer,
                        onDragChange: (id, x, y) => edit.movePlayer(id, x, y),
                        onDragEnd: () => edit.endMove(),
                      }
                    : undefined
                }
              />
            </div>
            {/* help + save status */}
            <div className="flex w-full max-w-[808px] items-center justify-between text-[12px] text-muted">
              <span>
                {isOwner
                  ? "Klik untuk memilih · Seret untuk memindahkan · X/Y untuk posisi presisi"
                  : "Perubahan posisi otomatis muncul di sini."}
              </span>
              {isOwner && (
                <span role="status" className="inline-flex items-center gap-1">
                  {saveFlash && <span className="text-success">✓</span>} {saveLabel} ·
                  Versi {view.version}
                </span>
              )}
            </div>
          </div>

          {/* conflict / offline banners */}
          {edit.conflict && (
            <div className="border-t border-danger/30 bg-danger/10 px-4 py-3 text-[14px]">
              <p className="font-medium text-danger">
                Versi server lebih baru. Perubahan lokalmu tetap aman.
              </p>
              <div className="mt-2 flex gap-2">
                <Button size="sm" onClick={edit.rebase}>
                  Muat versi terbaru
                </Button>
                <Button variant="secondary" size="sm" onClick={() => nav("/pustaka")}>
                  Simpan catatan lokal
                </Button>
              </div>
            </div>
          )}
          {editBlocked && !edit.conflict && (
            <div className="border-t border-warning/30 bg-warning/10 px-4 py-2 text-[13px] text-[#8a6d1a]">
              Terputus — perubahan lokal tetap terjaga, pengiriman dijeda. Tunggu koneksi pulih
              untuk menyimpan.
            </div>
          )}
          {isOwner && stream.status === "disconnected" && !editing && (
            <div className="border-t border-line bg-surface px-4 py-2 text-[13px] text-muted">
              Terputus — memuat ulang untuk menyambung.{" "}
              <button onClick={() => void edit.refetch()} className="underline">
                Sambungkan lagi
              </button>
            </div>
          )}
        </div>

        {/* Right panel (owner): Taktik / Pemain tabs */}
        {isOwner && (
          <aside className="w-full shrink-0 border-t border-line bg-surface lg:w-[340px] lg:border-l lg:border-t-0">
            <div className="flex gap-1 p-2" role="tablist" aria-label="Panel editor">
              {(["tactic", "player"] as const).map((t) => (
                <button
                  key={t}
                  role="tab"
                  aria-selected={tab === t}
                  onClick={() => setTab(t)}
                  className={`flex-1 rounded-[10px] py-2 text-[14px] font-medium transition-colors ${
                    tab === t ? "bg-pitch text-white" : "text-muted hover:bg-canvas"
                  }`}
                >
                  {t === "tactic" ? "Taktik" : "Pemain"}
                </button>
              ))}
            </div>
            <div className="px-4 pb-4">
              {tab === "tactic" ? (
                <TacticPanel tactic={view} setMetadata={edit.setMetadata} setPhase={edit.setPhase} />
              ) : selected ? (
                <PlayerPanel
                  player={selected}
                  onMove={(dx, dy) =>
                    edit.movePlayer(selected.marker_id, clamp(selected.x + dx), clamp(selected.y + dy))
                  }
                  onCommitX={(x) => edit.movePlayer(selected.marker_id, x, selected.y)}
                  onCommitY={(y) => edit.movePlayer(selected.marker_id, selected.x, y)}
                  endGesture={edit.endMove}
                />
              ) : (
                <div className="rounded-[12px] bg-canvas p-4 text-[14px] text-muted">
                  <p className="font-medium text-text">Atur pemain di lapangan</p>
                  <p className="mt-1 text-[13px]">
                    Pilih pemain dari roster atau lapangan untuk membuka pengaturan posisi.
                  </p>
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* viewer: discussion under the pitch */}
      {!isOwner && (
        <div className="border-t border-line bg-surface">
          <Discussion tacticId={view.id} />
        </div>
      )}

      {shareOpen && (
        <ShareDialog tactic={view} api={api} baseVersion={view.version} onClose={() => setShareOpen(false)} />
      )}
      {confirmFormation && (
        <ConfirmFormation
          next={confirmFormation}
          onConfirm={() => commitFormation(confirmFormation)}
          onCancel={() => setConfirmFormation(null)}
        />
      )}
    </div>
  );
}

// ---------- Left roster ----------
function Roster({
  players,
  formation,
  selectedId,
  onSelect,
}: {
  players: PlayerMarker[];
  formation: Formation;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <aside className="w-full shrink-0 border-b border-line bg-canvas lg:w-[280px] lg:border-b-0 lg:border-r">
      <div className="p-4">
        <h2 className="text-[15px] font-semibold text-text">Susunan pemain</h2>
        <p className="text-[12px] text-muted">
          {players.length} pemain · {formation}
        </p>
        <ul className="mt-3 grid grid-cols-1 gap-1" style={{ transition: `opacity ${T_SELECTION}ms` }}>
          {players.map((p) => (
            <li key={p.marker_id}>
              <button
                onClick={() => onSelect(p.marker_id)}
                aria-pressed={selectedId === p.marker_id}
                className={`flex w-full items-center gap-3 rounded-[10px] px-3 py-2 text-left transition-colors ${
                  selectedId === p.marker_id ? "bg-surface ring-1 ring-pitch" : "hover:bg-surface"
                }`}
              >
                <span
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-[13px] font-bold text-sidebar"
                  style={{ transition: `transform ${T_SELECTION}ms` }}
                >
                  {p.shirt_number}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[14px] font-medium text-text">
                    {p.label}
                  </span>
                  <span className="block text-[12px] text-muted">
                    {p.shirt_number === 1 ? "Penjaga gawang" : "Pemain"}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-[12px] text-muted">
          Klik pemain untuk melihat detail dan mengatur posisi.
        </p>
      </div>
    </aside>
  );
}

function ToolButton({
  active,
  children,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button
      {...rest}
      className={`btn-ghost btn-sm ${active ? "ring-1 ring-pitch" : ""}`}
      aria-pressed={active}
    >
      {children}
    </button>
  );
}

function TacticPanel({
  tactic,
  setMetadata,
  setPhase,
}: {
  tactic: Tactic;
  setMetadata: (f: "title" | "instructions", v: string) => void;
  setPhase: (p: Phase) => void;
}) {
  return (
    <div className="space-y-4">
      <div>
        <label className="label" htmlFor="tactic-title">
          Judul taktik
        </label>
        <input
          id="tactic-title"
          className="input"
          value={tactic.title}
          onChange={(e) => setMetadata("title", e.target.value)}
          maxLength={120}
        />
      </div>
      <div>
        <span className="label">Fase permainan</span>
        <div className="grid grid-cols-2 gap-2">
          {PHASES.map((p) => (
            <button
              key={p.v}
              onClick={() => setPhase(p.v)}
              aria-pressed={tactic.phase === p.v}
              className={`rounded-[10px] border py-2 text-[13px] font-medium transition-colors ${
                tactic.phase === p.v
                  ? "border-pitch bg-pitch text-white"
                  : "border-line bg-surface text-text hover:bg-canvas"
              }`}
            >
              {p.l}
            </button>
          ))}
        </div>
      </div>
      <div>
        <label className="label" htmlFor="tactic-inst">
          Instruksi tim
        </label>
        <Textarea
          id="tactic-inst"
          value={tactic.instructions}
          max={5000}
          onValueChange={(v) => setMetadata("instructions", v)}
          placeholder="Catatan instruksi untuk tim…"
        />
      </div>
    </div>
  );
}

function PlayerPanel({
  player,
  onMove,
  onCommitX,
  onCommitY,
  endGesture,
}: {
  player: PlayerMarker;
  onMove: (dx: number, dy: number) => void;
  onCommitX: (x: number) => void;
  onCommitY: (y: number) => void;
  endGesture: () => void;
}) {
  const [xText, setXText] = useState(String(player.x));
  const [yText, setYText] = useState(String(player.y));
  useEffect(() => {
    setXText(String(player.x));
    setYText(String(player.y));
  }, [player.x, player.y, player.marker_id]);

  function commit(v: string, fn: (n: number) => void) {
    const n = parseFloat(v);
    if (Number.isNaN(n)) return;
    fn(clamp(n));
    endGesture();
  }

  const ARROW_BTNS = [
    { dx: 0, dy: -1, label: "↑", aria: "Geser atas" },
    { dx: -1, dy: 0, label: "←", aria: "Geser kiri" },
    { dx: 1, dy: 0, label: "→", aria: "Geser kanan" },
    { dx: 0, dy: 1, label: "↓", aria: "Geser bawah" },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-accent text-[15px] font-bold text-sidebar">
          {player.shirt_number}
        </span>
        <div>
          <p className="text-[15px] font-medium text-text">{player.label}</p>
          <p className="text-[12px] text-muted">Penanda #{player.shirt_number}</p>
        </div>
      </div>

      <div>
        <span className="label">Posisi (X–Y, 0–100)</span>
        <div className="grid grid-cols-2 gap-2">
          <CoordInput label="X" value={xText} onChange={setXText} onCommit={(v) => commit(v, onCommitX)} />
          <CoordInput label="Y" value={yText} onChange={setYText} onCommit={(v) => commit(v, onCommitY)} />
        </div>
      </div>

      <div>
        <span className="label">Tombol arah</span>
        <div className="grid grid-cols-3 gap-1.5" style={{ width: 132 }}>
          <span />
          <DirBtn btn={ARROW_BTNS[0]} onClick={onMove} endGesture={endGesture} />
          <span />
          <DirBtn btn={ARROW_BTNS[1]} onClick={onMove} endGesture={endGesture} />
          <DirBtn btn={ARROW_BTNS[3]} onClick={onMove} endGesture={endGesture} />
          <DirBtn btn={ARROW_BTNS[2]} onClick={onMove} endGesture={endGesture} />
        </div>
      </div>
    </div>
  );
}

type ArrowBtn = { dx: number; dy: number; label: string; aria: string };
function DirBtn({
  btn,
  onClick,
  endGesture,
}: {
  btn: ArrowBtn;
  onClick: (dx: number, dy: number) => void;
  endGesture: () => void;
}) {
  return (
    <button
      aria-label={btn.aria}
      onClick={() => {
        onClick(btn.dx, btn.dy);
        endGesture();
      }}
      className="flex h-11 items-center justify-center rounded-[10px] border border-line bg-surface text-[18px] text-text hover:bg-canvas"
    >
      {btn.label}
    </button>
  );
}

function CoordInput({
  label,
  value,
  onChange,
  onCommit,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  onCommit: (v: string) => void;
}) {
  return (
    <div>
      <label className="label">{label}</label>
      <input
        type="number"
        inputMode="decimal"
        min={0}
        max={100}
        step={0.1}
        className="input h-10 text-[14px]"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={(e) => onCommit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        }}
        aria-label={`Koordinat ${label}`}
      />
    </div>
  );
}

function ConfirmFormation({
  next,
  onConfirm,
  onCancel,
}: {
  next: Formation;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="presentation"
      onMouseDown={(e) => e.target === e.currentTarget && onCancel()}
    >
      <div role="dialog" aria-modal="true" aria-labelledby="cf-title" className="card w-full max-w-sm p-5">
        <h2 id="cf-title" className="text-[17px] font-semibold">
          Ganti formasi ke {next}?
        </h2>
        <p className="mt-2 text-[14px] text-muted">
          Posisi 11 pemain akan mengikuti preset {next}. Judul, instruksi, dan nomor pemain
          tetap dipertahankan.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={onCancel}>
            Batal
          </Button>
          <Button onClick={onConfirm}>Ganti formasi</Button>
        </div>
      </div>
    </div>
  );
}

function ShareDialog({
  tactic,
  api,
  baseVersion,
  onClose,
}: {
  tactic: Tactic;
  api: ReturnType<typeof useApp>["api"];
  baseVersion: number;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function share() {
    setBusy(true);
    setError(null);
    try {
      await api.shareTactic(tactic.id, {
        base_version: baseVersion,
        client_mutation_id: crypto.randomUUID(),
      });
      setDone(true);
    } catch (e) {
      if (e instanceof ApiRequestError) setError(e.message);
      else setError("Gagal membagikan. Coba lagi.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="presentation"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div role="dialog" aria-modal="true" aria-labelledby="share-title" className="card w-full max-w-sm p-5">
        <h2 id="share-title" className="text-[17px] font-semibold">
          Bagikan “{tactic.title}”
        </h2>
        <p className="mt-2 text-[14px] text-muted">
          Anggota tim (pelatih &amp; pemain) akan dapat melihat taktik dan berkomentar.
          Berbagi tidak membuat taktik menjadi publik.
        </p>
        {error && <p className="mt-2 text-[14px] text-danger">{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Tutup
          </Button>
          {done ? (
            <Button onClick={onClose}>Selesai</Button>
          ) : (
            <Button onClick={share} loading={busy}>
              Bagikan
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

function Discussion({ tacticId }: { tacticId: string }) {
  const { api, user } = useApp();
  const qc = useQueryClient();
  const [draft, setDraft] = useState("");
  const [clientReqId] = useState(() => crypto.randomUUID());
  const [pending, setPending] = useState<
    { key: string; body: string; status: "sending" | "failed" } | null
  >(null);
  const list = useQuery({
    queryKey: ["comments", tacticId],
    queryFn: () => api.listComments(tacticId),
  });

  async function send() {
    const body = draft.trim();
    if (!body) return;
    setPending({ key: clientReqId, body, status: "sending" });
    try {
      await api.createComment(tacticId, { body, client_request_id: clientReqId });
      await qc.invalidateQueries({ queryKey: ["comments", tacticId] });
      setDraft("");
      setPending(null);
    } catch {
      setPending({ key: clientReqId, body, status: "failed" });
    }
  }
  async function retry() {
    if (!pending) return;
    setPending({ ...pending, status: "sending" });
    try {
      await api.createComment(tacticId, {
        body: pending.body,
        client_request_id: clientReqId,
      });
      await qc.invalidateQueries({ queryKey: ["comments", tacticId] });
      setDraft("");
      setPending(null);
    } catch {
      setPending({ ...pending, status: "failed" });
    }
  }
  const comments = [...(list.data?.items ?? [])].reverse();

  return (
    <div className="p-4">
      <div className="mb-3 flex items-center gap-2">
        <IconUsers className="h-5 w-5 text-muted" />
        <h2 className="text-[15px] font-semibold">Diskusi</h2>
        <span className="text-[12px] text-muted">{comments.length} komentar</span>
      </div>

      <ul className="max-h-[40vh] space-y-3 overflow-y-auto pr-1">
        {comments.map((c) => {
          const own = user?.id === c.author.id;
          return (
            <CommentRow
              key={c.id}
              comment={c}
              canDelete={own}
              isOwn={own}
              onDelete={async () => {
                await api.deleteComment(tacticId, c.id);
                await qc.invalidateQueries({ queryKey: ["comments", tacticId] });
              }}
            />
          );
        })}
        {pending && (
          <li>
            <div className="rounded-[12px] bg-canvas p-3">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-medium text-muted">Kamu</span>
                {pending.status === "sending" ? (
                  <Spinner className="h-3.5 w-3.5" />
                ) : (
                  <button onClick={retry} className="text-[12px] text-danger underline">
                    Gagal · Coba lagi
                  </button>
                )}
              </div>
              <p className="mt-1 text-[14px]">{pending.body}</p>
            </div>
          </li>
        )}
        {comments.length === 0 && !pending && (
          <p className="text-[13px] text-muted">Belum ada komentar.</p>
        )}
      </ul>

      <div className="mt-3">
        <Textarea
          value={draft}
          max={MAX_COMMENT}
          onValueChange={setDraft}
          placeholder="Kirim komentar…"
          aria-label="Ketik komentar"
        />
        <div className="mt-2 flex items-center justify-between">
          <span className="text-[12px] text-muted">
            {draft.trim() ? `${draft.trim().length}/${MAX_COMMENT}` : " "}
          </span>
          <Button size="sm" onClick={send} disabled={!draft.trim() || pending?.status === "sending"}>
            Kirim
          </Button>
        </div>
      </div>
    </div>
  );
}

function CommentRow({
  comment,
  canDelete,
  isOwn,
  onDelete,
}: {
  comment: Comment;
  canDelete: boolean;
  isOwn: boolean;
  onDelete: () => void;
}) {
  return (
    <li>
      <div className="rounded-[12px] bg-canvas p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[13px] font-medium">
            {comment.author.name}
            {isOwn && <span className="ml-1 text-[11px] font-normal text-muted">(kamu)</span>}
          </span>
          <span className="text-[11px] text-muted">
            {new Date(comment.created_at).toLocaleString("id-ID", {
              day: "2-digit",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </span>
        </div>
        <p className="mt-1 whitespace-pre-wrap text-[14px]">{comment.body}</p>
        {canDelete && (
          <button onClick={onDelete} className="mt-1 text-[12px] text-danger underline">
            Hapus komentar
          </button>
        )}
      </div>
    </li>
  );
}

// ---------- helpers ----------
function clamp(v: number) {
  return Math.max(0, Math.min(100, v));
}
function sameFormation(a: Formation, b: Formation) {
  return a === b;
}
