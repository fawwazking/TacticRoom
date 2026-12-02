import { QueryClient } from "@tanstack/react-query";
import { HttpApi, type TacticApi } from "@/api/http-api";
import { createMockApi } from "@/api/mock-api";

// App-level runtime config. The transport is selected explicitly:
//   - VITE_USE_MOCK=true   → in-memory mock (npm run mock)
//   - otherwise            → real HTTP backend (default dev build)
// Never a silent fallback: a real API error is NOT replaced by the mock.

const env = (import.meta.env ?? {}) as Record<string, string | undefined>;
export const useMock =
  env.VITE_USE_MOCK === "true" || env.VITE_USE_MOCK === "1";

const API_BASE_URL = env.VITE_API_BASE_URL ?? "http://localhost:8080/api/v1";
const WS_BASE_URL = env.VITE_WS_BASE_URL ?? "ws://localhost:8080/api/v1/ws";

export function createApi(): TacticApi {
  if (useMock) return createMockApi();
  return new HttpApi(API_BASE_URL);
}

export const api: TacticApi = createApi();
export const queryClient = new QueryClient();

export const isMock = useMock;
export const wsBaseUrl = WS_BASE_URL;

export function wsUrl(teamId: string, tacticId: string): string {
  return `${WS_BASE_URL}/teams/${encodeURIComponent(teamId)}/tactics/${encodeURIComponent(
    tacticId,
  )}`;
}
