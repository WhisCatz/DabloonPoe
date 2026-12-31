import { configDefaults, defineConfig, mergeConfig } from "vitest/config";
// @ts-expect-error type error without @types/node package
import { fileURLToPath } from "node:url";
import viteConfig from "./vite.config.ts";

// Cezar worktrees live below .ai in this checkout. Only test this checkout's sources,
// not sibling branches reached through the local junction.
export default defineConfig(async (env) => mergeConfig(await viteConfig(env), {
  // "@vitest-environment view": a component's test (see the file).
  resolve: { alias: { "vitest-environment-view": fileURLToPath(new URL("./src/components/view-environment.ts", import.meta.url)) } },
  test: {
    include: ["**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}"],
    exclude: [...configDefaults.exclude, "**/.ai/**", "**/private/**"],
    // Windows GitHub Actions runners occasionally exceed Vitest's 5s default during parallel JSON-heavy test startup.
    testTimeout: 15000,
  },
}));
