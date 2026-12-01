import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const proxyTarget = env.VITE_DEV_BACKEND_URL || "http://127.0.0.1:8000";
  const configuredBase = env.VITE_BASE_PATH?.trim();
  const normalizedBase = configuredBase?.replace(/^\/+|\/+$/g, "");
  const base = configuredBase ? (normalizedBase ? `/${normalizedBase}/` : "/") : "./";

  const proxy = {
    "/api": {
      target: proxyTarget,
      changeOrigin: true,
    },
  };

  return {
    base,
    plugins: [react()],
    server: {
      host: "0.0.0.0",
      port: 5173,
      allowedHosts: true,
      proxy,
    },
    preview: {
      host: "0.0.0.0",
      port: 4173,
      allowedHosts: true,
      proxy,
    },
  };
});
