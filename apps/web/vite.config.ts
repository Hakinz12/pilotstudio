import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

// The browser talks to /rpc on our own origin, which is forwarded to the Onyx node. This avoids any
// dependence on the node's CORS settings. vercel.json does the same forwarding in production.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      "/rpc": {
        target: "https://rpc.onyx.testnets.gno.land",
        changeOrigin: true,
        rewrite: () => "/",
      },
    },
  },
});
