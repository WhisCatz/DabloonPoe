import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OverlayKeyboard, SETTLE_MS } from "./overlay-keyboard";

/** The page and Windows: where the focus is, and what the app was told. */
function scene() {
  const page = { inFront: false, inBox: false, sent: [] as boolean[] };
  const keyboard = new OverlayKeyboard({
    send: (on) => { page.sent.push(on); },
    inFront: () => page.inFront,
    inBox: () => page.inBox,
  });
  const type = () => { keyboard.take(); page.inFront = page.inBox = true; page.sent.length = 0; };
  return { page, keyboard, type };
}
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("the overlay's keyboard", () => {
  it("is taken by a box, and asked again if Windows didn't put the overlay in front", () => {
    const { page, keyboard } = scene();
    keyboard.take();
    keyboard.take();
    expect(page.sent).toEqual([true, true]);
    page.inFront = true;
    keyboard.take();
    expect(page.sent).toHaveLength(2);
  });

  it("goes back to the game as soon as a click leaves the box, not from a box to another", () => {
    const { page, keyboard, type } = scene();
    type();
    keyboard.leave(true);
    expect(page.sent).toEqual([]);
    keyboard.leave(false);
    expect(page.sent).toEqual([false]);
    keyboard.leave(false);
    vi.advanceTimersByTime(1000);
    expect(page.sent).toEqual([false]);
  });

  it("stays when the focus only passes elsewhere while the window is activated", () => {
    const { page, keyboard, type } = scene();
    type();
    page.inFront = false;
    keyboard.leave(false);
    keyboard.settle();
    vi.advanceTimersByTime(SETTLE_MS / 2);
    page.inFront = true;
    vi.advanceTimersByTime(1000);
    expect(keyboard.typing).toBe(true);
    expect(page.sent).toEqual([]);
  });

  it("is given back when the window lost the focus for good", () => {
    const { page, keyboard, type } = scene();
    type();
    page.inFront = false;
    keyboard.leave(false);
    keyboard.settle();
    vi.advanceTimersByTime(1000);
    expect(page.sent).toEqual([false]);
    expect(keyboard.typing).toBe(false);
  });

  it("is given back when the box goes from the page without a word", () => {
    const { page, keyboard, type } = scene();
    type();
    page.inBox = false;
    keyboard.settle();
    vi.advanceTimersByTime(SETTLE_MS);
    expect(page.sent).toEqual([false]);
  });

  it("is forgotten when the overlay closes: the next click in a box takes it again", () => {
    const { page, keyboard, type } = scene();
    type();
    keyboard.settle();
    keyboard.closed();
    vi.advanceTimersByTime(1000);
    expect(page.sent).toEqual([]);
    keyboard.take();
    expect(page.sent).toEqual([true]);
  });
});
