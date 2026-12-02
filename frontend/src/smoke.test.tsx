import { describe, it, expect } from "vitest";
import { render, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route, Navigate } from "react-router-dom";
import { AppProvider } from "@/state/AppProvider";
import { createMockApi } from "@/api/mock-api";
import { LoginPage } from "@/pages/Login";
import { DashboardPage } from "@/pages/Dashboard";
import { LibraryPage } from "@/pages/Library";

function mount(path = "/dashboard") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AppProvider api={createMockApi()}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/masuk" element={<LoginPage />} />
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/pustaka" element={<LibraryPage />} />
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
        </MemoryRouter>
      </AppProvider>
    </QueryClientProvider>,
  );
}

describe("smoke: mock transport renders MVP pages without a backend", () => {
  it("renders the login page", async () => {
    mount("/masuk");
    await waitFor(() => {
      expect(document.body.textContent?.length).toBeGreaterThan(20);
    }, { timeout: 4000 });
    // Login form fields are present.
    expect(document.querySelector('input[type="email"], input[type="password"]')).toBeTruthy();
  });

  it("boots a session on the mock and renders the dashboard", async () => {
    mount("/dashboard");
    // The mock seeds a demo team; AppProvider restores the session via me().
    await waitFor(
      () => {
        expect(document.body.textContent?.length).toBeGreaterThan(10);
      },
      { timeout: 5000 },
    );
  });
});
