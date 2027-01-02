import { describe, expect, it } from "vitest";
import overlaySource from "./views/OverlayView.vue?raw";
import titleBar from "./components/TitleBar.vue?raw";
import overlayRust from "../src-tauri/src/overlay.rs?raw";

const overlayView = overlaySource.replace(/\r/g, "");

// The overlay's × (no component test tooling in this repo: checked on the source).
describe("overlay close button", () => {
  const buttons: string[] = [...(titleBar.match(/<button[\s\S]*?<\/button>/g) ?? [])];
  const close = buttons[buttons.length - 1] ?? "";

  it("is always there, last on the right, in the shared TitleBar every view renders", () => {
    expect(close).toContain('class="close"');
    expect(close).not.toContain("v-if");
    expect(overlayView).toContain("<TitleBar");
    expect(overlayView.indexOf("<TitleBar")).toBeLessThan(overlayView.indexOf("<ScreenReadView"));
  });

  it("looks like its neighbours, with a label, and turns red on hover", () => {
    expect(close).toContain('<AppIcon name="x" />');
    expect(close).toContain(':aria-label="t(\'Close\')"');
    expect(titleBar).toContain(".buttons button.close:hover { background: var(--close); color: var(--bad-text); }");
  });

  it("closes with hide(), without starting a move or a resize", () => {
    expect(overlayView).toContain('@close="hide"');
    expect(overlayView).toMatch(/const hide = \(\) => \{ invalidateWindowWork\(\); return invoke\("hide_overlay"\); \};/);
    expect(overlayView).toMatch(/closest\("button, [^"]*"\)\) return;/);
    const titleZ = Number(titleBar.match(/\.titlebar \{[\s\S]*?z-index:\s*(\d+)/)![1]);
    const resizeZ = Number(overlayView.match(/\.resize \{[^}]*z-index: (\d+)/)![1]);
    expect(titleZ).toBeGreaterThan(resizeZ);
  });

  it("leaves room for wrapping titles and tabs", () => {
    expect(overlayView).toMatch(/\.tabs \{ display: flex; flex-wrap: wrap;/);
    expect(overlayView).toContain(".panel :deep(h2) { overflow-wrap: break-word; }");
  });

  it("closes only the clicked window and forgets it was pinned", () => {
    expect(overlayRust).toMatch(/pub fn hide_overlay\(app: AppHandle, window: WebviewWindow\) \{\s*if is_current\(&app, &window\) \{\s*hide\(&app, "[^"]+"\);\s*\} else \{\s*close_left_behind\(&app, &window\);/);
    expect(overlayRust).toMatch(/pub fn hide\(app: &AppHandle, reason: &str\) \{[\s\S]*?state\.pinned\.store\(false/);
    expect(overlayView).toMatch(/"overlay-hidden", \(\{ payload \}\) => \{\s*if \(!forMe\(payload\)\) return;\s*invalidateWindowWork\(\);\s*pinned\.value = false;/);
  });

  it("is closed by the app alone, never by the page losing the focus", () => {
    // Every hide() of the page is a button's: the watcher decides the rest (overlay_watch.rs).
    expect(overlayView).toContain("const onBlur = () => keyboard.settle();");
    const callers = [...overlayView.matchAll(/^(?:async )?(?:function|const) (\w+)[^\n]*(?:\n(?!\}|(?:async )?(?:function|const) ).*)*?\bhide\(\)/gm)].map((m) => m[1]);
    expect(new Set(callers)).toEqual(new Set(["openOptions", "closeScreenRead", "toggleExpedition", "togglePricingGuide"]));
  });

  it("a change of content never opens it again nor starts another watch", () => {
    expect(overlayView).toMatch(/if \(!detached\.value\) return show\(true, undefined, \{ refit: true, inPlace: true \}\);/);
    expect(overlayRust).toMatch(/if how\.refit && !already_shown \{\s*return Ok\(\(\)\);/);
    const refitted = overlayRust.indexOf("return Ok(()); // On screen and watched already.");
    expect(refitted).toBeGreaterThan(0);
    expect(refitted).toBeLessThan(overlayRust.indexOf("generation.fetch_add(1, Ordering::SeqCst) + 1"));
  });

  it("says why it closed in the normal log", () => {
    expect(overlayRust).toContain('crate::log::line(format!("Overlay closed{view}: {reason}."))');
  });
});
