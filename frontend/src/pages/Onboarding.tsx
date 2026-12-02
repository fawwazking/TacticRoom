import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useApp } from "@/state/AppProvider";
import { ApiRequestError, NetworkError } from "@/api/api-error";
import { Button, IconPlus } from "@/components/ui";

// F02 + F03 onboarding. New user with no team lands here and chooses:
//  - create a team (owner) → membership owner
//  - accept an invitation (player) → via /join link
// The same component powers the "no team yet" empty state on the dashboard.
export function Onboarding() {
  const { api, hasTeam, refreshTeams } = useApp();
  const nav = useNavigate();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErr, setFieldErr] = useState<string | null>(null);

  async function createTeam() {
    const trimmed = name.trim();
    if (trimmed.length < 2 || trimmed.length > 60) {
      setFieldErr("Nama tim 2–60 karakter.");
      return;
    }
    setBusy(true);
    setError(null);
    setFieldErr(null);
    try {
      await api.createTeam(trimmed);
      await refreshTeams();
      nav("/dashboard", { replace: true });
    } catch (e) {
      if (e instanceof ApiRequestError && e.fields?.length) {
        setFieldErr(e.fields[0].message);
      } else if (e instanceof NetworkError) {
        setError("Tidak dapat terhubung ke server.");
      } else {
        setError("Gagal membuat tim. Coba lagi.");
      }
    } finally {
      setBusy(false);
    }
  }

  if (hasTeam) return null;

  return (
    <div className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center p-4">
      <div className="card w-full p-6">
        <h1 className="text-[20px] font-semibold">Mulai timmu</h1>
        <p className="mt-1 text-[14px] text-muted">
          Kamu belum punya tim. Buat tim baru atau ikuti tautan undangan dari
          pelatih.
        </p>

        <div className="mt-5">
          <label className="label" htmlFor="team-name">
            Nama tim
          </label>
          <input
            id="team-name"
            className="input"
            placeholder="cth. Garuda Muda FC"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={60}
          />
          {fieldErr && (
            <p className="field-error" role="alert">
              {fieldErr}
            </p>
          )}
        </div>

        {error && (
          <p className="mt-3 text-[14px] text-danger" role="alert">
            {error}
          </p>
        )}

        <div className="mt-5 flex flex-col gap-3 sm:flex-row">
          <Button onClick={createTeam} loading={busy} icon={<IconPlus className="h-5 w-5" />} className="flex-1">
            Buat tim &amp; mulai
          </Button>
          <Button
            variant="secondary"
            onClick={() => nav("/join")}
            className="flex-1"
          >
            Ikuti undangan
          </Button>
        </div>
      </div>
    </div>
  );
}
