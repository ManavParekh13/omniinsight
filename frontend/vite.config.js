import { readFileSync } from "node:fs";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

// `vite preview` serves the production build with the same security headers Vercel will send,
// so the Content Security Policy can be checked locally before deploying.
const vercel = JSON.parse(readFileSync(new URL("./vercel.json", import.meta.url), "utf8"));
const productionHeaders = Object.fromEntries(
  vercel.headers.find((h) => h.source === "/(.*)").headers.map(({ key, value }) => [key, value])
);

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  // Same-origin /api locally, mirroring the production rewrite on Vercel.
  const proxy = { "/api": { target: env.VITE_DEV_API_PROXY || "http://localhost:5000", changeOrigin: true } };
  return {
    plugins: [react()],
    server: { port: 5173, proxy },
    preview: { port: 4173, proxy, headers: productionHeaders },
  };
});
