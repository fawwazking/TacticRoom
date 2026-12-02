import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useApp } from "@/state/AppProvider";
import {
  ApiRequestError,
  NetworkError,
} from "@/api/api-error";
import type { InvitationPreview } from "@/types";
import { Button, IconUsers, Spinner } from "@/components/ui";

// Accepts an invitation. Token comes from the URL fragment (#token=...) so it
// is never sent to the server as a URL/log. After login we call preview, then
// accept (token in body). Terminal states (410) show a clear dead-link page.
export function JoinPage() {
  const { api, refreshTeams, user } = useApp();
  const nav = useNavigate();
  const [token, setToken] = useState<string | null>(null);
  const [preview, setPreview] = useState<InvitationPreview | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [dead, setDead] = useState<
    { kind: "used" | "revoked" | "expired" | "team_full" | "already_member"; msg: string } | null
  >(null);
  const [error, setError] = useState<string | null>(null);

  // Read + strip the fragment once, so a refresh / back doesn't re-process.
  const read = useRef(false);
  useEffect(() => {
    if (read.current) return;
    read.current = true;
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const t = hash.get("token");
    if (t) {
      setToken(t);
      history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  }, []);

  useEffect(() => {
    if (!token || !user) return;
    let alive = true;
    (async () => {
      setLoading(true);
      try {
        const p = await api.previewInvitation(token);
        if (!alive) return;
        setPreview(p);
      } catch (e) {
        if (!alive) return;
        if (e instanceof ApiRequestError) {
          if (e.status === 410) {
            setDead({
              kind: e.code === "invitation_used" ? "used" : e.code === "invitation_revoked" ? "revoked" : "expired",
              msg:
                e.code === "invitation_used"
                  ? "Undangan sudah dipakai."
                  : e.code === "invitation_revoked"
                    ? "Undangan sudah dicabut pelatih."
                    : "Undangan sudah kedaluwarsa.",
            });
          } else if (e.status === 404) {
            setDead({ kind: "used", msg: "Tautan undangan tidak dikenal." });
          } else {
            setError(e.message);
          }
        } else if (e instanceof NetworkError) {
          setError("Tidak dapat terhubung ke server.");
        }
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [token, user, api]);

  async function accept() {
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      await api.acceptInvitation(token);
      await refreshTeams();
      nav("/dashboard", { replace: true });
    } catch (e) {
      if (e instanceof ApiRequestError) {
        if (e.status === 410) {
          setDead({
            kind: e.code === "invitation_used" ? "used" : e.code === "invitation_revoked" ? "revoked" : "expired",
            msg:
              e.code === "invitation_used"
                ? "Undangan sudah dipakai."
                : e.code === "invitation_revoked"
                  ? "Undangan sudah dicabut."
                  : "Undangan sudah kedaluwarsa.",
          });
        } else if (e.code === "team_full") {
          setDead({ kind: "team_full", msg: "Kapasitas tim penuh (30 anggota)." });
        } else if (e.code === "already_member") {
          setDead({ kind: "already_member", msg: "Kamu sudah anggota tim ini." });
        } else {
          setError(e.message);
        }
      } else if (e instanceof NetworkError) {
        setError("Tidak dapat terhubung ke server. Coba lagi.");
      } else {
        setError("Gagal menerima undangan. Coba lagi.");
      }
    } finally {
      setBusy(false);
    }
  }

  if (!user) {
    return (
      <Center>
        <IconUsers className="h-10 w-10 text-pitch" />
        <p className="text-[15px] text-muted">
          Masuk atau daftar dulu untuk membuka undangan ini.
        </p>
        <Button onClick={() => nav("/masuk", { state: { token } })}>
          Lanjutkan ke Masuk
        </Button>
      </Center>
    );
  }

  if (dead) {
    return (
      <Center>
        <div className="text-danger" aria-hidden>
          <IconUsers className="h-10 w-10" />
        </div>
        <h1 className="text-[20px] font-semibold">{dead.msg}</h1>
        <p className="text-[14px] text-muted">
          Minta tautan undangan baru ke pelatih pemilik tim.
        </p>
        <Button variant="secondary" onClick={() => nav("/dashboard")}>
          Kembali
        </Button>
      </Center>
    );
  }

  return (
    <Center>
      {loading ? (
        <Spinner className="h-7 w-7 text-pitch" />
      ) : (
        <div className="w-full max-w-sm text-center">
          <IconUsers className="mx-auto h-10 w-10 text-pitch" />
          <h1 className="mt-3 text-[20px] font-semibold">
            {preview ? `Ikuti ${preview.team.name}` : "Undangan tim"}
          </h1>
          <p className="mt-1 text-[14px] text-muted">
            {preview
              ? `Kamu akan bergabung sebagai ${preview.role === "player" ? "Pemain" : preview.role}. Berlaku hingga ${new Date(preview.expires_at).toLocaleDateString("id-ID")}.`
              : "Memuat detail undangan…"}
          </p>
          {error && (
            <p className="mt-2 text-[14px] text-danger" role="alert">
              {error}
            </p>
          )}
          {preview && (
            <Button onClick={accept} loading={busy} className="mt-5 w-full">
              Gabung tim
            </Button>
          )}
          <button
            onClick={() => nav("/dashboard")}
            className="mt-3 text-[13px] text-muted underline"
          >
            Lewati
          </button>
        </div>
      )}
    </Center>
  );
}

function Center({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center p-6 text-center">
      <div className="flex flex-col items-center gap-3">{children}</div>
    </div>
  );
}
