import { describe, expect, it } from "vitest";
import overlayView from "./views/OverlayView.vue?raw";

describe("room for the overlay's buttons", () => {
  it("is measured from the buttons actually shown, plus a gap", () => {
    expect(overlayView).toContain(`<div ref="actions" class="actions">`);
    // From the content's right edge to the first button: as many buttons as are shown (pin, close…).
    expect(overlayView).toMatch(/const first = actions\.value\?\.firstElementChild;/);
    expect(overlayView).toMatch(/contentRight - first\.getBoundingClientRect\(\)\.left\)\) \+ ACTIONS_GAP/);
    expect(overlayView).toContain("const ACTIONS_GAP = 8;");
    // Measured again whenever the overlay re-renders or the window changes size.
    expect(overlayView).toContain("onUpdated(measureActions);");
    expect(overlayView).toMatch(/window\.addEventListener\("resize", measureActions\)/);
    expect(overlayView).toMatch(/"--actions-room": `\$\{actionsRoom\.value\}px`/);
  });

  it("is kept free by the whole item header, the price check's subtitle included", () => {
    expect(overlayView).toContain(".panel :deep(.item-head) { padding-right: var(--actions-room, 10.2rem); }");
    expect(overlayView).toContain(".panel :deep(.item-head h2) { padding-right: 0; }");
    expect(overlayView).toContain(".panel :deep(h2) { padding-right: var(--actions-room, 10.2rem); }");
    expect(overlayView).toMatch(/\.error \{[^}]*padding: \S+ var\(--actions-room, 8\.4rem\)/);
    expect(overlayView).toContain("margin: 0 var(--actions-room, 8.4rem) 0.5rem 0");
  });
});
