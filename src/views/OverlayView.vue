<!-- Lucide icons: ISC / Feather MIT; see public/lucide-LICENSE.txt. -->
<script setup lang="ts">
import TitleBar from "../components/TitleBar.vue";
import FrameOrnaments from "../components/FrameOrnaments.vue";
import { OverlayLifetime } from "../overlay-lifetime";
import { OverlayKeyboard } from "../overlay-keyboard";
import { WindowDrag } from "../window-drag";
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow, PhysicalPosition } from "@tauri-apps/api/window";
import { listen as tauriListen, type UnlistenFn } from "@tauri-apps/api/event";
import ItemView from "../components/ItemView.vue";
import { scoreSkipped } from "../item/item-rules";
import TradePanel from "../components/TradePanel.vue";
import type { CoreMode } from "../components/CoreModeSwitch.vue";
import ScreenReadView from "../components/ScreenReadView.vue";
import ExpeditionCheatsheet from "../components/ExpeditionCheatsheet.vue";
import PricingGuide from "../components/PricingGuide.vue";
import StashView from "../components/StashView.vue";
import FlipsView from "../components/FlipsView.vue";
import { profileRules, saveProfileRules } from "../profiles";
import { inList, matchNames, unpricedRewards, type ScreenLine } from "../item/screen-read";
import { inTooltip, wellNotes } from "../item/screen-base";
import { hasModPool, readTiers, screenItem, tierColumnX, tierRankFor } from "../item/screen-families";
import { expeditionLabelText, expeditionRightX, matchExpeditionLines } from "../item/expedition";
import { screenMessage } from "../screen-message";
import MarketView from "../components/MarketView.vue";
import RecentStrip from "../components/RecentStrip.vue";
import { pushRecentItem, recentItemKey, type RecentItemEntry } from "../recent-items";
import { marketName } from "../item/market";
import type { ParsedItem } from "../item/parser";
import { canPriceCheck } from "../item/gem-trade";
import { readItem } from "../mod-data";
import { t } from "../i18n";
import { debugState, watchDebugState } from "../debug";
import type { ItemCopyEvent, StashScanEvent } from "../events";
import { applyTextColors, getSettings, saveSettings, type Settings } from "../settings";
import { priceLabel, prices, refreshPrices } from "../prices";
import { buildOnTabBadges, loadStashStore, recordStashScan, scannedTabCount, stashState, tryLearnSlotFromCopy } from "../stash-value";
import { followLeague, LEAGUE_UNKNOWN } from "../league";
import { modData } from "../mod-data";
import { UNKNOWN_BASE, tradeSearch, tradeUrl, upgradeSearch } from "../item/trade";
import { debugLog } from "../debug";
import { openUrl } from "@tauri-apps/plugin-opener";
import { frameOwner } from "../frame-owner";

type ResizeDirection = Parameters<ReturnType<typeof getCurrentWindow>["startResizeDragging"]>[0];

/** Default width of one column, in CSS pixels, at scale 1. */
const COLUMN_WIDTH = 520;
const BASE_FONT_SIZE = 15;
const RESIZE_EDGES: ResizeDirection[] = [
  "North", "South", "East", "West", "NorthEast", "NorthWest", "SouthEast", "SouthWest",
];

const item = ref<ParsedItem | null>(null);
/**
 * The last item copied that can get modifiers (kept when a later copy fails, or is currency
 * such as an omen): the screen read uses it when the item on screen can't be read.
 */
