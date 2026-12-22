import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// Where the dev server forwards API calls. Docker Compose sets this to http://api:8000.
const apiTarget = process.env.VITE_API_PROXY_TARGET ?? "http://localhost:8000";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    // File-change events don't cross Docker bind mounts on Windows/macOS, so poll inside containers.
    watch: { usePolling: process.env.CHOKIDAR_USEPOLLING === "true" },
    proxy: {
      "/api": apiTarget,
      "/healthz": apiTarget,
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    restoreMocks: true,
  },
});
