import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { useApp } from "@/state/AppProvider";
import { ApiRequestError } from "@/api/api-error";
import { Button, Spinner, Modal, IconPlus } from "@/components/ui";
import type { Invitation } from "@/types";

// F03: owner creates a 7-day one-time invitation link, lists pending
// invitations, revokes them. Token is shown once and copied, never persisted.
export function InvitationsPage() {
  const { api, currentTeam, isOwner } = useApp();
  const qc = useQueryClient();
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ link: string; invitation: Invitation } | null>(null);
  const [revoke, setRevoke] = useState<Invitation | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const teamId = currentTeam?.team.id ?? "";
  const list = useQuery({
    queryKey: ["invitations", teamId],
    queryFn: () => api.listInvitations(teamId),
    enabled: isOwner && !!teamId,
  });

  if (!isOwner) {
    return (
      <div className="mx-auto flex min-h-[50vh] max-w-md flex-col items-center justify-center p-6 text-center">
        <p className="text-[15px] text-muted">Undangan hanya dapat dibuat pelatih pemilik.</p>
        <Button variant="secondary" className="mt-4" onClick={() => nav("/dashboard")}>
          Kembali
        </Button>
      </div>
    );
  }

  const origin = window.location.origin;

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const res = await api.createInvitation(teamId);
      await qc.invalidateQueries({ queryKey: ["invitations", teamId] });
      setCreated({ link: `${origin}/join#token=${res.token}`, invitation: res.invitation });
      setCopied(false);
    } catch (e) {
      if (e instanceof ApiRequestError) {
        if (e.code === "team_full") setError("Kapasitas tim penuh (30 anggota).");
        else setError(e.message);
      } else setError("Gagal membuat undangan.");
    } finally {
      setBusy(false);
    }
  }

  async function doRevoke() {
    if (!revoke) return;
    setBusy(true);
    setError(null);
    try {
      await api.revokeInvitation(teamId, revoke.id);
      await qc.invalidateQueries({ queryKey: ["invitations", teamId] });
      setRevoke(null);
    } catch (e) {
      if (e instanceof ApiRequestError) setError(e.message);
      else setError("Gagal mencabut undangan.");
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard may be unavailable; show the link in a readonly input
    }
  }

  const pending = (list.data?.items ?? []).filter((i) => i.status === "pending");

  return (
    <div className="mx-auto max-w-3xl p-4 lg:p-8">
      <div className="flex items-center justify-between">
        <h1 className="text-[24px] font-semibold">Undang pemain</h1>
        <Button onClick={create} loading={busy} icon={<IconPlus className="h-5 w-5" />}>
          Buat undangan
        </Button>
      </div>
      <p className="mt-1 text-[14px] text-muted">
        Undangan berlaku 7 hari dan sekali pakai. Pemain yang menerima menjadi
        anggota tim dengan role Pemain.
      </p>

      {error && (
        <p className="mt-3 text-[14px] text-danger" role="alert">
          {error}
        </p>
      )}

      {created && (
        <div className="mt-4 rounded-[12px] border border-line bg-surface p-4">
          <p className="text-[13px] font-medium text-muted">
            Tautan undangan baru (ditampilkan sekali — salin sekarang):
          </p>
          <div className="mt-2 flex items-center gap-2">
            <input
              readOnly
              className="input flex-1 text-[13px]"
              value={created.link}
              onFocus={(e) => e.target.select()}
              aria-label="Tautan undangan"
            />
            <Button variant="secondary" size="sm" onClick={copy}>
              {copied ? "Disalin" : "Salin"}
            </Button>
          </div>
          <p className="mt-2 text-[12px] text-muted">
            Berlaku hingga{" "}
            {new Date(created.invitation.expires_at).toLocaleDateString("id-ID")}.
          </p>
        </div>
      )}

      <h2 className="mt-6 text-[15px] font-semibold">Undangan berjalan ({pending.length})</h2>
      <div className="mt-3">
        {list.isLoading && (
          <div className="flex justify-center py-8">
            <Spinner className="h-5 w-5 text-pitch" />
          </div>
        )}
        {pending.length === 0 && !list.isLoading && (
          <p className="text-[14px] text-muted">Tidak ada undangan yang sedang berjalan.</p>
        )}
        {pending.length > 0 && (
          <ul className="divide-y divide-line rounded-[16px] border border-line bg-surface">
            {pending.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-3 p-4">
                <div>
                  <p className="text-[14px]">
                    Undangan pemain ·{" "}
                    <span className="text-muted">
                      {new Date(i.created_at).toLocaleDateString("id-ID")}
                    </span>
                  </p>
                  <p className="text-[12px] text-muted">
                    Berlaku hingga {new Date(i.expires_at).toLocaleDateString("id-ID")}
                  </p>
                </div>
                <Button variant="ghost" size="sm" className="text-danger" onClick={() => setRevoke(i)}>
                  Cabut
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <Modal
        open={!!revoke}
        onClose={() => setRevoke(null)}
        title="Cabut undangan ini?"
        footer={
          <>
            <Button variant="ghost" onClick={() => setRevoke(null)}>
              Batal
            </Button>
            <Button variant="danger" onClick={doRevoke} loading={busy}>
              Cabut undangan
            </Button>
          </>
        }
      >
        Tautan undangan ini tidak akan dapat digunakan lagi untuk bergabung.
      </Modal>
    </div>
  );
}