const lastItem = ref<ParsedItem | null>(null);
/** The item checked a screen read may be about: the one shown if it can get modifiers, else the last. */
const tierItem = computed(() => screenItem(item.value, lastItem.value, modData));
/** The copied text of the item shown (saved as "my gear" on request). */
const itemText = ref("");
const recentItems = ref<RecentItemEntry[]>([]);
const activeRecentKey = computed(() => (itemText.value ? recentItemKey(itemText.value) : ""));
/** The shown item's colours (most frequent tier mark, gear score verdict), for the title bar or border. */
const frameColours = ref<{ grade?: string; score?: string }>({});
/** Only the view that set the colours clears them (the next view sends its own first). */
const frame = frameOwner((c) => (frameColours.value = c));
const ITEM_FRAME = Symbol("item");
const TRADE_FRAME = Symbol("price check");
/** The colour each spot gets, as the options place them. */
const frameAt = (spot: "title" | "border") => {
  const ic = settings.value?.itemCheck;
  if (ic?.gradeFrame === spot && frameColours.value.grade) return frameColours.value.grade;
  if (ic?.scoreFrame === spot && frameColours.value.score) return frameColours.value.score;
  return undefined;
};
/** Opened with the compare shortcut: the comparison is shown at once. */
const compareNow = ref(false);
/** "This is my gear": the copied item saved in the settings, by hand only. */
async function saveGear(slot: string, text: string | null) {
  settings.value = await saveSettings({ myGear: { [slot]: text || null } });
}
async function resetGear() {
  const slots = Object.keys((await getSettings()).myGear ?? {});
  if (!slots.length) return;
  settings.value = await saveSettings({ myGear: Object.fromEntries(slots.map((s) => [s, null])) });
}
async function selectProfile(active: number) {
  settings.value = await saveSettings({ mapCheck: { active } });
}
const savedGearCount = computed(() =>
  Object.entries(settings.value?.myGear ?? {}).filter(([slot, text]) => Boolean(text) && slot !== "Weapon 2" && slot !== "Offhand 2").length,
);
// Each item shown: prices refreshed if they're over an hour old (one request at most).
watch(item, () => {
  if (settings.value?.prices) refreshPrices(settings.value.prices);
});
const error = ref<string | null>(null);
const panel = ref<HTMLElement | null>(null);
const settings = ref<Settings | null>(null);
watch(() => settings.value?.textColors, applyTextColors, { immediate: true, deep: true });
// The panes let the game show through as much as the user chose (theme.css: --lead, --pane…).
watch(() => settings.value?.overlay.opacity ?? 0.95, (opacity) => document.documentElement.style.setProperty("--glass", `${Math.round(opacity * 100)}%`), { immediate: true });
const columns = ref(1);
const pinned = ref(false);
/** Equipment, jewels and flasks: the items the trade search knows how to describe. */
/** Currency, essences, fragments…: priced by name (poe.ninja, the exchange), not searched by modifiers. */
const market = computed(() => (item.value ? marketName(item.value, modData, prices.snapshot?.values) : undefined));
const tradeable = computed(() => {
  const i = item.value;
  return !!i && canPriceCheck(i) && !market.value;
});
/** Set once pinned: the user owns the window's position and size until it closes. */
const detached = ref(false);
/** Size of text and columns; saved when the user resizes the overlay (pinned or not). */
const zoom = ref(1);
const dragging = ref(false);
/** The price check is shown instead of the mods. */
const tradeMode = ref(false);
/** The Stash Value tab is shown in the overlay. */
const stashMode = ref(false);
/** The Currency Flips tab is shown in the overlay. */
const flipsMode = ref(false);
/** A screen read shown (the screen read shortcut), over the item. */
let ocrRevision = 0;
const screenRead = ref<{ lines: ScreenLine[]; error: string | null } | null>(null);
/** Expedition cheatsheet popup shown (its optional shortcut). */
const expeditionOpen = ref(false);
/** Pricing quick guide reminder popup shown (its optional shortcut). */
const pricingGuideOpen = ref(false);
const guidePopupOpen = computed(() => expeditionOpen.value || pricingGuideOpen.value);
/** The league searched (the one chosen at the top of the options, or the current one); "" while unknown. */
const leagues = followLeague(
  () => (settings.value ? (settings.value.prices?.league ?? "") : undefined),
  () => refreshPrices(settings.value?.prices),
);
const league = leagues.league;
const stashLeague = computed(() => league.value || prices.snapshot?.league || "");
const stashCount = computed(() => scannedTabCount(stashLeague.value));
/** Before a search on the trade site: without a league, says so and nothing opens. */
async function leagueKnown(): Promise<boolean> {
  if (await leagues.resolve()) return true;
  error.value = t(LEAGUE_UNKNOWN);
  onLayout();
  return false;
}
watch(league, (name) => {
  if (!name || error.value !== t(LEAGUE_UNKNOWN)) return;
  error.value = null;
  onLayout();
});

/** Trade, Comparison, Gear, Stash, and Flips share one fixed workspace size so tab switching never resizes or flickers. */
const isCoreWorkspace = computed(() => stashMode.value || flipsMode.value || (!!item.value && !market.value && !screenRead.value && !guidePopupOpen.value));
const TRADE_WIDTH = 780;
const EXPEDITION_WIDTH = 580;

/** Unscaled width of the content. */
const contentWidth = () =>
  guidePopupOpen.value ? EXPEDITION_WIDTH : isCoreWorkspace.value ? TRADE_WIDTH : COLUMN_WIDTH * columns.value;

const savedScale = () => settings.value?.overlay.scale ?? 1;

const panelStyle = computed(() => ({
  width: detached.value ? "100vw" : `${contentWidth() * zoom.value}px`,
  height: detached.value || isCoreWorkspace.value || guidePopupOpen.value ? "100vh" : undefined,
  fontSize: `${BASE_FONT_SIZE * zoom.value}px`,
  ...(frameAt("title") ? { "--head-tint": frameAt("title") } : {}),
  ...(frameAt("border") ? { "--frame": frameAt("border") } : {}),
}));

/** Full height of the panel content, borders included, without scrolling. */
function measure(): number {
  const el = panel.value;
  if (!el) return 200;
  return Math.ceil(el.scrollHeight + (el.offsetHeight - el.clientHeight)) + 1;
}

/** The overlay is on screen. */
const shown = ref(false);
const lifetime = new OverlayLifetime();
// Pending registrations belong to this component even when they finish after HMR.
function listen<T>(...args: Parameters<typeof tauriListen<T>>) {
  return lifetime.track(tauriListen<T>(...args));
}

/** Resizes made by the app itself (fitting the content) aren't the user's: ignored until then. */
let autoResizeUntil = 0;
const markAutoResize = () => (autoResizeUntil = performance.now() + 600);
/** Where the app last put the overlay, to tell whether the user's resize moved it. */
let placedAt: { x: number; y: number } | null = null;
/** refit: only the content changed; inPlace: the window stays where it is; besideX/autoPin: Stash scan placement. */
interface How { refit?: boolean; inPlace?: boolean; besideX?: number; autoPin?: boolean }
/** Being opened, and not placed yet: a change of content that overtakes the opening opens it in its stead. */
let opening = false;
async function fitWindow(contentWidth: number, contentHeight: number, how: How, ticket = lifetime.ticket(), ocrSession?: number) {
  if (!lifetime.current(ticket)) return;
  markAutoResize();
  const asked = opening ? { besideX: how.besideX, autoPin: how.autoPin } : how;
  opening = false;
  await invoke("show_overlay", { contentWidth, contentHeight, ocrSession, how: { ...asked, stays: false } });
  if (how.autoPin) {
    pinned.value = true;
    detached.value = true;
  }
  const pos = await getCurrentWindow().outerPosition();
  placedAt = { x: pos.x, y: pos.y };
}

/**
 * keepColumns: a refit while the user works in the overlay keeps its width, so what they click stays under the cursor.
 * how.refit: only for an overlay already on screen (one closed meanwhile isn't opened again).
 */
