import { describe, expect, it } from "vitest";
import { WindowDrag } from "./window-drag";

describe("moving the overlay by hand", () => {
  it("follows the mouse from where the window was, in screen pixels", () => {
    const drag = new WindowDrag();
    const press = { x: 500, y: 300 };
    drag.press(press);
    drag.placed(press, { x: 564, y: 25 });
    expect(drag.move({ x: 520, y: 290 }, 1.5)).toEqual({ x: 594, y: 10 });
    expect(drag.moved).toBe(true);
  });

  it("a click that shakes moves nothing, and keeps no new place", () => {
    const drag = new WindowDrag();
    const press = { x: 500, y: 300 };
    drag.press(press);
    drag.placed(press, { x: 564, y: 25 });
    expect(drag.move({ x: 501, y: 302 }, 1)).toBeNull();
    drag.release();
    expect(drag.moved).toBe(false);
  });

  it("never moves the window from an older press, before the app says where it is", () => {
    const drag = new WindowDrag();
    // The first click: from nowhere, the window jumped to the cursor, or off the screen.
    const first = { x: 500, y: 300 };
    drag.press(first);
    expect(drag.move({ x: 505, y: 305 }, 1)).toBeNull();
    drag.release();
    const second = { x: 900, y: 600 };
    drag.press(second);
    drag.placed(first, { x: 0, y: 0 });
    expect(drag.move({ x: 910, y: 610 }, 1)).toBeNull();
    drag.placed(second, { x: 564, y: 25 });
    expect(drag.move({ x: 910, y: 610 }, 1)).toEqual({ x: 574, y: 35 });
    drag.release();
    expect(drag.move({ x: 0, y: 0 }, 1)).toBeNull();
  });
});
