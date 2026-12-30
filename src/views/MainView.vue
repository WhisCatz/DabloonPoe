<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { t } from "../i18n";
import { debugState, watchDebugState } from "../debug";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import OptionsPanel from "../components/OptionsPanel.vue";
import ItemView from "../components/ItemView.vue";
import TradePanel from "../components/TradePanel.vue";
import GearPaperDoll from "../components/GearPaperDoll.vue";
import StashView from "../components/StashView.vue";
import CoreModeSwitch, { type CoreMode } from "../components/CoreModeSwitch.vue";
import { scoreSkipped } from "../item/item-rules";
import { canPriceCheck } from "../item/gem-trade";
import TitleBar from "../components/TitleBar.vue";
import FrameOrnaments from "../components/FrameOrnaments.vue";
import CrashDialog from "../components/CrashDialog.vue";
import UpdateDialog from "../components/UpdateDialog.vue";
import WhatsNew from "../components/WhatsNew.vue";
import { invoke } from "@tauri-apps/api/core";
import { applyTextColors, getSettings, saveSettings, type Settings, type StashBadgeMode } from "../settings";
import { prices, refreshPrices } from "../prices";
import { loadStashStore, scannedTabCount } from "../stash-value";
import { marketName } from "../item/market";
import MarketView from "../components/MarketView.vue";
import RecentStrip from "../components/RecentStrip.vue";
import { pushRecentItem, recentItemKey, type RecentItemEntry } from "../recent-items";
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
/** Options view (gear button in the title bar) instead of the item workspace. */
const optionsOpen = ref(false);
watch(() => settings.value?.textColors, applyTextColors, { immediate: true, deep: true });

const savedGearCount = computed(() =>
  Object.entries(settings.value?.myGear ?? {}).filter(([slot, text]) => Boolean(text) && slot !== "Weapon 2" && slot !== "Offhand 2").length,
);
const activeLeague = computed(() => settings.value?.prices?.league || prices.snapshot?.league || "Standard");
const stashCount = computed(() => scannedTabCount(activeLeague.value));
async function setStashBadges(badges: StashBadgeMode) {
  settings.value = await saveSettings({ stashValue: { badges } });
}
const priceCheckKey = computed(() => {
  const b = settings.value?.shortcuts?.tradeSearch;
  return b?.code ? b.label : "Ctrl + D";
});

/** Options opened from the overlay's gear button: "Back" goes back to the overlay. */
interface OpenedFrom {
  fromOverlay: boolean;
  wasVisible: boolean;
}
let openedFrom: OpenedFrom | null = null;
watch(optionsOpen, (options) => {
  if (options || !openedFrom) return;
  const hideMain = !openedFrom.wasVisible;
  openedFrom = null;
  invoke("back_to_overlay", { hideMain }).catch(() => {});
});

const itemText = ref("");
const recentItems = ref<RecentItemEntry[]>([]);
const activeRecentKey = computed(() => (itemText.value ? recentItemKey(itemText.value) : ""));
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
 * Shows an item. A copy in game (fromGame) keeps options open: the overlay shows the
 * item, and the main window (often pinned on options) stays where it was, the item ready behind.
 */
function showItem(text: string, fromGame = false) {
  if (!fromGame) {
    openedFrom = null;
    optionsOpen.value = false;
  }
  itemText.value = text;
  item.value = readItem(text);
  if (item.value) recentItems.value = pushRecentItem(recentItems.value, item.value, text);
  error.value = item.value ? null : t("This text is not a Path of Exile 2 item.");
}

function selectRecent(entry: RecentItemEntry) {
  openedFrom = null;
  optionsOpen.value = false;
  itemText.value = entry.text;
  item.value = entry.item;
  error.value = null;
}

