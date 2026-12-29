<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { t } from "../i18n";
import { debugState, watchDebugState } from "../debug";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import OptionsPanel from "../components/OptionsPanel.vue";
import ItemView from "../components/ItemView.vue";
import TradePanel from "../components/TradePanel.vue";
import type { CoreMode } from "../components/CoreModeSwitch.vue";
import { scoreSkipped } from "../item/item-rules";
import { canPriceCheck } from "../item/gem-trade";
import TitleBar from "../components/TitleBar.vue";
import FrameOrnaments from "../components/FrameOrnaments.vue";
import CrashDialog from "../components/CrashDialog.vue";
import UpdateDialog from "../components/UpdateDialog.vue";
import WhatsNew from "../components/WhatsNew.vue";
import HelpGuide from "../components/HelpGuide.vue";
import HelpPage from "../components/HelpPage.vue";
import { invoke } from "@tauri-apps/api/core";
import { applyTextColors, getSettings, saveSettings, type Settings } from "../settings";
import { prices, refreshPrices } from "../prices";
import { marketName } from "../item/market";
import MarketView from "../components/MarketView.vue";
import type { ParsedItem } from "../item/parser";
import type { ItemCopyEvent } from "../events";
import { modData, modDataVersion, readItem } from "../mod-data";
import { profileRules, saveProfileRules } from "../profiles";

const item = ref<ParsedItem | null>(null);
const coreMode = ref<CoreMode>("trade");
const tradeable = computed(() => (item.value ? canPriceCheck(item.value) : false));
watch(item, () => { coreMode.value = "trade"; });
// Each item shown: prices refreshed if they're over an hour old (one request at most).
watch(item, () => {
  if (settings.value?.prices) refreshPrices(settings.value.prices);
});
/** Currency, runes, essences…: their price (as in the overlay). */
const market = computed(() => (item.value ? marketName(item.value, modData, prices.snapshot?.values) : undefined));
const error = ref<string | null>(null);
const pasted = ref("");
const settings = ref<Settings | null>(null);
/** Options view (gear button in the title bar) instead of the item tester. */
const optionsOpen = ref(false);
/** Help view ("?" in the title bar): each feature and how to use it. */
const helpOpen = ref(false);
watch(optionsOpen, (open) => open && (helpOpen.value = false));
watch(helpOpen, (open) => open && (optionsOpen.value = false));
watch(() => settings.value?.textColors, applyTextColors, { immediate: true, deep: true });

/** Options or help opened from the overlay's buttons: "Back" goes back to the overlay. */
interface OpenedFrom {
  fromOverlay: boolean;
  wasVisible: boolean;
}
let openedFrom: OpenedFrom | null = null;
watch([optionsOpen, helpOpen], ([options, help]) => {
  if (options || help || !openedFrom) return;
  const hideMain = !openedFrom.wasVisible;
  openedFrom = null;
  invoke("back_to_overlay", { hideMain }).catch(() => {});
});

const itemText = ref("");
const accountDraft = ref("");
const showAccountPrompt = computed(
  () => !!settings.value && !settings.value.trade?.account?.trim() && !settings.value.trade?.accountPromptDismissed,
);
async function saveFirstRunAccount() {
  const name = accountDraft.value.trim();
  if (!name) return;
  settings.value = await saveSettings({ trade: { account: name, accountPromptDismissed: true } });
  accountDraft.value = "";
}
async function dismissAccountPrompt() {
  settings.value = await saveSettings({ trade: { accountPromptDismissed: true } });
}
/** "This is my gear": the item saved in the settings, by hand only. */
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

/**
 * Shows an item. A copy in game (fromGame) keeps the options or help open: the overlay shows the
 * item, and the main window (often pinned on the options) stays where it was, the item ready behind.
 */
function showItem(text: string, fromGame = false) {
  if (!fromGame) {
    openedFrom = null;
    optionsOpen.value = false;
  }
  itemText.value = text;
  item.value = readItem(text);
  error.value = item.value ? null : t("This text is not a Path of Exile 2 item.");
}

