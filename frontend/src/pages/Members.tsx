import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { useApp } from "@/state/AppProvider";
import { ApiRequestError } from "@/api/api-error";
import { Button, IconUsers, Spinner } from "@/components/ui";
import { Modal } from "@/components/ui";
import type { Membership } from "@/types";

// F09: list members (owner+players), remove a player with confirmation.
// Players have no access to member management (owner-only).
export function MembersPage() {
  const { api, currentTeam, isOwner } = useApp();
  const qc = useQueryClient();
  const nav = useNavigate();
  const [target, setTarget] = useState<Membership | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const teamId = currentTeam?.team.id ?? "";
  const members = useQuery({
    queryKey: ["members", teamId],
    queryFn: () => api.listMembers(teamId),
    enabled: !!teamId,
  });

  if (!isOwner) {
    return (
      <div className="mx-auto flex min-h-[50vh] max-w-md flex-col items-center justify-center p-6 text-center">
        <IconUsers className="h-8 w-8 text-muted" />
        <p className="mt-3 text-[15px] text-muted">
          Pengelolaan anggota hanya dapat dilakukan pelatih pemilik.
        </p>
        <Button variant="secondary" className="mt-4" onClick={() => nav("/dashboard")}>
          Kembali
        </Button>
      </div>
    );
  }

  async function remove() {
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      await api.removeMember(teamId, target.id);
      await qc.invalidateQueries({ queryKey: ["members", teamId] });
      setTarget(null);
    } catch (e) {
      if (e instanceof ApiRequestError) setError(e.message);
      else setError("Gagal menghapus anggota.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl p-4 lg:p-8">
      <div className="flex items-center justify-between">
        <h1 className="text-[24px] font-semibold">Anggota tim</h1>
        <Button variant="secondary" size="sm" onClick={() => nav("/undang")}>
          Undang pemain
        </Button>
      </div>
      <p className="mt-1 text-[14px] text-muted">
        {members.data?.items.length ?? 0} anggota · Hapus pemain mencabut akses
        taktik dan diskusi mereka.
      </p>

      <div className="mt-5">
        {members.isLoading && (
          <div className="flex justify-center py-10">
            <Spinner className="h-6 w-6 text-pitch" />
          </div>
        )}
        {members.data && (
          <ul className="divide-y divide-line rounded-[16px] border border-line bg-surface">
            {members.data.items.map((m) => {
              const self = m.user.id === currentTeam!.membership.user.id;
              return (
                <li key={m.id} className="flex items-center gap-3 p-4">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-[14px] font-bold text-sidebar">
                    {m.user.name[0]?.toUpperCase() ?? "?"}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-medium">
                      {m.user.name}
                      {self && <span className="ml-1 text-[12px] font-normal text-muted">(kamu)</span>}
                    </p>
                    <p className="text-[12px] text-muted">
                      {m.role === "owner" ? "Pelatih pemilik" : "Pemain"}
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[12px] font-medium ${
                      m.role === "owner" ? "bg-pitch text-white" : "bg-canvas text-muted"
                    }`}
                  >
                    {m.role === "owner" ? "Pelatih" : "Pemain"}
                  </span>
                  {m.role !== "owner" && !self && (
                    <Button variant="ghost" size="sm" onClick={() => setTarget(m)} className="text-danger">
                      Hapus
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <Modal
        open={!!target}
        onClose={() => setTarget(null)}
        title={`Hapus ${target?.user.name}?`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setTarget(null)}>
              Batal
            </Button>
            <Button variant="danger" onClick={remove} loading={busy}>
              Hapus pemain
            </Button>
          </>
        }
      >
        <p>
          {target?.user.name} tidak lagi dapat melihat taktik atau
          berkomentar di tim ini. Tindakan ini langsung mencabut akses HTTP
          dan koneksi socket mereka.
        </p>
        {error && <p className="mt-2 text-danger">{error}</p>}
      </Modal>
    </div>
  );
}
