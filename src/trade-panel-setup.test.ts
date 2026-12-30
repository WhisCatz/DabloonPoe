import { afterEach, describe, expect, it, vi } from "vitest";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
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

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("TradePanel setup & header polish regressions", () => {
  it("renders TradePanel setup without a TDZ ReferenceError in immediate watchers", async () => {
    vi.stubGlobal("window", { addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => true });
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
    const { default: TradePanel } = await import("./components/TradePanel.vue");
    const item = parseItem(rareCrossbow)!;
    const app = createSSRApp({
      render: () => h(TradePanel, { item, league: "Standard" }),
    });
    const html = await renderToString(app, { modules: new Set() });
    expect(html).toContain(item.name!);
    expect(html).toContain("Prefixes");
  });

  it("keeps the league name centered between symmetric outer tracks in TitleBar", () => {
    expect(titleBarSource).toContain("grid-template-columns: minmax(max-content, 1fr) minmax(0, auto) minmax(max-content, 1fr);");
  });

  it("includes implicit in hidden secondary groups in TradePanel", () => {
    expect(tradePanelSource).toMatch(/SECONDARY_GROUPS\s*=\s*new Set<RowGroup>\(\[[^\]]*"implicit"/);
  });
});