let unlisten: UnlistenFn | undefined;
let unlistenSettings: UnlistenFn | undefined;
let unlistenOptions: UnlistenFn | undefined;
let unlistenHelp: UnlistenFn | undefined;
let unlistenSearch: UnlistenFn | undefined;
/** A search for the options, from a line of the overlay (a new object each time, so it runs again). */
const optionsSearch = ref<{ text: string } | null>(null);
function dismissMainView() {
  // Clear the return route first: closing must never reopen an overlay.
  openedFrom = null;
  optionsOpen.value = false;
  helpOpen.value = false;
  optionsSearch.value = null;
}
onMounted(async () => {
  watchDebugState();
  try {
    settings.value = await getSettings();
    refreshPrices(settings.value.prices);
    unlistenSettings = await listen<Settings>("settings-changed", ({ payload }) => {
      settings.value = payload;
      refreshPrices(payload.prices);
    });
    unlistenHelp = await listen<OpenedFrom | null>("open-help", ({ payload }) => {
      helpOpen.value = true;
      openedFrom = payload?.fromOverlay ? payload : null;
    });
    unlistenOptions = await listen<OpenedFrom | null>("open-options", ({ payload }) => {
      openedFrom = payload?.fromOverlay ? payload : null;
      optionsOpen.value = true;
    });
    unlistenSearch = await listen<string>("options-search", ({ payload }) => (optionsSearch.value = { text: payload }));
    unlisten = await listen<ItemCopyEvent>("item-copy", ({ payload }) => {
      if (payload.status === "copied") showItem(payload.text, true);
      else error.value = payload.error;
    });
  } catch {
    // Running in a plain browser (frontend development): no Tauri events.
  }
});
onUnmounted(() => {
  unlisten?.();
  unlistenSettings?.();
  unlistenOptions?.();
  unlistenHelp?.();
  unlistenSearch?.();
});
</script>

<template>
  <div class="window">
  <FrameOrnaments />
  <TitleBar
    @closing="dismissMainView"
    :league="prices.snapshot?.league"
    :options-open="optionsOpen"
    :help-open="helpOpen"
    :missing-account="!!settings && !settings.trade?.account?.trim()"
    @toggle-options="optionsOpen = !optionsOpen"
    @toggle-help="helpOpen = !helpOpen"
  />
  <main class="container">
    <div v-if="debugState.recording" class="note-bad recording-banner">
      <span class="dot"></span> {{ t("Recording a problem") }}
      <button @click="optionsOpen = true">{{ t("Options") }}</button>
    </div>
    <div v-if="showAccountPrompt && !optionsOpen" class="pane account-setup">
      <div class="account-setup-text">
        <strong>{{ t("Set your PoE Account Name") }}</strong>
        <span>{{ t("Optional — stored locally only to tag your own trade listings with a YOU badge.") }}</span>
      </div>
      <div class="account-setup-form">
        <input
          v-model="accountDraft"
          type="text"
          placeholder="Name#1234"
          autocomplete="off"
          spellcheck="false"
          @keydown.enter="saveFirstRunAccount"
        />
        <button class="primary" :disabled="!accountDraft.trim()" @click="saveFirstRunAccount">{{ t("Save") }}</button>
        <button @click="dismissAccountPrompt">{{ t("Skip") }}</button>
      </div>
    </div>
    <template v-if="optionsOpen">
      <h1 class="options-title">{{ t("Options") }}</h1>
      <OptionsPanel :start-search="optionsSearch" />
    </template>
    <HelpPage v-else-if="helpOpen" :settings="settings" @open-options="optionsOpen = true" />
    <template v-else>
    <HelpGuide v-if="!item" :settings="settings" @open-options="optionsOpen = true" @open-help="helpOpen = true" />
    <details v-else class="guide-folded">
      <summary>{{ t("What DabloonPoe does") }}</summary>
      <HelpGuide :settings="settings" @open-options="optionsOpen = true" @open-help="helpOpen = true" />
    </details>

    <p v-if="error" class="error note-bad">{{ error }}</p>
    <MarketView
      v-if="item && market"
      :item="item"
      :name="market"
      :units="settings?.prices?.units"
      :league="prices.snapshot?.league ?? 'Standard'"
    />
    <TradePanel
      v-else-if="item && tradeable && coreMode === 'trade'"
      :item="item"
      :options="settings?.trade"
      :league="prices.snapshot?.league ?? 'Standard'"
      :rules="settings?.itemCheck?.showScore && !scoreSkipped(item, settings.itemCheck.tradeSkip) ? profileRules(settings) : undefined"
      :grade-rules="profileRules(settings)"
      :own-levels="settings?.itemCheck?.showScore && !scoreSkipped(item, settings.itemCheck.scoreSkip) ? settings?.itemCheck?.levels : undefined"
      :score-levels="settings?.itemCheck?.tradeVerdicts !== false ? settings?.itemCheck?.levels : undefined"
      :can-compare="settings?.itemCheck?.compare !== false"
      @back="coreMode = 'comparison'"
      @switch-mode="(m) => (coreMode = m)"
    />
    <ItemView v-else-if="item" :item="item"
      :rules="profileRules(settings)"
      :score-levels="settings?.itemCheck?.showScore && !scoreSkipped(item, settings.itemCheck.scoreSkip) ? settings?.itemCheck?.levels : undefined"
      :score-skip="settings?.itemCheck?.scoreSkip"
      :show-score="!!settings?.itemCheck?.showScore"
      :profiles="settings?.mapCheck?.profiles"
      :active-profile-index="settings?.mapCheck?.active"
      :my-gear="settings?.myGear"
      :item-text="itemText"
      :initial-mode="coreMode === 'gear' ? 'gear' : coreMode === 'comparison' ? 'comparison' : undefined"
      :show-mode-switch="tradeable"
      :compare="settings?.itemCheck?.compare !== false"
      @rules="async (r) => (settings = await saveProfileRules(r))"
      @save-gear="saveGear"
      @reset-gear="resetGear"
      @select-profile="selectProfile"
      @switch-mode="(m) => (coreMode = m)" />

    <details class="pane debug">
      <summary>{{ t("Test without the game: paste item text") }}</summary>
      <textarea v-model="pasted" rows="10" :placeholder="t('Paste the text copied with Ctrl+C')"></textarea>
      <button @click="showItem(pasted)">{{ t("Parse") }}</button>
    </details>
    <p class="hint data">{{ t("Mod data: RePoE PoE2 {version} ({date})", { version: modDataVersion.version, date: modDataVersion.date }) }}</p>
    </template>
  </main>
  <UpdateDialog />
  <WhatsNew />
  <CrashDialog />
  </div>
