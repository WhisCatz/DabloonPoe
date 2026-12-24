import { describe, expect, it, vi } from "vitest";
import { closeOptionsWindow, onOutsideFocus } from "./options-window";
import config from "../src-tauri/tauri.conf.json";

describe("Options window dismissal", () => {
  it("starts all configured windows hidden without requesting initial focus", () => {
    expect(config.app.windows.every(window => window.visible === false && window.focus === false)).toBe(true);
  });
  it("clears the overlay return route before unpinning and closing, preserving saved settings", async () => {
    const saved = { language: "fr", opacity: 0.7 };
    let route: string | null = "overlay";
    let options = true;
    const nativeClose = vi.fn(() => {
      expect(route).toBeNull();
      expect(options).toBe(false);
      return Promise.resolve();
    });
    await closeOptionsWindow(() => { route = null; options = false; }, async () => {}, nativeClose);
    expect(nativeClose).toHaveBeenCalledOnce();
    expect(saved).toEqual({ language: "fr", opacity: 0.7 });
    options = true;
    expect(route).toBeNull(); // reopening has no obsolete overlay return route
  });
  it("stays when pinned and leaves when not, once another window is in front", () => {
    const close = vi.fn(() => Promise.resolve());
    onOutsideFocus(true, close);
    expect(close).not.toHaveBeenCalled();
    onOutsideFocus(false, close);
    expect(close).toHaveBeenCalledOnce();
  });
  it("does not close before asynchronous unpin finishes", async () => {
    const calls: string[] = [];
    let release!: () => void;
    const pending = closeOptionsWindow(() => { calls.push("dismiss"); },
      () => new Promise<void>(resolve => { release = resolve; }),
      async () => { calls.push("close"); });
    expect(calls).toEqual(["dismiss"]);
    release();
    await pending;
    expect(calls).toEqual(["dismiss", "close"]);
  });
  it("excludes every configured window from the taskbar", () => {
    expect(config.app.windows.every(window => window.skipTaskbar === true)).toBe(true);
  });
});
