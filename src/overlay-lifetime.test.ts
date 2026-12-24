import { describe, expect, it, vi } from "vitest";
import { OverlayLifetime } from "./overlay-lifetime";

describe("overlay lifetime", () => {
  it("rejects layout and tooltip callbacks after close, including after reopening", async () => {
    const life = new OverlayLifetime();
    const ticket = life.open();
    const pending = Promise.resolve().then(() => life.current(ticket));
    life.close();
    expect(await pending).toBe(false);
    life.open();
    expect(life.current(ticket)).toBe(false);
    expect(life.current(life.ticket())).toBe(true);
  });
  it("starts hidden and invalidates every pending operation on destruction", () => {
    const life = new OverlayLifetime();
    expect(life.current(life.ticket())).toBe(false);
    life.open();
    const resize = life.ticket();
    life.close();
    life.close();
    expect(life.current(resize)).toBe(false);
  });
});

it("a destroyed overlay cannot be reopened by a late event or pinned refit", () => {
  const old = new OverlayLifetime();
  old.open();
  old.dispose();
  expect(old.current(old.open())).toBe(false);
  const replacement = new OverlayLifetime();
  expect(replacement.current(replacement.open())).toBe(true);
});
it("releases an event registration that resolves after destruction", async () => {
  const life = new OverlayLifetime();
  const unlisten = vi.fn();
  let resolve!: (release: () => void) => void;
  const pending = life.track(new Promise<() => void>((done) => { resolve = done; }));
  life.dispose();
  resolve(unlisten);
  const release = await pending;
  expect(unlisten).toHaveBeenCalledTimes(1);
  release(); life.dispose();
  expect(unlisten).toHaveBeenCalledTimes(1);
});
it("releases registered events once on HMR without reviving the old instance", async () => {
  const life = new OverlayLifetime();
  const unlisten = vi.fn();
  const release = await life.track(Promise.resolve(unlisten));
  life.dispose(); release();
  expect(unlisten).toHaveBeenCalledTimes(1);
  expect(life.current(life.open())).toBe(false);
});
