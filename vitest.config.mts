import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  resolve: { tsconfigPaths: true },
  test: {
    env: { TZ: "America/Bahia" },
    projects: [
      {
        extends: true,
        test: {
          name: "node",
          environment: "node",
          include: ["tests/**/*.test.ts", "src/**/*.test.ts"],
          testTimeout: 30_000,
          hookTimeout: 120_000, // PGlite: cada arquivo aplica as migrações no beforeAll; em paralelo pode passar de 10s
        },
      },
      {
        extends: true,
        test: {
          name: "dom",
          environment: "jsdom",
          include: ["src/**/*.test.tsx", "tests/ui/**/*.test.tsx"],
          setupFiles: ["./tests/setup-dom.ts"],
          testTimeout: 15_000, // jsdom + userEvent sob carga paralela passa de 5 s (controlled.test.tsx)
        },
      },
    ],
  },
});
