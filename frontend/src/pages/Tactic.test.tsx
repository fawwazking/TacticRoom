import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes } from "react-router-dom";
import { createAppRouteElements } from "@/app-routes";
import { createMockApi } from "@/api/mock-api";
import { ApiRequestError } from "@/api/api-error";
import type { TacticApi } from "@/api/http-api";
import type { Tactic } from "@/types";

// Realtime is deliberately unavailable so the initial render cannot borrow a
// snapshot and hide a crash while the actual REST query is still pending.
vi.mock("@/state/useTacticStream", () => ({
  useTacticStream: () => ({
    status: "disconnected",
    lastSnapshotAt: null,
    tactic: null,
    comments: [],
    presence: [],
  }),
}));

const clients: QueryClient[] = [];
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.restoreAllMocks();
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function mountEditor(api: TacticApi, tacticId: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/taktik/${tacticId}`]}>
        <Routes>{createAppRouteElements(api)}</Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("tactic route before REST data is available", () => {
  it.each([
    { id: "tac_second", title: "Pressing tinggi", status: "Draf" },
    { id: "tac_demo", title: "Build up dari belakang", status: "Dibagikan" },
  ])("loads $status without reading players before the response", async ({ id, title, status }) => {
    const api = createMockApi();
    await api.login({ email: "pelatih@tactic.test", password: "local-test-password" });
    const tactic = await api.getTactic(id);
    const pending = deferred<Tactic>();
    const getTactic = vi.spyOn(api, "getTactic").mockReturnValue(pending.promise);
    mountEditor(api, id);

    expect(await screen.findByRole("status", { name: "Memuat taktik" })).toBeInTheDocument();
    expect(getTactic).toHaveBeenCalledWith(id);
    expect(screen.queryByRole("tablist", { name: "Panel editor" })).not.toBeInTheDocument();
    expect(screen.queryByText(/Cannot read properties/)).not.toBeInTheDocument();

    await act(async () => { pending.resolve(tactic); });

    expect(await screen.findByDisplayValue(title)).toBeInTheDocument();
    expect(screen.queryByRole("status", { name: "Memuat taktik" })).not.toBeInTheDocument();
    expect(screen.getByRole("tablist", { name: "Panel editor" })).toBeInTheDocument();
    expect(screen.getAllByText(status).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("button", { name: /^Pemain nomor \d+ / })).toHaveLength(11);
  });

  it("leaves loading for the access/not-found error without rendering an editor", async () => {
    const api = createMockApi();
    await api.login({ email: "pelatih@tactic.test", password: "local-test-password" });
    const pending = deferred<Tactic>();
    vi.spyOn(api, "getTactic").mockReturnValue(pending.promise);
    mountEditor(api, "missing-tactic");

    expect(await screen.findByRole("status", { name: "Memuat taktik" })).toBeInTheDocument();
    await act(async () => {
      pending.reject(new ApiRequestError({
        status: 404,
        code: "not_found",
        message: "Taktik tidak tersedia untuk akun ini.",
        requestId: "test-request",
      }));
    });

    expect(await screen.findByRole("heading", { name: "Taktik tidak ditemukan" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Taktik tidak tersedia untuk akun ini.");
    expect(screen.getByRole("button", { name: "Kembali ke pustaka" })).toBeInTheDocument();
    expect(screen.queryByRole("status", { name: "Memuat taktik" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tablist", { name: "Panel editor" })).not.toBeInTheDocument();
  });
});

it("opens the player panel when a pitch marker is selected", async () => {
  const api = createMockApi();
  await api.login({ email: "pelatih@tactic.test", password: "local-test-password" });
  mountEditor(api, "tac_demo");

  const marker = await screen.findByRole("button", { name: /^Pemain nomor 6 / });
  expect(screen.getByRole("tab", { name: "Taktik", selected: true })).toBeInTheDocument();

  fireEvent.pointerDown(marker);
  fireEvent.pointerUp(marker);

  expect(screen.getByRole("tab", { name: "Pemain", selected: true })).toBeInTheDocument();
  expect(screen.getByText("Penanda #6")).toBeInTheDocument();
  expect(screen.getByRole("spinbutton", { name: "Koordinat X" })).toBeInTheDocument();
});
