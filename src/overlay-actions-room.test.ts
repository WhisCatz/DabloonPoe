import { describe, expect, it } from "vitest";
import overlayView from "./views/OverlayView.vue?raw";

describe("unified overlay header bar", () => {
  it("mounts FrameOrnaments and the shared TitleBar in overlay mode instead of floating corner buttons", () => {
    expect(overlayView).toContain("<FrameOrnaments />");
    expect(overlayView).toContain("<TitleBar");
    expect(overlayView).toContain("overlay");
    expect(overlayView).not.toContain(`<div ref="actions" class="actions">`);
  });
});
