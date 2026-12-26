// The header sent to pathofexile.com (see user-agent.mjs). Nothing is requested here.
import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { GGG_USER_AGENT } from "./user-agent.mjs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

it("has the real version and the public contact page, and claims no registration with GGG", () => {
  const { version } = JSON.parse(read("../package.json"));
  expect(GGG_USER_AGENT).toBe(`DabloonPoe/${version} (contact: https://github.com/WhisCatz/DabloonPoe) data build`);
  expect(GGG_USER_AGENT).not.toMatch(/OAuth|Mozilla|@/i);
});

it("the app's version is the same in package.json and Cargo.toml", () => {
  expect(read("../src-tauri/Cargo.toml")).toContain(`\nversion = "${JSON.parse(read("../package.json")).version}"`);
});

it("every script that reads pathofexile.com sends it, and no other", () => {
  const scripts = readdirSync(new URL(".", import.meta.url)).filter((f) => /\.(mjs|cjs|js)$/.test(f) && !f.includes(".test.") && f !== "user-agent.mjs");
  const readers = scripts.filter((f) => /["'`]https:\/\/[^"'`]*pathofexile\.com\/api/.test(read(`./${f}`)));
  expect(readers.sort()).toEqual(["build-instilling.mjs", "build-trade-data.mjs", "trade-site.mjs", "update-meta-weights.mjs", "wealth-icons.mjs"]);
  for (const f of readers) {
    const agents = [...read(`./${f}`).matchAll(/"User-Agent":\s*([^\s,}]+)/g)].map((m) => m[1]);
    expect(agents, f).toEqual(["GGG_USER_AGENT"]);
    expect(read(`./${f}`).match(/await fetch\(/g), f).toHaveLength(1);
  }
});