async function show(keepColumns = false, ocrSession?: number, how: How = {}) {
  const ticket = lifetime.open();
  if (!lifetime.current(ticket)) return;
  shown.value = true;
  if (!how.refit) opening = true;
  if (pinned.value) {
    opening = false;
    // Pinned: keep the user's position, size and layout (the backend ignores the size).
    await invoke("show_overlay", { contentWidth: window.innerWidth, contentHeight: window.innerHeight, ocrSession, how: { ...how, stays: false } });
    return;
  }
  detached.value = false;
  zoom.value = savedScale();
  if (!keepColumns) columns.value = 1;
  await nextTick();
  const maxHeight = await invoke<number>("overlay_max_height");
  if (!lifetime.current(ticket)) return;
  if (isCoreWorkspace.value) {
    const tradeHeight = Math.min(maxHeight, Math.max(460, Math.round(maxHeight * 0.62)));
    await fitWindow(contentWidth() * zoom.value, tradeHeight, how, ticket, ocrSession);
    return;
  }
  if (guidePopupOpen.value) {
    const expeditionHeight = Math.min(maxHeight, Math.max(540, Math.round(maxHeight * 0.64)));
    await fitWindow(contentWidth() * zoom.value, expeditionHeight, how, ticket, ocrSession);
    return;
  }
  let height = measure();
  if (height > maxHeight && settings.value?.overlay.twoColumns !== false && !guidePopupOpen.value) {
    // Too tall for the game window: prefixes and suffixes side by side.
    columns.value = 2;
    await nextTick();
    height = measure();
  }
  await fitWindow(contentWidth() * zoom.value, Math.min(height, maxHeight), how, ticket, ocrSession);
}

let saveTimer: number | undefined;
/**
 * The window was resized. By the user (from its edges, pinned or not): the text follows the
 * width, and the size is saved once they stop. Not pinned, the height then fits the content again.
 */
let lastResizeWidth = 0;
function onResize() {
  // Only the user resizes a shown overlay: programmatic refits/height adjustments never change scale.
  if (!shown.value || performance.now() < autoResizeUntil) {
    lastResizeWidth = window.innerWidth;
    return;
  }
  if (lastResizeWidth > 0 && Math.abs(window.innerWidth - lastResizeWidth) < 2) return;
  lastResizeWidth = window.innerWidth;
  zoom.value = window.innerWidth / contentWidth();
  window.clearTimeout(saveTimer);
  const ticket = lifetime.ticket();
  saveTimer = window.setTimeout(async () => {
    if (!lifetime.current(ticket)) return;
    const fresh = await getSettings();
    if (!lifetime.current(ticket)) return;
    if (Number.isFinite(zoom.value) && Math.abs(fresh.overlay.scale - zoom.value) > 0.01) {
      settings.value = await saveSettings({ overlay: { scale: zoom.value } });
    }
    // Resizing from the top or left edges moves the window too.
    const pos = await getCurrentWindow().outerPosition();
    if (!lifetime.current(ticket)) return;
    if (detached.value || !placedAt || pos.x !== placedAt.x || pos.y !== placedAt.y) await invoke("remember_overlay_position");
    if (!detached.value && shown.value) await show();
  }, 400);
}

// Dragging the overlay (from anywhere except its buttons). Done by hand so the
// "move" cursor only shows while the mouse button is down.
const drag = new WindowDrag();
async function onPointerDown(e: PointerEvent) {
  // Controls keep their own drag (sliders, number boxes, checkboxes, scrollbars…): only the rest moves the window.
  if (e.button !== 0 || (e.target as HTMLElement).closest("button, [role='button'], input, select, textarea, label, a, .rule-click, .list-body")) return;
  panel.value?.setPointerCapture(e.pointerId);
  dragging.value = true;
  const at = { x: e.screenX, y: e.screenY };
  drag.press(at);
  drag.placed(at, await getCurrentWindow().outerPosition());
}
let moveFrame = 0;
function onPointerMove(e: PointerEvent) {
  const to = dragging.value && drag.move({ x: e.screenX, y: e.screenY }, window.devicePixelRatio);
  if (!to) return;
  cancelAnimationFrame(moveFrame);
  moveFrame = requestAnimationFrame(() => getCurrentWindow().setPosition(new PhysicalPosition(to.x, to.y)));
}
function onPointerUp(e: PointerEvent) {
  if (!dragging.value) return;
  dragging.value = false;
  drag.release();
  panel.value?.releasePointerCapture(e.pointerId);
  // Remember where the user put it, once the last move has been applied.
  if (drag.moved) requestAnimationFrame(() => setTimeout(() => invoke("remember_overlay_position"), 50));
}

function startResize(direction: ResizeDirection) {
  getCurrentWindow().startResizeDragging(direction);
}

function invalidateWindowWork() {
  lifetime.close();
  shown.value = opening = false;
  keyboard.closed();
  // What was typed counts (its change event), and the next click in the box takes the keyboard again.
  (document.activeElement as HTMLElement | null)?.blur?.();
  window.clearTimeout(saveTimer);
}
const hide = () => { invalidateWindowWork(); return invoke("hide_overlay"); };
/** Gear button: closes the overlay and opens the options in the main window. */
async function openOptions(search?: string) {
  await hide();
  await invoke("open_options", { search: search ?? null });
}

/** Height of the content alone, even when the window is taller (pinned: the panel fills it). */
function naturalHeight(): number {
  const el = panel.value;
  if (!el) return window.innerHeight;
  const height = el.style.height;
  el.style.height = "auto";
  const natural = measure();
  el.style.height = height;
  return natural;
}

/**
 * The content changed size (currency bar, picked currency): fit the window again. Pinned, only
 * its height follows, as far as the game window allows; its place and width stay the user's.
 */
