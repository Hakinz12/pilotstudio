// Tests your AI provider settings outside the app:  node check-llm.mjs
import { readFileSync } from "node:fs";
const env = {};
for (const line of readFileSync(new URL("./.env.local", import.meta.url), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const { LLM_BASE_URL: base, LLM_API_KEY: key, LLM_MODEL: model } = env;
console.log("base URL :", JSON.stringify(base));
console.log("model    :", JSON.stringify(model));
console.log("key      :", key ? `set (${key.length} characters)` : "MISSING");
if (!base || !key || !model) process.exit(1);
try {
  const r = await fetch(base.replace(/\/+$/, "") + "/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({ model, messages: [{ role: "user", content: "Say hi" }], max_tokens: 10 }),
  });
  console.log("HTTP", r.status, (await r.text()).slice(0, 400));
} catch (e) {
  console.log("FAILED:", e.message, "| cause:", e.cause?.code, e.cause?.message);
}
