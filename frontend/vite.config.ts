import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// TacticRoom frontend dev server.
// - mode "mock" (npm run mock): no backend needed; app uses the explicit in-app mock transport.
// - default mode: expects the Go backend on VITE_API_BASE_URL (default http://localhost:8080/api/v1)
//   and the WebSocket base VITE_WS_BASE_URL (default ws://localhost:8080/api/v1/ws).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const apiBase = env.VITE_API_BASE_URL ?? "http://localhost:8080/api/v1";

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "src"),
      },
    },
    server: {
      port: 5173,
      proxy: {
        // Same-origin fallback so cookie credentialed requests work in dev
        // without CORS. The VITE_API_BASE_URL env controls the target.
        "/api": {
          target: apiBase,
          changeOrigin: true,
        },
      },
    },
    preview: { port: 4173 },
  };
});
