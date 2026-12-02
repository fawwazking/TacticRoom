// Vitest setup: jsdom lacks a real crypto.randomUUID on some Node versions;
// the codebase uses it for client_mutation_id / comment request ids.
import "@testing-library/jest-dom/vitest";

if (typeof globalThis.crypto?.randomUUID !== "function") {
  globalThis.crypto = {
    ...(globalThis.crypto as Crypto),
    randomUUID: () =>
      "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        const v = c === "x" ? r : (r & 0x3) | 0x8;
        return v.toString(16);
      }),
  } as Crypto;
}
