import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

// app/material is imported by relative path (outside this root), so the dev server must be allowed to read app/.
const appDir = fileURLToPath(new URL("..", import.meta.url));
export default defineConfig({
  base: "./",
  plugins: [react()],
  server: { fs: { allow: [appDir] } },
  build: { target: "es2022" },
  test: { environment: "node", include: ["test/**/*.test.ts"] },
} as never);