async function onLayout() {
  if (!shown.value || (!item.value && !guidePopupOpen.value && !stashMode.value && !flipsMode.value)) return;
  if (!detached.value) return show(true, undefined, { refit: true, inPlace: true });
  markAutoResize();
  await invoke("fit_overlay_height", { contentHeight: naturalHeight(), stays: false });
}

/** A tooltip taller than the window: grow it (down to the game's height), then back. */
async function onTooltipSpace(event: Event) {
  if (!shown.value || detached.value || !item.value) return;
  const ticket = lifetime.ticket();
  const wanted = (event as CustomEvent<{ height: number }>).detail.height;
  const maxHeight = await invoke<number>("overlay_max_height");
  if (!lifetime.current(ticket)) return;
  const height = Math.min(Math.max(measure(), wanted), maxHeight);
  if (Math.abs(height - window.innerHeight) < 2) return;
  await fitWindow(window.innerWidth, height, { refit: true }, ticket);
}
/** See OverlayKeyboard. A list keeps the keyboard after a box: giving it back would close the list. */
const TYPED = "input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea";
const LIST = "select";
const isA = (el: EventTarget | null, kind: string) => !!(el as Element | null)?.matches?.(kind);
const keyboard = new OverlayKeyboard({
  send: (on) => { invoke("overlay_keyboard", { on }).catch(() => {}); },
  inFront: () => document.hasFocus(),
  inBox: () => isA(document.activeElement, `${TYPED}, ${LIST}`),
});
let unlistenReopen: (() => void) | undefined;
/** A click in a box to type in: the window isn't active yet, so this comes before any focus. */
function onPointerDownType(e: PointerEvent) {
  if ((e.target as Element | null)?.closest?.(TYPED)) keyboard.take();
}
function onFocusIn(e: FocusEvent) {
  if (isA(e.target, TYPED)) keyboard.take();
}
const onFocusOut = (e: FocusEvent) => keyboard.leave(isA(e.relatedTarget, `${TYPED}, ${LIST}`));
/** Chosen in a list after typing: nothing is typed any more. */
function onListChange(e: Event) {
  if (keyboard.typing && isA(e.target, LIST)) (e.target as HTMLElement).blur();
}
const onBlur = () => keyboard.settle();
/** A box can go from the page with the focus in it (a name picked, a rename done), without a word. */
const boxes = new MutationObserver(() => {
  if (keyboard.typing && !isA(document.activeElement, `${TYPED}, ${LIST}`)) keyboard.settle();
});

async function togglePin() {
  pinned.value = !pinned.value;
  if (pinned.value) detached.value = true;
  await invoke("set_overlay_pinned", { pinned: pinned.value });
}

/** Several overlay windows can be open (pinned ones stay): each event says which one it is for. */
const myLabel = (() => {
  try {
    return getCurrentWindow().label;
  } catch {
    return "overlay";
  }
})();
const forMe = (target?: string | null) => !target || target === myLabel;

