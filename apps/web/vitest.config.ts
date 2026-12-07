import { configDefaults, defineConfig, mergeConfig } from "vitest/config";
import viteConfig from "./vite.config";

// Browser tests in e2e/ run with Playwright (pnpm e2e), not with the unit test runner.
export default defineConfig((env) => mergeConfig(viteConfig(env), { test: { exclude: [...configDefaults.exclude, "e2e/**"] } }));