let unlisten: UnlistenFn | undefined;
let unlistenSettings: UnlistenFn | undefined;
let unlistenOptions: UnlistenFn | undefined;
let unlistenSearch: UnlistenFn | undefined;
/** A search for the options, from a line of the overlay (a new object each time, so it runs again). */
const optionsSearch = ref<{ text: string } | null>(null);
function dismissMainView() {
  // Clear the return route first: closing must never reopen an overlay.
  openedFrom = null;
  optionsOpen.value = false;
  optionsSearch.value = null;
}
onMounted(async () => {
  watchDebugState();
  void loadStashStore();
  try {
    settings.value = await getSettings();
    refreshPrices(settings.value.prices);
    unlistenSettings = await listen<Settings>("settings-changed", ({ payload }) => {
      settings.value = payload;
      refreshPrices(payload.prices);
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
      :missing-account="!!settings && !settings.trade?.account?.trim()"
      @toggle-options="optionsOpen = !optionsOpen"
    />
    <main class="container" :class="{ workspace: !optionsOpen }">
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

      <template v-else>
        <p v-if="error" class="error note-bad">{{ error }}</p>

        <StashView
          v-if="coreMode === 'stash'"
          class="workspace-panel"
          :league="activeLeague"
          :settings="settings"
          :disable-comparison="!item || settings?.itemCheck?.compare === false"
          :gear-count="savedGearCount"
          :stash-count="stashCount"
          @switch-mode="(m) => (coreMode = m)"
          @set-badges="setStashBadges"
        />
        <MarketView
          v-else-if="item && market"
          :item="item"
          :name="market"
          :units="settings?.prices?.units"
          :league="prices.snapshot?.league ?? 'Standard'"
        />
        <TradePanel
          v-else-if="item && tradeable && coreMode === 'trade'"
          class="workspace-panel"
          :item="item"
          :options="settings?.trade"
          :league="prices.snapshot?.league ?? 'Standard'"
          :rules="settings?.itemCheck?.showScore && !scoreSkipped(item, settings.itemCheck.tradeSkip) ? profileRules(settings) : undefined"
          :grade-rules="profileRules(settings)"
          :own-levels="settings?.itemCheck?.showScore && !scoreSkipped(item, settings.itemCheck.scoreSkip) ? settings?.itemCheck?.levels : undefined"
          :score-levels="settings?.itemCheck?.tradeVerdicts !== false ? settings?.itemCheck?.levels : undefined"
          :can-compare="settings?.itemCheck?.compare !== false"
          :gear-count="savedGearCount"
          :stash-count="stashCount"
          @switch-mode="(m) => (coreMode = m)"
        />
        <ItemView
          v-else-if="item"
          class="workspace-panel"
          :item="item"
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
          :gear-count="savedGearCount"
          :stash-count="stashCount"
          :compare="settings?.itemCheck?.compare !== false"
          @rules="async (r) => (settings = await saveProfileRules(r))"
          @save-gear="saveGear"
          @reset-gear="resetGear"
          @select-profile="selectProfile"
          @switch-mode="(m) => (coreMode = m)"
        />

        <!-- Empty workspace when no item has been copied yet -->
        <section v-else class="empty-workspace">
          <header class="item-head empty-head">
            <div class="empty-head-row">
              <h2>{{ coreMode === "gear" ? t("My Gear") : t("Price Check") }}</h2>
              <CoreModeSwitch
                :mode="coreMode === 'gear' ? 'gear' : 'trade'"
                disable-comparison
                :gear-count="savedGearCount"
                :stash-count="stashCount"
                @select="(m) => (coreMode = m === 'gear' ? 'gear' : m === 'stash' ? 'stash' : 'trade')"
              />
            </div>
          </header>

          <div v-if="coreMode === 'gear'" class="empty-gear-wrap">
            <GearPaperDoll
              :my-gear="settings?.myGear"
              :rules="profileRules(settings)"
              :score-levels="settings?.itemCheck?.showScore ? settings?.itemCheck?.levels : undefined"
              :score-skip="settings?.itemCheck?.scoreSkip"
              :show-score="!!settings?.itemCheck?.showScore"
              @remove="(slot) => saveGear(slot, null)"
              @reset-all="resetGear"
            />
          </div>

          <div v-else class="empty-trade-grid">
            <div class="pane paste-pane">
              <label class="paste-label" for="main-paste-item">{{ t("Paste item text") }}</label>
              <textarea
                id="main-paste-item"
                v-model="pasted"
                class="paste-area"
                :placeholder="t('Copy an item in Path of Exile 2 (Ctrl + C) and paste it here…')"
              ></textarea>
              <button class="primary" :disabled="!pasted.trim()" @click="showItem(pasted)">{{ t("Price Check") }}</button>
            </div>
            <div class="pane guide-pane">
              <h3>{{ t("No item checked yet") }}</h3>
              <p class="guide-lead">
                {{ t("Hover an item in Path of Exile 2 and press") }} <kbd>{{ priceCheckKey }}</kbd> {{ t("to price check it immediately.") }}
              </p>
              <p class="guide-sub">
                {{ t("Or copy any item in game with Ctrl + C and paste it on the left.") }}
              </p>
              <p class="hint data">
                {{ t("Mod data: RePoE PoE2 {version} ({date})", { version: modDataVersion.version, date: modDataVersion.date }) }}
              </p>
            </div>
          </div>
        </section>

        <RecentStrip v-if="item" :entries="recentItems" :active-key="activeRecentKey" @select="selectRecent" />

        <details v-if="item" class="pane debug">
          <summary>{{ t("Paste another item") }}</summary>
          <textarea v-model="pasted" rows="6" :placeholder="t('Paste the text copied with Ctrl+C')"></textarea>
          <button @click="showItem(pasted)">{{ t("Price Check") }}</button>
        </details>
      </template>
    </main>
    <UpdateDialog />
    <WhatsNew />
    <CrashDialog />
  </div>
</template>

<style scoped>
/* The title bar stays put; only the content scrolls. */
.window { display: flex; flex-direction: column; gap: 4px; height: 100vh; box-sizing: border-box; padding: 10px 12px; background: var(--lead-solid); }
.container { flex: 1; min-height: 0; overflow-y: auto; padding: 0.7em 0.85em; background: var(--page); border-radius: 5px; }
.container.workspace { display: flex; flex-direction: column; gap: 0.45em; overflow: hidden; }
.workspace-panel { flex: 1; min-height: 0; }
.recording-banner { display: flex; flex-wrap: wrap; align-items: center; gap: 0.4em 0.6em; margin-bottom: 0.4em; flex: none; }
.recording-banner button { margin-left: auto; }
.recording-banner .dot { width: 0.7em; height: 0.7em; border-radius: 50%; background: var(--rec); box-shadow: 0 0 0 1.5px var(--text); }
.account-setup { flex: none; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.55em 0.9em; padding: 0.55em 0.8em; border: 1px solid var(--accent); background: color-mix(in srgb, var(--accent) 8%, var(--pane)); }
.account-setup-text { display: flex; flex-direction: column; gap: 0.12em; font-size: calc(var(--u) * 0.9); }
.account-setup-text span { color: var(--muted); font-size: calc(var(--u) * 0.84); }
.account-setup-form { display: flex; align-items: center; gap: 0.4em; }
.account-setup-form input { width: 12.5em; }
.options-title { margin: 0 0 0.3em; }
.error { flex: none; margin: 0; }

.empty-workspace { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 0.5em; }
.empty-head { flex: none; margin: 0; padding: 0.25em 0.2em 0.4em; }
.empty-head-row { display: flex; align-items: center; justify-content: space-between; gap: 0.6em; }
.empty-head h2 { font-size: calc(var(--u) * 1.18); font-weight: 600; }
.empty-gear-wrap { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; }
.empty-trade-grid { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1.08fr) minmax(0, 1fr); gap: 0.55em; }
.paste-pane { display: flex; flex-direction: column; gap: 0.45em; padding: 0.65em 0.75em; min-height: 0; }
.paste-label { font-size: calc(var(--u) * 0.86); font-weight: 600; color: var(--text2); }
.paste-area { flex: 1; min-height: 0; resize: none; width: 100%; }
.guide-pane { display: flex; flex-direction: column; justify-content: center; gap: 0.55em; padding: 1.1em 1.25em; }
.guide-pane h3 { font-size: calc(var(--u) * 1.12); color: var(--text); }
.guide-lead { margin: 0; color: var(--text2); font-size: calc(var(--u) * 0.94); line-height: 1.5; }
.guide-sub { margin: 0; color: var(--muted); font-size: calc(var(--u) * 0.86); line-height: 1.4; }
.data { margin: auto 0 0; color: var(--muted); font-size: calc(var(--u) * 0.8); }

.debug { flex: none; padding: 0.3em 0.65em; background: var(--pane-solid); font-size: calc(var(--u) * 0.84); }
.debug textarea { width: 100%; margin: 0.4em 0; }
</style>