</template>

<style scoped>
/* The title bar stays put; only the content scrolls. */
.window { display: flex; flex-direction: column; gap: 4px; height: 100vh; box-sizing: border-box; padding: 6px; background: var(--lead-solid); }
.container { flex: 1; min-height: 0; overflow-y: auto; padding: 1em 1.1em; background: var(--page); border-radius: 5px; }
.wealth-access { margin: 0 0.4em 0.8em 0; padding: 0.4em 0.9em; }
.window-notice { flex: none; padding: 0.35em 1em 0.4em; background: var(--page); border-radius: 5px 5px 11px 11px; text-align: center; }
.recording-banner, .update-banner { display: flex; flex-wrap: wrap; align-items: center; gap: 0.4em 0.6em; margin-bottom: 0.6em; }
.recording-banner button { margin-left: auto; }
.recording-banner .dot { width: 0.7em; height: 0.7em; border-radius: 50%; background: var(--rec); box-shadow: 0 0 0 1.5px var(--text); }
.account-setup { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.55em 0.9em; margin-bottom: 0.75em; padding: 0.6em 0.85em; border: 1px solid var(--accent); background: color-mix(in srgb, var(--accent) 8%, var(--pane)); }
.account-setup-text { display: flex; flex-direction: column; gap: 0.12em; font-size: calc(var(--u) * 0.9); }
.account-setup-text span { color: var(--muted); font-size: calc(var(--u) * 0.84); }
.account-setup-form { display: flex; align-items: center; gap: 0.4em; }
.account-setup-form input { width: 12.5em; }
.guide-folded { margin-bottom: 0.6em; }
.guide-folded summary { margin-bottom: 0.4em; font-weight: 600; }
.data { margin: 1em 0 0; color: var(--muted); font-size: calc(var(--u) * 0.88); }
.options-title { margin: 0 0 0.3em; }
.debug { margin-top: 1em; background: var(--pane-solid); }
.debug textarea { width: 100%; margin: 0.5em 0; }
</style>