const unlisteners: UnlistenFn[] = [];
onMounted(async () => {
  watchDebugState();
  void loadStashStore();
  document.documentElement.classList.add("overlay");
  window.addEventListener("blur", onBlur);
  window.addEventListener("focusin", onFocusIn);
  // Back from the options or help opened with the gear or "?": the same item, as it was.
  listen("reopen-overlay", () => (item.value || guidePopupOpen.value || stashMode.value || flipsMode.value) && show(true)).then((u) => (unlistenReopen = u));
  window.addEventListener("pointerdown", onPointerDownType, true);
  window.addEventListener("focusout", onFocusOut);
  window.addEventListener("change", onListChange);
  if (panel.value) boxes.observe(panel.value, { childList: true, subtree: true });
  window.addEventListener("resize", onResize);
  window.addEventListener("tooltip-space", onTooltipSpace);
  settings.value = await getSettings();
  leagues.check();
  refreshPrices(settings.value.prices);
  unlisteners.push(
    await listen<Settings>("settings-changed", ({ payload }) => {
      settings.value = payload;
      leagues.check();
      refreshPrices(payload.prices);
    }),
  );
  unlisteners.push(
    await listen<string | null>("overlay-hidden", ({ payload }) => {
      if (!forMe(payload)) return;
      invalidateWindowWork();
      pinned.value = false;
      detached.value = false;
      dragging.value = false;
    }),
  );
  unlisteners.push(await listen("ocr-cancelled", () => { ocrRevision++; screenRead.value = null; }));
  unlisteners.push(
    await listen<{ window: string }>("expedition-cheatsheet", ({ payload }) => {
      if (!forMe(payload.window)) return;
      toggleExpedition();
    }),
  );
  unlisteners.push(
    await listen<{ window: string }>("pricing-guide", ({ payload }) => {
      if (!forMe(payload.window)) return;
      togglePricingGuide();
    }),
  );
  unlisteners.push(
    await listen<StashScanEvent>("stash-scan", async ({ payload }) => {
      if (!forMe(payload.window)) return;
      await loadStashStore();
      if (settings.value?.prices) await refreshPrices(settings.value.prices);
      const sv = settings.value?.stashValue;
      if (payload.error) {
        stashState.lastScanNotice = payload.error;
      } else if (payload.result) {
        const matched = await recordStashScan(stashLeague.value, payload.result, Date.now(), prices.snapshot);
        const badgeMode = sv?.badges ?? "unit";
        if (matched && badgeMode !== "off") {
          const labels = buildOnTabBadges(
            payload.result,
            stashState.store.learned,
            prices.snapshot,
            badgeMode,
            sv?.minChaos ?? 1,
          );
          if (labels.length > 0) {
            await invoke("show_labels", {
              session: payload.session,
              labels,
              names: labels.map((l) => l.text),
            }).catch(() => {});
          }
        }
      }
      const openPanel = sv?.openAndPin !== false;
      if (openPanel || (shown.value && stashMode.value)) {
        expeditionOpen.value = false;
        pricingGuideOpen.value = false;
        screenRead.value = null;
        tradeMode.value = false;
        flipsMode.value = false;
        stashMode.value = true;
        error.value = null;
        await show(false, undefined, {
          besideX: payload.result?.stashRightPx,
          autoPin: openPanel,
        });
      }
    }),
  );
  unlisteners.push(
    await listen<{ lines: ScreenLine[]; error: string | null; window: string; auto: boolean; session: number }>("screen-read", async ({ payload }) => {
      if (!forMe(payload.window)) return;
      const revision = ocrRevision;
      // Read again by itself (the page changed): new labels, or none; never the panel.
      if (payload.auto) {
        if (
          !(await showExpeditionLabels(payload.lines, payload.session, true)) &&
          !(await showPriceLabels(payload.lines, true, payload.session)) &&
          !(await showTierLabels(payload.lines, payload.session)) &&
          !(await showExpeditionLabels(payload.lines, payload.session, false))
        ) invoke("hide_labels").catch(() => {});
        return;
      }
      if (revision !== ocrRevision) return;
      // Uncharted Waters parchment rumours first (so "Expedition Logbook" doesn't hide them).
      if (await showExpeditionLabels(payload.lines, payload.session, true)) return;
      // Priced items on screen (the Runeshape tome's runes…): their prices beside each line,
      // over the game, instead of this panel.
      if (await showPriceLabels(payload.lines, false, payload.session)) return;
      // The Well of Souls' options: the tier of each, beside its line on screen.
      if (await showTierLabels(payload.lines, payload.session)) return;
      // Standalone non-parchment Expedition screens (fallback after prices & tiers).
      if (await showExpeditionLabels(payload.lines, payload.session, false)) return;
      if (revision !== ocrRevision) return;
      expeditionOpen.value = false;
      pricingGuideOpen.value = false;
      stashMode.value = false;
      flipsMode.value = false;
      screenRead.value = { lines: payload.lines, error: payload.error };
      tradeMode.value = false;
      error.value = null;
      show(false, payload.session);
    }),
  );
  unlisteners.push(
    await listen<ItemCopyEvent>("item-copy", async ({ payload }) => {
      if (!forMe(payload.window)) return;
      expeditionOpen.value = false;
      pricingGuideOpen.value = false;
      stashMode.value = false;
      flipsMode.value = false;
      screenRead.value = null;
      if (payload.status === "copied") {
        item.value = readItem(payload.text);
        if (item.value) {
          recentItems.value = pushRecentItem(recentItems.value, item.value, payload.text);
          const learnedName = item.value.name || item.value.baseType;
          if (learnedName && payload.cursor) {
            void tryLearnSlotFromCopy(stashLeague.value, learnedName, payload.cursor, prices.snapshot);
          }
        }
        if (item.value && hasModPool(item.value, modData)) lastItem.value = item.value;
        itemText.value = payload.text;
        error.value = item.value ? null : t("This text is not a Path of Exile 2 item.");
        tradeMode.value = payload.trade === "panel" && !!item.value && (tradeable.value || !!market.value);
        compareNow.value = payload.trade === "compare";
        if (payload.trade === "site" && item.value && tradeable.value) searchTrade();
      } else if (item.value && shown.value) {
        return;
      } else {
        item.value = null;
        error.value = payload.error;
      }
      show();
    }),
  );
  // Listening: checks can be sent to this window.
  invoke("overlay_ready").catch(() => {});
});
onUnmounted(() => {
  leagues.stop();
  lifetime.dispose();
  invalidateWindowWork();
  unlisteners.forEach((unlisten) => unlisten());
  window.removeEventListener("blur", onBlur);
  window.removeEventListener("focusin", onFocusIn);
  unlistenReopen?.();
  window.removeEventListener("pointerdown", onPointerDownType, true);
  window.removeEventListener("focusout", onFocusOut);
  window.removeEventListener("change", onListChange);
  boxes.disconnect();
  window.removeEventListener("resize", onResize);
  window.removeEventListener("tooltip-space", onTooltipSpace);
});

/**
 * Price labels beside the priced items a screen read found, over the game (labels window).
 * False when there's none: the screen read panel shows the modifiers instead.
 */
type PriceTag = { x: number; y: number; height: number; text: string; muted: boolean; key: string; value?: number };
/** The labels last put (without the note), to keep a line one read misses (read again: same page). */
let lastTags: PriceTag[] = [];
async function showPriceLabels(lines: ScreenLine[], again = false, session?: number): Promise<boolean> {
  const units = settings.value?.prices?.enabled ? settings.value.prices.units : [];
  const values = prices.snapshot?.values;
  if (!values || !units.length) return false;
  const matched = matchNames(lines, Object.keys(values));
  const rewards = unpricedRewards(lines, matched);
  if (!matched.length && !rewards.length) return false;
  // The list's lines only: not a name read elsewhere on screen (the minimap…).
  const kept = new Set<object>(inList<{ x: number; y: number; width: number; height: number }>([...matched, ...rewards]));
  const found = matched.filter((m) => kept.has(m));
  const unpriced = rewards.filter((l) => kept.has(l));
  if (!found.length && !unpriced.length) return false;
  const tags: PriceTag[] = [
    ...found.map((m) => ({ x: m.x + m.width, y: m.y, height: m.height, text: priceLabel(m.name, units, m.count) || "?", muted: false, key: m.name, value: values[m.name] === undefined ? undefined : values[m.name] * m.count })),
    // Rewards poe.ninja has no price for (named skill and support gems…): said so, greyed.
    ...unpriced.map((l) => ({ x: l.x + l.width, y: l.y, height: l.height, text: /^(skill|support)\s*[:;]/i.test(l.text.trim()) ? "no economy quote" : t("no price"), muted: true, key: l.text })),
  ];
  // Read again on the same page (most lines found again): a line this read missed keeps its
  // label, so it doesn't blink on and off from one read to the next.
  const keys = new Set(tags.map((tag) => tag.key));
  if (again && lastTags.filter((tag) => keys.has(tag.key)).length * 2 >= lastTags.length) {
    for (const old of lastTags) {
      if (!tags.some((tag) => Math.abs(tag.y - old.y) < old.height)) tags.push(old);
    }
  }
  lastTags = tags;
  // The most expensive line stands out (Options → Experimental), when there are several.
  const priced = tags.filter((tag) => tag.value !== undefined);
  const highest = settings.value?.screenReadBest && priced.length > 1 ? Math.max(...priced.map((tag) => tag.value!)) : undefined;
  const labels: { x: number; y: number; height: number; text: string; muted: boolean; best?: boolean }[] = tags.map(({ x, y, height, text, muted, value }) => ({
    x, y, height, text, muted, best: highest !== undefined && value === highest,
  }));
  try {
    await invoke("show_labels", { session, labels, names: [...found.map((m) => m.name), ...unpriced.map(l=>l.text)] });
    return true;
  } catch {
    // A rejected label session must never fall back to reopening the OCR panel.
    return true;
  }
}

