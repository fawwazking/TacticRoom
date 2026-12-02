import { describe, it, expect } from "vitest";
import { createMockApi } from "@/api/mock-api";

// Verify Codex's seeded mock data: the draft "Pressing tinggi" and the shared
// "Build up dari belakang" both exist and are fetchable by the editor path —
// and that the owner can log in on the mock to reach them.
const OWNER_EMAIL = "pelatih@tactic.test";

describe("mock seed: draft + shared tactics open", () => {
  it("lists both the draft and the shared tactic (authenticated owner)", async () => {
    const api = createMockApi();
    await api.csrf();
    await api.login({ email: OWNER_EMAIL, password: "password12345" });
    const page = await api.listTactics("team_demo");
    const titles = page.items.map((t) => t.title);
    expect(titles).toContain("Pressing tinggi");
    expect(titles).toContain("Build up dari belakang");
  });

  it("fetches the draft tactic (Pressing tinggi)", async () => {
    const api = createMockApi();
    await api.csrf();
    await api.login({ email: OWNER_EMAIL, password: "password12345" });
    const t = await api.getTactic("tac_second");
    expect(t.title).toBe("Pressing tinggi");
    expect(t.status).toBe("draft");
  });

  it("fetches the shared tactic (Build up dari belakang)", async () => {
    const api = createMockApi();
    await api.csrf();
    await api.login({ email: OWNER_EMAIL, password: "password12345" });
    const t = await api.getTactic("tac_demo");
    expect(t.title).toBe("Build up dari belakang");
    expect(t.status).toBe("shared");
  });
});
