import { afterEach, expect, it, vi } from "vitest";
import { HttpApi } from "./http-api";

afterEach(() => vi.unstubAllGlobals());

it("fetches a fresh CSRF token before signing into another account after logout", async () => {
  const json = (data: unknown) => new Response(JSON.stringify({ data }));
  const fetch = vi.fn()
    .mockResolvedValueOnce(json({ csrf_token: "anonymous-token" }))
    .mockResolvedValueOnce(json({ csrf_token: "first-session-token" }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(json({ csrf_token: "fresh-anonymous-token" }))
    .mockResolvedValueOnce(json({ csrf_token: "second-session-token" }));
  vi.stubGlobal("fetch", fetch);
  const api = new HttpApi("http://localhost:8080/api/v1");

  await api.csrf();
  await api.login({ email: "owner@example.test", password: "fixture-password" });
  await api.logout();
  await api.login({ email: "player@example.test", password: "fixture-password" });

  expect(fetch).toHaveBeenNthCalledWith(4, "http://localhost:8080/api/v1/auth/csrf",
    expect.objectContaining({ method: "GET" }));
  expect(fetch).toHaveBeenNthCalledWith(5, "http://localhost:8080/api/v1/auth/login",
    expect.objectContaining({
      method: "POST",
      headers: expect.objectContaining({ "X-CSRF-Token": "fresh-anonymous-token" }),
    }));
});
