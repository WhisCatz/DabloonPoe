import { describe, expect, it } from "vitest";
import { frameOwner, type FrameColours } from "./frame-owner";
import overlayView from "./views/OverlayView.vue?raw";
import itemView from "./components/ItemView.vue?raw";
import tradePanel from "./components/TradePanel.vue?raw";

describe("overlay title colour", () => {
  const ITEM = Symbol("item");
  const TRADE = Symbol("trade");
  const orange = { grade: undefined, score: "#e08a1e" };

  it("survives switching between the item and its price check, both ways and repeatedly", () => {
    let shown: FrameColours = {};
    const frame = frameOwner((c) => (shown = c));
    frame.set(ITEM, orange);
    for (let i = 0; i < 3; i++) {
      // Vue: the price check mounts (its colours at once), then the item view's unmount hook runs.
      frame.set(TRADE, orange);
      frame.set(ITEM, null);
      expect(shown).toEqual(orange);
      frame.set(ITEM, orange);
      frame.set(TRADE, null);
      expect(shown).toEqual(orange);
    }
  });

  it("leaves no colour behind for a view without one, nor after the item goes away", () => {
    let shown: FrameColours = {};
    const frame = frameOwner((c) => (shown = c));
    frame.set(ITEM, orange);
    frame.set(ITEM, null); // A map check or market view replaces it: nothing of the old item stays.
    expect(shown).toEqual({});
    frame.set(TRADE, orange);
    frame.set(TRADE, { grade: undefined, score: undefined }); // Next item, no verdict: no tint.
    expect(shown).toEqual({ grade: undefined, score: undefined });
  });

  it("each view says when it leaves, and the overlay tells them apart", () => {
    for (const view of [itemView, tradePanel]) expect(view).toMatch(/onUnmounted\(\(\) => emit\("frame", null\)\)/);
    expect(overlayView).toMatch(/<TradePanel[\s\S]*?@frame="\(c\) => frame\.set\(TRADE_FRAME, c\)"/);
    expect(overlayView).toMatch(/<ItemView v-else-if[\s\S]*?@frame="\(c\) => frame\.set\(ITEM_FRAME, c\)"/);
    expect(overlayView).not.toMatch(/@frame="\(c\) => \(frameColours = c\)"/);
  });
});
