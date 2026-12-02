import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes } from "react-router-dom";
import { createAppRouteElements } from "@/app-routes";
import { createMockApi } from "@/api/mock-api";
import type { TacticApi } from "@/api/http-api";

const clients: QueryClient[] = [];

afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
});

function mountApp(api: TacticApi, path = "/") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>{createAppRouteElements(api)}</Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("production route tree", () => {
  it("opens the login page from the site root without a session", async () => {
    mountApp(createMockApi());

    expect(
      await screen.findByRole("heading", { name: "Selamat datang kembali" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
  });

  it("renders the protected dashboard for an authenticated coach", async () => {
    const api = createMockApi();
    await api.login({
      email: "pelatih@tactic.test",
      password: "local-test-password",
    });
    mountApp(api);

    expect(
      await screen.findByRole("heading", { name: "Siap untuk rencana berikutnya?" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", { name: "Papan taktik tim" }),
    ).toBeInTheDocument();
  });

  it("renders the not-found child instead of a blank provider", async () => {
    mountApp(createMockApi(), "/halaman-yang-tidak-ada");

    expect(
      await screen.findByRole("heading", { name: "Halaman tidak ditemukan" }),
    ).toBeInTheDocument();
  });
});