/**
 * Expedition rumors / unique maps / bosses / sagas read on screen: rating chip + map/mod beside each line.
 * False when none matched.
 */
async function showExpeditionLabels(lines: ScreenLine[], session?: number, parchmentOnly = false): Promise<boolean> {
  const matched = matchExpeditionLines(lines, { parchmentOnly });
  if (!matched.length) return false;
  const rightX = expeditionRightX(lines, matched);
  const labels = matched.map((m) => ({
    x: rightX,
    y: m.y,
    height: m.height,
    text: expeditionLabelText(m.entry),
    muted: false,
    best: m.entry.rating === "S+",
    ...(m.entry.rating ? { rank: m.entry.rating } : {}),
  }));
  try {
    await invoke("show_labels", { session, labels, names: matched.map((m) => m.text) });
    return true;
  } catch {
    // A rejected label session must never fall back to reopening the OCR panel.
    return true;
  }
}

/**
 * Modifiers read on screen (the Well of Souls' options): clean tier ("T2") + optional native
 * stat rank ("S+", "S", "A", "B") aligned on the far-right of each option. False when no
 * modifier was recognised.
 */
async function showTierLabels(lines: ScreenLine[], session?: number): Promise<boolean> {
  // The item's tooltip may be on screen too: only the lines under its "Well of Souls" note.
  const notes = wellNotes(lines);
  const top = Math.min(...notes.map((n) => n.y));
  const { target, matches } = readTiers(tierItem.value, lines, modData);
  const found = matches.filter((m) => (m.rank || m.unsure) && (!notes.length || (m.y > top && !notes.some((n) => inTooltip(m, n)))));
  if (!found.length) return false;
  const ranks = found.flatMap((m) => m.rank ?? []);
  const rightX = tierColumnX(found);
  const activeRules = settings.value?.itemCheck?.enabled !== false ? profileRules(settings.value) : undefined;
  const labels: { x: number; y: number; height: number; text: string; muted: boolean; best?: boolean; rank?: string }[] = found.map((m) => {
    const statRank = tierRankFor(m, target, activeRules, modData);
    return {
      x: rightX,
      y: m.y,
      height: m.height,
      text: m.rank ? `T${m.rank}` : "T?",
      muted: !m.rank,
      best: ranks.length > 1 && m.rank === Math.min(...ranks),
      ...(statRank ? { rank: statRank } : {}),
    };
  });
  const topLine = [...found].sort((a, b) => a.y - b.y)[0];
  const message = screenMessage(target, found, settings.value);
  if (message) {
    labels.push({
      x: message.kind === "unknown" ? topLine.x : rightX,
      y: Math.round(topLine.y - topLine.height * 1.4),
      height: topLine.height,
      text: message.text,
      muted: message.kind !== "unknown",
    });
  }
  try {
    await invoke("show_labels", { session, labels, names: found.map((m) => m.text) });
    return true;
  } catch {
    // A rejected label session must never fall back to reopening the OCR panel.
    return true;
  }
}

/** Back from a screen read: the item again, or nothing to show. */
async function closeScreenRead() {
  screenRead.value = null;
  if (!item.value) return hide();
  await nextTick();
  onLayout();
}

/** Toggles the Expedition cheatsheet overlay from its optional shortcut. */
function toggleExpedition() {
  if (shown.value && expeditionOpen.value) {
    expeditionOpen.value = false;
    return hide();
  }
  expeditionOpen.value = true;
  pricingGuideOpen.value = false;
  stashMode.value = false;
  flipsMode.value = false;
  screenRead.value = null;
  tradeMode.value = false;
  error.value = null;
  show();
}

/** Toggles the Pricing Quick Guide reminder overlay from its optional shortcut. */
function togglePricingGuide() {
  if (shown.value && pricingGuideOpen.value) {
    pricingGuideOpen.value = false;
    return hide();
  }
  pricingGuideOpen.value = true;
  expeditionOpen.value = false;
  stashMode.value = false;
  flipsMode.value = false;
  screenRead.value = null;
  tradeMode.value = false;
  error.value = null;
  show();
}

