import { afterAll, expect, it, vi } from "vitest";

vi.hoisted(() => vi.stubGlobal("window", globalThis));
import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { WINDOW_ANSWERS } from "./window-answers";

afterAll(() => {
  clearMocks();
  vi.unstubAllGlobals();
});

it("the demo page gives the overlay a position, not null", async () => {
  mockWindows("overlay");
  mockIPC(() => null);
  await expect(getCurrentWindow().outerPosition()).rejects.toThrow("search for 'Physical' in null");
  mockIPC((cmd) => WINDOW_ANSWERS[cmd] ?? null);
  expect(await getCurrentWindow().outerPosition()).toMatchObject({ x: 0, y: 0 });
});
