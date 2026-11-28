import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    outDir: "dist/public",
    emptyOutDir: true,
    // The largest chunk is Firestore (~560 kB), loaded on demand only when cloud sync is configured.
    // The initial bundle stays well under this.
    chunkSizeWarningLimit: 600,
  },
  test: {
    globals: true,
    environment: "jsdom",
    setupFiles: ["src/test/setup.ts"],
    css: false,
    // Whole-app jsdom tests take 1–1.5 s locally and up to ~3× that on a busy CI runner; the 5 s default
    // left too little headroom. A real hang still fails.
    testTimeout: 15_000,
  },
});
