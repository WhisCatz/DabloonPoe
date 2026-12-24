import { afterEach, describe, expect, it, vi } from "vitest";
import { announce, loadTradeSite } from "./trade-site.mjs";
import { GGG_USER_AGENT } from "./user-agent.mjs";

// Simulated answers only: these tests never call the trade site.
const range = (n, make) => Array.from({ length: n }, (_, i) => make(i));
const answers = () => ({
  static: [
    { id: "Currency", entries: [{ id: "sep", text: "Separator" }, ...range(250, (i) => ({ id: `cur-${i}`, text: `Currency ${i}`, image: `/gen/image/new-${i}.png` }))] },
  ],
  items: [
    { id: "armour", entries: [{ name: "A Unique", type: "Unique Base" }, ...range(600, (i) => ({ type: `Base ${i}` }))] },
    { id: "gem", entries: [{ type: "Some Gem" }] },
  ],
  stats: [
    {
      id: "explicit",
      entries: [
        { id: "explicit.stat_1", text: "#% increased Armour" },
        { id: "explicit.stat_2", text: "#% increased Armour (Local)" },
        { id: "explicit.stat_3", text: "#% increased Armour" },
        ...range(600, (i) => ({ id: `explicit.stat_x${i}`, text: `Stat ${"a".repeat(i + 1)}` })),
      ],
    },
    { id: "implicit", entries: [{ id: "implicit.stat_4", text: "#% increased Armour" }] },
    { id: "skill", entries: [{ id: "skill.presence", text: "Grants Skill: Level # Presence" }] },
    { id: "sanctum", entries: range(50, (i) => ({ id: `sanctum.stat_${i}`, text: `Relic ${"a".repeat(i + 1)}` })) },
  ],
});
const table = (n, prefix) => Object.fromEntries(range(n, (i) => [`${prefix} ${i}`, `${prefix}-old-${i}`]));
const previous = () => ({
  icons: table(150, "icon"),
  exchange: table(300, "exchange"),
  tradeBases: range(700, (i) => `Old base ${i}`),
  trade: table(800, "stat"),
  tradeRelics: table(60, "relic"),
});
const FIELDS = { static: ["icons", "exchange"], items: ["tradeBases"], stats: ["trade", "tradeRelics"] };
const READS = Object.keys(FIELDS);

/** The site's answers, except for the reads in `overrides` (a function giving a Response or throwing). */
function site(overrides = {}) {
  return vi.fn(async (url) => {
    const name = url.split("/").pop();
    return overrides[name] ? overrides[name]() : Response.json({ result: answers()[name] });
  });
}
const load = (fetch, prev = previous()) => {
  const warn = vi.fn();
  return { warn, result: loadTradeSite({ previous: prev, wantedIcon: (n) => n !== "Currency 0", fetch, warn }) };
};
const refused = () => new Response("Forbidden", { status: 403 });

afterEach(() => vi.restoreAllMocks());

describe("trade site reads", () => {
  it("uses a normal answer, without a warning", async () => {
    const fetch = site();
    const { warn, result } = load(fetch);
    const data = await result;
    expect(warn).not.toHaveBeenCalled();
    expect(Object.keys(data.icons)).toHaveLength(249);
    expect(data.icons["Currency 1"]).toBe("new-1.png");
    expect(Object.keys(data.exchange)).toHaveLength(250);
    expect(data.tradeBases).toHaveLength(600);
    expect(data.tradeBases).not.toContain("Unique Base");
    expect(data.trade["#% increased armour"]).toEqual({ e: "1", el: "2", ex: ["3"], i: "4" });
    expect(data.trade["grants skill: level # presence"]).toEqual({ s: "skill.presence" });
    expect(data.tradeRelics["relic a"]).toBe("sanctum.stat_0");
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(READS.map((n) => `https://www.pathofexile.com/api/trade2/data/${n}`));
    for (const [, init] of fetch.mock.calls) {
      expect(init.headers).toEqual({ "User-Agent": GGG_USER_AGENT });
      expect(init.signal).toBeInstanceOf(AbortSignal);
    }
  });

  it("doesn't need previous data when the site answers", async () => {
    await expect(load(site(), null).result).resolves.toHaveProperty("trade");
  });

  const failures = {
    "HTTP 403": [refused, "HTTP 403"],
    "network error": [() => { throw new TypeError("fetch failed", { cause: { code: "ECONNRESET" } }); }, "fetch failed: ECONNRESET"],
    timeout: [() => { throw new DOMException("The operation was aborted due to timeout", "TimeoutError"); }, "aborted due to timeout"],
    "cut answer": [() => new Response('{"result":[{"id":'), "JSON"],
    "answer without data": [() => Response.json({}), ""],
    "incomplete answer": [() => Response.json({ result: [] }), "look incomplete (0)"],
  };
  describe.each(READS)("data/%s", (name) => {
    it.each(Object.keys(failures))("%s: keeps exactly the previous values, updates the rest", async (failure) => {
      const [answer, reason] = failures[failure];
      const fetch = site({ [name]: answer });
      const { warn, result } = load(fetch);
      const data = await result;
      const normal = await load(site()).result;
      for (const [read, fields] of Object.entries(FIELDS))
        for (const f of fields) expect(JSON.stringify(data[f])).toBe(JSON.stringify((read === name ? previous() : normal)[f]));
      expect(warn).toHaveBeenCalledTimes(1);
      const message = warn.mock.calls[0][0];
      expect(message).toContain(`data/${name}`);
      expect(message).toContain(reason);
      expect(message).toContain(FIELDS[name].join(", "));
      expect(fetch).toHaveBeenCalledTimes(3); // No retry.
    });

    it("fails when there is no previous data, or not enough of it", async () => {
      await expect(load(site({ [name]: refused }), null).result).rejects.toThrow(/HTTP 403; no usable previous values/);
      for (const f of FIELDS[name]) {
        await expect(load(site({ [name]: refused }), { ...previous(), [f]: undefined }).result).rejects.toThrow(`${f} look incomplete (0)`);
        const cut = Array.isArray(previous()[f]) ? previous()[f].slice(0, 5) : Object.fromEntries(Object.entries(previous()[f]).slice(0, 5));
        await expect(load(site({ [name]: refused }), { ...previous(), [f]: cut }).result).rejects.toThrow(`${f} look incomplete (5)`);
      }
    });
  });

  it("keeps everything when the three reads are refused", async () => {
    const { warn, result } = load(site({ static: refused, items: refused, stats: refused }));
    expect(await result).toEqual(previous());
    expect(warn).toHaveBeenCalledTimes(3);
  });
});

describe("the warning", () => {
  it("shows on the run's page on GitHub Actions, on one line", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    announce("50% done\nnext", { GITHUB_ACTIONS: "true" });
    expect(log).toHaveBeenCalledWith("::warning title=Trade site data not updated::50%25 done%0Anext");
  });

  it("is a plain console warning elsewhere", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    announce("kept", {});
    expect(warn).toHaveBeenCalledWith("kept");
  });
});
