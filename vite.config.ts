import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  return {
    root: ".",
    plugins: [react()],
    build: {
      outDir: "dist/public",
      rollupOptions: {
        input: "code.html",
        output: {
          manualChunks: {
            vendor: ["react", "react-dom"]
          }
        }
      }
    },
    server: {
      proxy: {
        "/api": {
          target: env.VITE_PROXY_TARGET || "http://localhost:8080",
          changeOrigin: true
        }
      }
    }
  };
});
