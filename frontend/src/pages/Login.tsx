import { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useApp } from "@/state/AppProvider";
import { ApiRequestError, NetworkError } from "@/api/api-error";
import { Field, Button, IconPitch } from "@/components/ui";

// Frame "01 · Masuk" — design/previews/desktop. Two-column on desktop:
// dark-green branding + pitch illustration on the left, form on the right.
// On mobile the form takes priority (branding collapses to a compact header).
export function LoginPage() {
  const nav = useNavigate();
  const { login, register } = useApp();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  async function submit() {
    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      await (mode === "login"
        ? login(email, password)
        : register(name, email, password));
      nav("/dashboard", { replace: true });
    } catch (e) {
      handleAuthError(e, setFieldErrors, setError);
    } finally {
      setBusy(false);
    }
  }

  function switchMode(m: "login" | "register") {
    setMode(m);
    setPasswordVisible(false);
    setError(null);
    setFieldErrors({});
  }

  return (
    <div className="min-h-screen bg-canvas lg:grid lg:grid-cols-2">
      {/* Left: branding (desktop). Collapses to a compact top block on mobile. */}
      <section className="order-2 lg:order-1 bg-sidebar px-6 py-8 text-white lg:flex lg:flex-col lg:px-12 lg:py-12">
        <div className="flex items-center gap-2">
          <span className="grid h-8 w-8 place-items-center rounded-[8px] bg-accent text-sidebar">
            <IconPitch className="h-5 w-5" />
          </span>
          <span className="text-[18px] font-semibold tracking-tight">tacticroom</span>
        </div>
        <div className="mt-4 lg:mt-16">
          <span className="inline-block rounded-full bg-accent/90 px-3 py-1 text-[12px] font-semibold uppercase tracking-wide text-sidebar">
            Ruang taktik tim
          </span>
          <h1 className="mt-4 text-[32px] font-bold leading-[1.05] lg:mt-6 lg:text-[52px]">
            Rencana jelas.
            <br />
            Main lebih kompak.
          </h1>
          <p className="mt-3 max-w-[36ch] text-[15px] leading-relaxed text-white/60 lg:text-[17px]">
            Susun strategi, bagikan ke pemain, dan bawa satu rencana ke lapangan.
          </p>
        </div>

        {/* Pitch illustration (hidden on mobile to keep the form first). */}
        <div className="mt-8 hidden lg:block">
          <LoginPitch />
        </div>
        <p className="mt-6 hidden text-[13px] text-white/40 lg:block">
          Dibuat untuk sepak bola amatir.
        </p>
      </section>

      {/* Right: form. Mobile-first; full-width lime submit; "Daftar sekarang" below. */}
      <section className="order-1 flex min-h-screen items-center justify-center bg-canvas p-4 lg:order-2 lg:min-h-0 lg:px-12 lg:py-12">
        {/* Reserve space for the longer registration form so the switch stays in place. */}
        <div className="min-h-[36rem] w-full max-w-[440px]">
          <h2 className="text-[28px] font-bold leading-tight text-text">
            {mode === "login" ? "Selamat datang kembali" : "Buat akun baru"}
          </h2>
          <p className="mt-1 text-[16px] text-muted">
            {mode === "login"
              ? "Masuk dan siapkan rencana tim berikutnya."
              : "Daftar untuk mulai menyusun taktik tim."}
          </p>

          <div
            className="mt-4 grid grid-cols-2 gap-2 rounded-[12px] bg-surface p-1"
            role="tablist"
            aria-label="Masuk atau daftar"
          >
            <span
              aria-hidden="true"
              className={`pointer-events-none col-start-1 row-start-1 rounded-[10px] bg-canvas motion-safe:transition-transform motion-safe:duration-[180ms] motion-safe:ease-out ${
                mode === "login" ? "translate-x-0" : "translate-x-[calc(100%+0.5rem)]"
              }`}
            />
            {(["login", "register"] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={mode === m}
                onClick={() => switchMode(m)}
                className={`relative row-start-1 min-h-11 rounded-[10px] py-2 text-[14px] font-medium ${
                  m === "login" ? "col-start-1" : "col-start-2"
                } ${mode === m ? "text-text" : "text-muted"}`}
              >
                {m === "login" ? "Masuk" : "Daftar"}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
            className="mt-5 space-y-4"
            noValidate
          >
            {mode === "register" && (
              <Field label="Nama" htmlFor="name" error={fieldErrors.name}>
                <input
                  id="name"
                  className="input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoComplete="name"
                  required
                  minLength={2}
                  maxLength={60}
                />
              </Field>
            )}
            <Field label="Email" htmlFor="email" error={fieldErrors.email}>
              <input
                id="email"
                type="email"
                className="input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                placeholder="arif@contoh.id"
                required
              />
            </Field>
            <Field
              label="Password"
              htmlFor="password"
              error={fieldErrors.password}
              hint={mode === "register" ? "12–128 karakter" : undefined}
            >
              <div className="relative">
                <input
                  id="password"
                  type={passwordVisible ? "text" : "password"}
                  className="input pr-12 [&::-ms-reveal]:hidden"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={mode === "login" ? "current-password" : "new-password"}
                  required
                  minLength={mode === "register" ? 12 : 1}
                />
                <button
                  type="button"
                  aria-controls="password"
                  aria-label={passwordVisible ? "Sembunyikan password" : "Tampilkan password"}
                  onClick={() => setPasswordVisible((visible) => !visible)}
                  className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-[12px] text-muted hover:text-text"
                >
                  <svg
                    viewBox="0 0 24 24"
                    className="h-5 w-5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    {passwordVisible ? (
                      <>
                        <path d="M3 3l18 18" />
                        <path d="M10 6.2a10 10 0 0 1 2-.2c6 0 10 6 10 6a17 17 0 0 1-3 3.2M6 6.8A17 17 0 0 0 2 12s4 6 10 6a10 10 0 0 0 3.2-.5" />
                      </>
                    ) : (
                      <>
                        <path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6Z" />
                        <circle cx="12" cy="12" r="2.5" />
                      </>
                    )}
                  </svg>
                </button>
              </div>
            </Field>

            {error && (
              <p className="text-[14px] text-danger" role="alert">
                {error}
              </p>
            )}

            <Button type="submit" loading={busy} className="w-full">
              {mode === "login" ? "Masuk" : "Daftar & Lanjutkan"}
            </Button>
          </form>

          {mode === "login" ? (
            <p className="mt-4 text-[14px] text-muted">
              Belum punya akun?{" "}
              <button
                onClick={() => switchMode("register")}
                className="font-semibold text-sidebar underline underline-offset-2 hover:text-pitch"
              >
                Daftar sekarang
              </button>
            </p>
          ) : (
            <p className="mt-4 text-[14px] text-muted">
              Sudah punya akun?{" "}
              <button
                onClick={() => switchMode("login")}
                className="font-semibold text-sidebar underline underline-offset-2 hover:text-pitch"
              >
                Masuk
              </button>
            </p>
          )}

          <p className="mt-6 text-[13px] text-muted">
            Dipanggil oleh pelatih?{" "}
            <Link to="/join" className="font-medium text-sidebar underline underline-offset-2">
              Ikuti tautan undangan
            </Link>
            .
          </p>
        </div>
      </section>
    </div>
  );
}