const itemStartMode = ref<"comparison" | "gear" | undefined>(undefined);
function onSwitchMode(mode: CoreMode) {
  if (mode === "stash") {
    stashMode.value = true;
    flipsMode.value = false;
    tradeMode.value = false;
    compareNow.value = false;
    nextTick(() => onLayout());
    return;
  }
  if (mode === "flips") {
    flipsMode.value = true;
    stashMode.value = false;
    tradeMode.value = false;
    compareNow.value = false;
    nextTick(() => onLayout());
    return;
  }
  if (!item.value) return;
  stashMode.value = false;
  flipsMode.value = false;
  if (mode === "trade") {
    itemStartMode.value = undefined;
    compareNow.value = false;
    tradeMode.value = true;
  } else if (mode === "comparison") {
    itemStartMode.value = "comparison";
    compareNow.value = true;
    tradeMode.value = false;
  } else {
    itemStartMode.value = "gear";
    compareNow.value = false;
    tradeMode.value = false;
  }
  nextTick(() => onLayout());
}

function selectRecent(entry: RecentItemEntry) {
  expeditionOpen.value = false;
  pricingGuideOpen.value = false;
  stashMode.value = false;
  flipsMode.value = false;
  screenRead.value = null;
  item.value = entry.item;
  itemText.value = entry.text;
  error.value = null;
  if (hasModPool(entry.item, modData)) lastItem.value = entry.item;
  const isMarket = !!marketName(entry.item, modData, prices.snapshot?.values);
  const isTradeable = canPriceCheck(entry.item) && !isMarket;
  tradeMode.value = isTradeable && itemStartMode.value !== "comparison" && itemStartMode.value !== "gear";
  nextTick(() => onLayout());
}

/** Opens the item's search on the official trade site with the usual ticks (Alt + T). */
async function searchTrade() {
  if (!item.value || !(await leagueKnown()) || !item.value) return;
  const search = tradeSearch(item.value, modData, settings.value?.trade);
  if (!search.found.searchable) {
    error.value = t(UNKNOWN_BASE);
    return;
  }
  const unknown = search.found.unknown;
  debugLog(`trade search in ${league.value}: ${JSON.stringify(search.query)}${unknown.length ? ` (not on the trade site: ${unknown.join(" | ")})` : ""}`);
  await openUrl(tradeUrl(search.query, league.value));
}

/** Opens an upgrade search on the official trade site for a saved gear item. */
async function findGearUpgrade(text: string) {
  const parsed = readItem(text);
  if (!parsed || !(await leagueKnown())) return;
  const search = upgradeSearch(
    parsed,
    modData,
    settings.value?.trade,
    profileRules(settings.value),
    settings.value?.itemCheck?.upgradeMinPercent,
  );
  if (!search.found.searchable) {
    error.value = t(UNKNOWN_BASE);
    onLayout();
    return;
  }
  const unknown = search.found.unknown;
  debugLog(`upgrade search in ${league.value}: ${JSON.stringify(search.query)}${unknown.length ? ` (not on the trade site: ${unknown.join(" | ")})` : ""}`);
  await openUrl(tradeUrl(search.query, league.value));
}
</script>

<template>
  <div
    ref="panel"
    class="panel"
    :class="{ pinned, detached, dragging, trade: isCoreWorkspace || guidePopupOpen }"
    :style="panelStyle"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
  >
    <FrameOrnaments />
    <span v-if="debugState.recording" class="recording" :title="t('Recording a problem')"></span>
    <TitleBar
      overlay
      :league="league"
      :pinned="pinned"
      :missing-account="!!settings && !settings.trade?.account?.trim()"
      @toggle-pin="togglePin"
      @toggle-options="openOptions()"
      @close="hide"
    />
    <p v-if="error" class="error">{{ error }}</p>
    <ExpeditionCheatsheet v-if="expeditionOpen" @layout="onLayout" />
    <PricingGuide
      v-else-if="pricingGuideOpen"
      standalone
      :has-session="!!settings?.trade?.poesessid?.trim()"
      @open-option="openOptions"
      @layout="onLayout"
    />
    <StashView
      v-else-if="stashMode"
      overlay
      :league="stashLeague"
      :settings="settings"
      :disable-comparison="!item || settings?.itemCheck?.compare === false"
      :gear-count="savedGearCount"
      :stash-count="stashCount"
      @switch-mode="onSwitchMode"
      @layout="onLayout"
    />
    <FlipsView
      v-else-if="flipsMode"
      overlay
      :league="stashLeague"
      :settings="settings"
      :disable-comparison="!item || settings?.itemCheck?.compare === false"
      :gear-count="savedGearCount"
      :stash-count="stashCount"
      @switch-mode="onSwitchMode"
      @layout="onLayout"
    />
    <ScreenReadView
      v-else-if="screenRead"
      :lines="screenRead.lines"
      :error="screenRead.error"
      :item="tierItem"
      :settings="settings"
      @back="closeScreenRead"
      @layout="onLayout"
    />
    <MarketView
      v-else-if="item && market"
      :item="item"
      :name="market"
      :units="settings?.prices?.units"
      :league="league"
      @layout="onLayout"
    />
    <TradePanel
      v-else-if="item && tradeMode"
      :item="item"
      :options="settings?.trade"
      :league="league"
      :rules="settings?.itemCheck?.showScore && !scoreSkipped(item, settings.itemCheck.tradeSkip) ? profileRules(settings) : undefined"
      :grade-rules="profileRules(settings)"
      :own-levels="settings?.itemCheck?.showScore && !scoreSkipped(item, settings.itemCheck.scoreSkip) ? settings?.itemCheck?.levels : undefined"
      :can-compare="settings?.itemCheck?.compare !== false"
      :gear-count="savedGearCount"
      :stash-count="stashCount"
      @frame="(c) => frame.set(TRADE_FRAME, c)"
      :score-levels="settings?.itemCheck?.tradeVerdicts !== false ? settings?.itemCheck?.levels : undefined"
      @switch-mode="onSwitchMode"
      @open-option="openOptions"
      @layout="onLayout"
    />
    <ItemView v-else-if="item" :item="item" :columns="columns"
      :hidden="settings?.overlay.hiddenSections"
      :rules="profileRules(settings)"
      :score-levels="settings?.itemCheck?.showScore && !scoreSkipped(item, settings.itemCheck.scoreSkip) ? settings?.itemCheck?.levels : undefined"
      :score-skip="settings?.itemCheck?.scoreSkip"
      :show-score="!!settings?.itemCheck?.showScore"
      :profiles="settings?.mapCheck?.profiles"
      :active-profile-index="settings?.mapCheck?.active"
      :my-gear="settings?.myGear"
      :item-text="itemText"
      :compare-now="compareNow"
      :initial-mode="itemStartMode"
      :show-mode-switch="!!tradeable"
      :gear-count="savedGearCount"
      :stash-count="stashCount"
      :compare="settings?.itemCheck?.compare !== false"
      @rules="async (r) => (settings = await saveProfileRules(r))"
      @save-gear="saveGear"
      @reset-gear="resetGear"
      @find-upgrade="findGearUpgrade"
      @select-profile="selectProfile"
      @switch-mode="onSwitchMode"
      @frame="(c) => frame.set(ITEM_FRAME, c)"
      @open-option="openOptions"
      @layout="onLayout"
    />
    <RecentStrip
      v-if="item && !market && !guidePopupOpen && !screenRead && !stashMode && !flipsMode"
      :entries="recentItems"
      :active-key="activeRecentKey"
      @select="selectRecent"
    />
  </div>
  <!-- Resize edges, pinned or not; the corner grip only when pinned. -->
  <div
    v-for="edge in RESIZE_EDGES"
    :key="edge"
    :class="['resize', edge]"
    @mousedown.prevent="startResize(edge)"
  ></div>
  <div v-if="pinned" class="grip" aria-hidden="true"></div>
