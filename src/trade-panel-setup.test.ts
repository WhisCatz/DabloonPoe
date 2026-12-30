import { afterEach, describe, expect, it, vi } from "vitest";
import { createRenderer, h } from "vue";
import { parseItem } from "./item/parser";
import rareCrossbow from "./item/fixtures/rare-crossbow.txt?raw";
import titleBarSource from "./components/TitleBar.vue?raw";
import tradePanelSource from "./components/TradePanel.vue?raw";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(() => Promise.resolve(null)),
}));
vi.mock("@tauri-apps/plugin-opener", () => ({
  openUrl: vi.fn(() => Promise.resolve()),
}));

interface DummyNode {
  type: string;
  children: DummyNode[];
  parent: DummyNode | null;
  text?: string;
}

function makeDummyRenderer() {
  const create = (type: string, text?: string): DummyNode => ({ type, children: [], parent: null, text });
  const remove = (child: DummyNode) => {
    const p = child.parent;
    if (!p) return;
    const idx = p.children.indexOf(child);
    if (idx >= 0) p.children.splice(idx, 1);
    child.parent = null;
  };
  return createRenderer<DummyNode, DummyNode>({
    patchProp() {},
    insert(child, parent, anchor) {
      remove(child);
      child.parent = parent;
      const idx = anchor ? parent.children.indexOf(anchor) : -1;
      if (idx >= 0) parent.children.splice(idx, 0, child);
      else parent.children.push(child);
    },
    remove,
    createElement: (tag) => create(tag),
    createText: (text) => create("#text", text),
    createComment: (text) => create("#comment", text),
    setText(node, text) {
      node.text = text;
    },
    setElementText(node, text) {
      node.children = [];
      node.text = text;
    },
    parentNode: (node) => node.parent,
    nextSibling(node) {
      const p = node.parent;
      if (!p) return null;
      const idx = p.children.indexOf(node);
      return idx >= 0 && idx + 1 < p.children.length ? p.children[idx + 1]! : null;
    },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("TradePanel setup & header polish regressions", () => {
  it("mounts TradePanel without a TDZ ReferenceError in immediate watchers", async () => {
    vi.stubGlobal("window", { addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => true });
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
    const { default: TradePanel } = await import("./components/TradePanel.vue");
    const item = parseItem(rareCrossbow)!;
    const renderer = makeDummyRenderer();
    const root: DummyNode = { type: "root", children: [], parent: null };

    expect(() => {
      renderer.render(h(TradePanel, { item, league: "Standard" }), root);
    }).not.toThrow();

    // Unmount cleanly so onUnmounted clears the rate-limit interval.
    renderer.render(null, root);
  });

  it("keeps the league name centered between symmetric outer tracks in TitleBar", () => {
    expect(titleBarSource).toContain("grid-template-columns: minmax(max-content, 1fr) minmax(0, auto) minmax(max-content, 1fr);");
  });

  it("includes implicit in hidden secondary groups in TradePanel", () => {
    expect(tradePanelSource).toMatch(/SECONDARY_GROUPS\s*=\s*new Set<RowGroup>\(\[[^\]]*"implicit"/);
  });
});