// Static pitch illustration for the login left panel — 4-3-3 markers, no data.
function LoginPitch() {
  const P = [
    [8, 50], [24, 20], [24, 40], [24, 60], [24, 80],
    [46, 30], [46, 50], [46, 70],
    [74, 20], [80, 50], [74, 80],
  ] as const;
  const nums = [1, 3, 4, 5, 2, 8, 6, 10, 11, 9, 7];
  return (
    <div className="relative overflow-hidden rounded-[16px] bg-pitch">
      <svg viewBox="0 0 100 64" className="block h-auto w-full" role="img" aria-label="Ilustrasi formasi 4-3-3">
        <rect x="2" y="2" width="96" height="60" fill="none" stroke="rgba(255,255,255,.55)" strokeWidth="0.5" />
        <line x1="50" y1="2" x2="50" y2="62" stroke="rgba(255,255,255,.4)" strokeWidth="0.5" />
        <circle cx="50" cy="32" r="7" fill="none" stroke="rgba(255,255,255,.4)" strokeWidth="0.5" />
        <rect x="2" y="22" width="12" height="20" fill="none" stroke="rgba(255,255,255,.4)" strokeWidth="0.5" />
        <rect x="86" y="22" width="12" height="20" fill="none" stroke="rgba(255,255,255,.4)" strokeWidth="0.5" />
        {P.map(([x, y], i) => (
          <g key={i}>
            <circle cx={x} cy={y} r="3.2" fill="#d5f478" />
            <text x={x} y={y + 1.2} textAnchor="middle" fontSize="3.2" fontWeight="700" fill="#102a20">
              {nums[i]}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

export function handleAuthError(
  e: unknown,
  setFieldErrors: (f: Record<string, string>) => void,
  setError: (m: string | null) => void,
) {
  if (e instanceof ApiRequestError) {
    if (e.fields?.length) {
      setFieldErrors(
        Object.fromEntries(e.fields.map((f) => [f.path.replace(/^\//, ""), f.message])),
      );
    }
    if (e.code === "invalid_credentials") {
      setError("Email atau password salah.");
    } else if (e.code === "email_in_use") {
      setFieldErrors({ email: "Email sudah terdaftar." });
    } else if (e.code === "rate_limited") {
      setError(`Terlalu banyak percobaan. Coba lagi dalam ${e.retryAfter ?? "beberapa"} detik.`);
    } else if (e.status === 422) {
      setError("Formulir tidak valid. Periksa kembali isian.");
    } else {
      setError(e.message);
    }
  } else if (e instanceof NetworkError) {
    setError("Tidak dapat terhubung ke server. Periksa jaringan lalu coba lagi.");
  } else {
    setError("Terjadi kesalahan tak terduga.");
  }
}