</template>

<style>
html.overlay, html.overlay body { background: transparent; overflow: hidden; }
</style>

<style scoped>
.panel {
  box-sizing: border-box; position: relative; min-height: 2.9em; max-height: 100vh; overflow-y: auto; user-select: none;
  padding: 0.4em; background: var(--lead); border: 1px solid var(--frame, var(--edge)); border-radius: 16px; line-height: 1.3;
  /* Nearly opaque behind what stays in place, so what scrolls under it doesn't show through. */
  --cover: color-mix(in srgb, var(--lead-solid) max(var(--glass), 97%), transparent);
}
/* The item's colour around the window (Options → Item check): twice as thick as the plain edge. */
.panel[style*="--frame"] { box-shadow: inset 0 0 0 2px var(--frame); }
.panel.detached { max-height: none; }
.panel.trade { display: flex; flex-direction: column; overflow: hidden; }
.panel.trade > :deep(.layout) { flex: 1; min-height: 0; }
.panel.dragging { cursor: move; }
.error { box-sizing: border-box; display: flex; align-items: center; min-height: 2.7em; margin: 0; padding: 0.4em 0.9em; background: var(--pane); border-radius: 6px; color: var(--bad); }
.tabs { display: flex; flex-wrap: wrap; gap: 0.3rem; margin: 0 0 0.3em 0; min-height: 2.3em; align-items: center; padding-left: 0.3em; }
.recording {
  position: absolute; top: 5px; left: 5px; z-index: 5; width: 9px; height: 9px; border-radius: 50%;
  background: var(--rec); box-shadow: 0 0 0 2px var(--lead-solid); pointer-events: none;
}
.panel :deep(h2) { overflow-wrap: break-word; }
/* "Support DabloonPoe", kept at the bottom edge (sticky offsets count from inside the panel's padding). */
.donate { position: sticky; bottom: 0; z-index: 2; margin-top: 0.25em; border-radius: 5px 5px 12px 12px; box-shadow: 0 0.4em 0 0.3em var(--cover); }
.donate button { width: 100%; text-align: left; font-size: calc(var(--u) * 0.86); font-weight: 400; padding: 0.35em 1em; border-radius: 5px 5px 12px 12px; background: var(--pane-solid); }
.donate .heart { color: var(--heart); }
/* The currency icons stay where they are while the content scrolls, under the item's name.
   Too tall for the window: they scroll on their own. */
.panel :deep(.currency-bar) {
  position: sticky; top: calc(var(--head-h) + 0.3em); z-index: 1; align-self: flex-start;
  max-height: calc(100vh - var(--head-h) - 3.4em); overflow-y: auto; scrollbar-width: none;
}
/* The item's name and base stay at the top too, over what scrolls under them. */
.panel :deep(.item-head) {
  position: sticky; top: 0; z-index: 2; box-sizing: border-box; min-height: 2.5em; margin: 0 0 0.25em; padding: 0.3em 0.95em 0.35em;
  display: flex; flex-direction: column; justify-content: center; border-radius: 6px;
}
.resize { position: fixed; z-index: 10; }
.North, .South { left: 8px; right: 8px; height: 6px; cursor: ns-resize; }
.East, .West { top: 8px; bottom: 8px; width: 6px; cursor: ew-resize; }
.North { top: 0; } .South { bottom: 0; } .East { right: 0; } .West { left: 0; }
.NorthEast, .NorthWest, .SouthEast, .SouthWest { width: 14px; height: 14px; }
.NorthEast { top: 0; right: 0; cursor: nesw-resize; }
.SouthWest { bottom: 0; left: 0; cursor: nesw-resize; }
.NorthWest { top: 0; left: 0; cursor: nwse-resize; }
.SouthEast { bottom: 0; right: 0; cursor: nwse-resize; }
.grip {
  position: fixed; right: 6px; bottom: 6px; width: 10px; height: 10px; pointer-events: none;
  border-right: 2px solid var(--accent); border-bottom: 2px solid var(--accent); border-bottom-right-radius: 7px;
}
</style>
