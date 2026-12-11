import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import type { IncomingMessage } from "node:http";
import { defineConfig, loadEnv, type Plugin } from "vite";

/**
 * Serves POST /api/assistant during `vite dev` by running the same request handler that the hosted
 * function uses. The Gemini key is read here, on the server, from apps/web/.env.local. It never reaches the browser.
 */
function assistantDevServer(env: Record<string, string>): Plugin {
  const limiterState: { limiter?: unknown } = {};
  let llm: import("@pilotstudio/assistant").LlmAdapter | undefined;
  return {
    name: "pilotstudio-assistant-dev",
    configureServer(server) {
      for (const route of ["assistant", "realm"] as const) server.middlewares.use(`/api/${route}`, async (req: IncomingMessage, res) => {
        const send = (status: number, body: unknown) => {
          res.statusCode = status;
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify(body));
        };
        if (req.method !== "POST") return send(405, { ok: false, error: { code: "method", message: "Use POST." } });
        let raw = "";
        for await (const chunk of req) {
          raw += chunk;
          if (raw.length > 1_000_000) return send(413, { ok: false, error: { code: "too_large", message: "Request too large." } });
        }
        let body: unknown;
        try {
          body = JSON.parse(raw);
        } catch {
          return send(400, { ok: false, error: { code: "bad_request", message: "The request was not valid JSON." } });
        }
        const mod = (await server.ssrLoadModule("@pilotstudio/assistant")) as typeof import("@pilotstudio/assistant");
        limiterState.limiter ??= mod.createRateLimiter({ max: 6, windowMs: 60_000 });
        // The provider is chosen from the server's environment. Provider error text goes to this terminal only.
        llm ??= mod.createAdapterFromEnv(env, {
          onError: (info) => console.error(`[assistant] ${info.provider} returned ${info.status || "a network error"}: ${info.detail}`),
        });
        const handle = route === "realm" ? mod.handleRealmRequest : mod.handleAssistantRequest;
        const result = await handle(
          body,
          { ...(llm ? { llm } : {}), limiter: limiterState.limiter as ReturnType<typeof mod.createRateLimiter> },
          req.socket.remoteAddress ?? "local",
        );
        send(result.status, result.body);
      });
    },
  };
}

// The browser talks to /rpc on our own origin, which is forwarded to the Onyx node. This avoids any
// dependence on the node's CORS settings. vercel.json does the same forwarding in production.
export default defineConfig(({ mode }) => {
  // The empty prefix loads every variable, including GEMINI_*; only the dev middleware above ever sees them.
  const env = loadEnv(mode, process.cwd(), "");
  return {
    plugins: [react(), tailwindcss(), assistantDevServer(env)],
    // Two pages: the studio (index.html) and the finished app it produces (player.html).
    build: { rollupOptions: { input: { main: "index.html", player: "player.html" } } },
    server: {
      proxy: {
        "/rpc": { target: "https://rpc.onyx.testnets.gno.land", changeOrigin: true, rewrite: () => "/" },
      },
    },
  };
});
