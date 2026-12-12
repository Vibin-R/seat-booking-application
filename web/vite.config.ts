import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The browser calls /api/*; the dev server forwards it to the Hono API.
const proxy = {
  "/api": {
    target: process.env.API_URL ?? "http://localhost:3001",
    rewrite: (path: string) => path.replace(/^\/api/, ""),
  },
};

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy },
  preview: { port: 5173, proxy },
});
