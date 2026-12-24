import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import overlay from "./views/OverlayView.vue?raw";
import tradePanel from "./components/TradePanel.vue?raw";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("./debug", () => ({ debugLog: vi.fn() }));

const LEAGUES = [{ name: "New", hardcore: false, indexed: true }, { name: "Standard", hardcore: false, indexed: false }];

describe("the league searched", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    invoke.mockReset();
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() });
    vi.stubGlobal("window", { addEventListener: vi.fn() });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  async function follow(setting: string | undefined) {
    const { followLeague } = await import("./league");
    const chosen = ref(setting);
    const recovered = vi.fn();
    return { chosen, recovered, follower: followLeague(() => chosen.value, recovered) };
  }
  const requests = () => invoke.mock.calls.length;

  it("stays unknown while poe.ninja is unreachable, asked again less and less often, then recovers by itself", async () => {
    invoke.mockRejectedValue(new Error("offline"));
    const { follower, recovered } = await follow("");
    follower.check();
    await vi.advanceTimersByTimeAsync(0);
    expect([follower.league.value, requests()]).toEqual(["", 1]);
    // Every settings change checks too: no extra request.
    for (let i = 0; i < 20; i++) follower.check();
    for (const [seconds, total] of [[14, 1], [1, 2], [30, 3], [60, 4], [120, 5], [300, 6], [300, 7]] as const) {
      await vi.advanceTimersByTimeAsync(seconds * 1000);
      expect(requests()).toBe(total);
    }
    invoke.mockResolvedValue(LEAGUES);
    expect(recovered).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(300_000);
    expect(follower.league.value).toBe("New");
    expect(recovered).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(requests()).toBe(8);
  });

  it("a search waits for the answer under way, and asks again at most every ten seconds", async () => {
    let fail!: () => void;
    invoke.mockImplementationOnce(() => new Promise((_, reject) => (fail = () => reject(new Error("offline")))));
    const { follower } = await follow("");
    follower.check();
    const first = follower.resolve();
    fail();
    expect(await first).toBe("");
    expect(await follower.resolve()).toBe("");
    expect(requests()).toBe(1);
    invoke.mockResolvedValue(LEAGUES);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await follower.resolve()).toBe("New");
    expect(requests()).toBe(2);
  });

  it("a chosen league, Standard included, works offline without asking", async () => {
    invoke.mockRejectedValue(new Error("offline"));
    const { follower, chosen } = await follow("Standard");
    follower.check();
    expect(await follower.resolve()).toBe("Standard");
    expect(requests()).toBe(0);
    // Back to the current league: unknown, not the one before.
    chosen.value = "";
    expect(follower.league.value).toBe("");
    follower.stop();
  });

  it("an empty or hardcore-only list names no league", async () => {
    const { currentLeague, resolveLeague } = await import("./prices");
    expect(currentLeague([])).toBe("");
    invoke.mockResolvedValue([]);
    await expect(resolveLeague("")).rejects.toThrow();
    expect(await resolveLeague("Standard")).toBe("Standard");
  });

  it("settings not loaded yet: nothing is asked", async () => {
    const { follower } = await follow(undefined);
    follower.check();
    expect(await follower.resolve()).toBe("");
    expect(requests()).toBe(0);
  });
});

it("nothing is searched or opened before the league is known", () => {
  const body = overlay.slice(overlay.indexOf("async function searchTrade()"));
  expect(body.indexOf("await leagueKnown()")).toBeGreaterThan(0);
  expect(body.indexOf("await leagueKnown()")).toBeLessThan(body.indexOf("openUrl("));
  expect(overlay).not.toContain('"Standard"');
  expect(tradePanel).toContain("if (found.value.searchable && props.league) return false;");
});
