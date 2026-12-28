import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: { license: { fileName: "third-party-licenses.txt" } },
  define: {
    "import.meta.env.VERCEL_DEPLOYMENT_ID": JSON.stringify(
      process.env.VERCEL_DEPLOYMENT_ID ?? "",
    ),
  },
  server: { strictPort: true, proxy: { "/api": "http://127.0.0.1:8000" } },
  preview: { proxy: { "/api": "http://127.0.0.1:8000" } },
});
