<!-- Lucide icons: ISC / Feather MIT; see public/lucide-LICENSE.txt. -->
<script setup lang="ts">
import AppIcon from "./AppIcon.vue";
// Unified top header bar shared by the main window and overlay (decorations: false).
import { closeOptionsWindow, onOutsideFocus } from "../options-window";
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getVersion } from "@tauri-apps/api/app";
import { getCurrentWindow } from "@tauri-apps/api/window";
import icon from "../assets/app-icon.png";
import { currencyIcon } from "../item/listing";
import { prices } from "../prices";
import { t } from "../i18n";

const props = defineProps<{
  overlay?: boolean;
  league?: string;
  pinned?: boolean;
  optionsOpen?: boolean;
  helpOpen?: boolean;
  backOpen?: boolean;
  missingAccount?: boolean;
  showTradeToggle?: boolean;
  tradeActive?: boolean;
}>();
const emit = defineEmits<{
  toggleOptions: [];
  toggleHelp: [];
  togglePin: [];
  toggleTrade: [];
  back: [];
  closing: [];
  close: [];
  pinned: [on: boolean];
}>();

const edition = __EDITION__;
const version = ref("");
/** "Beta 1.2.3" on a feature/dev branch, "1.2.3" on main; whichever part is missing is left out. */
const release = computed(() => [edition, version.value].filter(Boolean).join(" "));
onMounted(async () => {
  try {
    version.value = await getVersion();
  } catch {
    // The browser demo has no application version.
  }
});

const activeLeague = computed(() => props.league || prices.snapshot?.league || "");

function fmtRatio(ratio: number): string {
  return ratio >= 100
    ? String(Math.round(ratio))
    : ratio >= 10
      ? ratio.toFixed(1).replace(/\.0$/, "")
      : ratio.toFixed(2).replace(/\.?0+$/, "");
}

const divineToChaos = computed(() => {
  const snap = prices.snapshot;
  if (!snap || (activeLeague.value && snap.league !== activeLeague.value)) return null;
  const div = snap.units.divine;
  const chaos = snap.units.chaos;
  if (!div || !chaos || div <= 0 || chaos <= 0) return null;
  const ratio = div / chaos;
  return Number.isFinite(ratio) && ratio > 0 ? fmtRatio(ratio) : null;
});

/** Extra popular currency pairs shown on hovering the icon-only exchange rate. */
const popularRates = computed(() => {
  const snap = prices.snapshot;
  if (!snap || (activeLeague.value && snap.league !== activeLeague.value)) return [];
  const u = snap.units;
  type UnitKey = keyof typeof u;
  const pairs: { from: UnitKey; to: UnitKey; value: string }[] = [];
  const add = (from: UnitKey, to: UnitKey) => {
    const a = u[from];
    const b = u[to];
    if (a && b && a > 0 && b > 0 && Number.isFinite(a / b)) {
      pairs.push({ from, to, value: fmtRatio(a / b) });
    }
  };
  add("divine", "chaos");
  add("divine", "exalted");
  add("chaos", "exalted");
  return pairs;
});

const showWhatsNew = () => window.dispatchEvent(new Event("show-whats-new"));
const win = () => getCurrentWindow();
/** Pinned (main window): stays above the game until unpinned. Overlay passes props.pinned instead. */
const localPinned = ref(false);
const isPinned = computed(() => (props.overlay ? !!props.pinned : localPinned.value));
watch(localPinned, (on) => emit("pinned", on));

async function handlePin() {
  if (props.overlay) {
    emit("togglePin");
    return;
  }
  localPinned.value = !localPinned.value;
  await win().setAlwaysOnTop(localPinned.value);
}

// Closing hides the main window to the tray (handled in tray.rs): it comes back unpinned.
async function unpin() {
  if (!localPinned.value) return;
  localPinned.value = false;
  await win().setAlwaysOnTop(false);
}

async function handleClose() {
  if (props.overlay) {
    emit("close");
    return;
  }
  await closeOptionsWindow(() => emit("closing"), unpin, () => win().close());
}

let unlistenGame: UnlistenFn | undefined;
onMounted(async () => {
  if (props.overlay) return;
  unlistenGame = await listen("outside-focused", () => {
    // Ignore a queued notification once this webview has already regained focus.
    if (document.hasFocus()) return;
    onOutsideFocus(localPinned.value, handleClose);
  });
});
onUnmounted(() => unlistenGame?.());
</script>

<template>
  <header class="titlebar" :class="{ overlay }" :data-tauri-drag-region="overlay ? undefined : true">
    <div class="left" :data-tauri-drag-region="overlay ? undefined : true">
      <img :src="icon" alt="" class="icon" :data-tauri-drag-region="overlay ? undefined : true" />
      <div class="brand" :data-tauri-drag-region="overlay ? undefined : true">
        <span class="title" :data-tauri-drag-region="overlay ? undefined : true">DabloonPoe</span>
        <button
          v-if="release"
          type="button"
          class="release"
          :class="{ edition }"
          :title="t('What\'s new — click to view recent updates')"
          :aria-label="t('What\'s new')"
          @click.stop="showWhatsNew"
        >{{ release }}</button>
      </div>
    </div>

    <div class="league" :data-tauri-drag-region="overlay ? undefined : true">
      {{ activeLeague }}
    </div>

    <div class="right">
      <div
        v-if="divineToChaos"
        class="rate-hover"
        :aria-label="t('1 Divine Orb = {n} Chaos Orbs', { n: divineToChaos })"
      >
        <span class="rate-inline">
          <span>1 ×</span>
          <img v-if="currencyIcon('divine')" :src="currencyIcon('divine')" :alt="t('Divine Orb')" />
          <span v-else>{{ t("div") }}</span>
          <span class="rate-arrow" aria-hidden="true">↔</span>
          <span>{{ divineToChaos }} ×</span>
          <img v-if="currencyIcon('chaos')" :src="currencyIcon('chaos')" :alt="t('Chaos Orb')" />
          <span v-else>{{ t("c") }}</span>
        </span>
        <div v-if="popularRates.length > 1" class="rate-popover" role="tooltip">
          <div v-for="r in popularRates" :key="`${r.from}-${r.to}`" class="rate-row">
            <span class="rate-side">
              <span>1 ×</span>
              <img v-if="currencyIcon(r.from)" :src="currencyIcon(r.from)" :alt="r.from" />
              <span v-else>{{ r.from }}</span>
            </span>
            <span class="rate-arrow" aria-hidden="true">↔</span>
            <span class="rate-side">
              <span>{{ r.value }} ×</span>
              <img v-if="currencyIcon(r.to)" :src="currencyIcon(r.to)" :alt="r.to" />
              <span v-else>{{ r.to }}</span>
            </span>
          </div>
        </div>
      </div>

      <div class="buttons">
        <button
          v-if="backOpen"
          class="back on"
          :title="t('Back')"
          :aria-label="t('Back')"
          @click.stop="$emit('back')"
        >
          <AppIcon name="chevron-left" />
        </button>
        <button
          v-if="showTradeToggle"
          class="trade-btn"
          :class="{ on: tradeActive }"
          :title="t(tradeActive ? 'Open search on the trade site' : 'Price check')"
          :aria-label="t('Price check')"
          @click.stop="$emit('toggleTrade')"
        >
          <AppIcon name="search" class="big" />
        </button>
        <button
          v-if="!overlay"
          class="help"
          :class="{ on: helpOpen }"
          :title="t(helpOpen ? 'Back' : 'Help')"
          :aria-label="t(helpOpen ? 'Back' : 'Help')"
          @click.stop="$emit('toggleHelp')"
        >
          <AppIcon v-if="!helpOpen" name="circle-question-mark" class="big" />
          <AppIcon v-else name="chevron-left" />
        </button>
        <button
          class="pin"
          :class="{ on: isPinned }"
          :title="t(isPinned ? 'Unpin' : 'Pin: keep this window above the game')"
          :aria-label="t('Pin')"
          @click.stop="handlePin"
        >
          <AppIcon :name="isPinned ? 'pin-off' : 'pin'" class="big" />
        </button>
        <button
          class="gear"
          :class="{ on: optionsOpen }"
          :title="missingAccount && !optionsOpen ? t('Options — set your PoE account name to highlight your listings (YOU)') : t(optionsOpen ? 'Back' : 'Options')"
          :aria-label="t(optionsOpen ? 'Back' : 'Options')"
          @click.stop="$emit('toggleOptions')"
        >
          <AppIcon v-if="!optionsOpen" name="settings" class="big" />
          <AppIcon v-else name="chevron-left" />
          <span v-if="missingAccount && !optionsOpen" class="notice-dot" aria-hidden="true"></span>
        </button>
        <button class="close" :title="t(overlay ? 'Close' : 'Close to the tray')" :aria-label="t('Close')" @click.stop="handleClose">
          <AppIcon name="x" />
        </button>
      </div>
    </div>
  </header>
</template>

<style scoped>
.titlebar {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: 0.5em;
  min-height: 2.75em;
  flex: none;
  padding: 0.25em 0.65em 0.35em 0.75em;
  user-select: none;
  position: relative;
  z-index: 12;
}
.titlebar.overlay {
  min-height: 2.4em;
  padding: 0.2em 0.45em 0.35em 0.55em;
}
.left { display: flex; align-items: center; gap: 0.5em; min-width: 0; }
.icon { width: 1.55em; height: 1.55em; border-radius: 4px; flex: none; }
.brand { display: flex; flex-direction: column; min-width: 0; line-height: 1.05; }
.title { white-space: nowrap; color: var(--text); font-weight: 700; font-size: calc(var(--u) * 1.06); }
.release {
  align-self: flex-start;
  padding: 0;
  margin-top: 0.12em;
  font-family: var(--font);
  font-size: calc(var(--u) * 0.72);
  color: var(--muted);
  background: none;
  border: none;
  white-space: nowrap;
  cursor: pointer;
}
.release.edition { color: var(--accent); }
.release:hover:not(:disabled) { background: none; text-decoration: underline; text-underline-offset: 2px; }

.league {
  text-align: center;
  white-space: nowrap;
  color: var(--muted);
  font-family: var(--font-display);
  font-size: calc(var(--u) * 0.96);
  font-weight: 600;
  letter-spacing: 0.04em;
}

.right { display: flex; align-items: center; justify-content: flex-end; gap: 0.35em; min-width: 0; }

.rate-hover {
  position: relative;
  display: inline-flex;
  align-items: center;
  padding: 0.15em 0.35em;
  color: var(--text2);
  font-size: calc(var(--u) * 0.8);
  font-variant-numeric: tabular-nums;
  cursor: default;
}
.rate-inline { display: inline-flex; align-items: center; gap: 0.22em; white-space: nowrap; }
.rate-inline img, .rate-side img { width: 1.25em; height: 1.25em; object-fit: contain; }
.rate-arrow { color: var(--muted); font-size: 0.88em; }
.rate-popover {
  display: none;
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  z-index: 30;
  min-width: 11em;
  padding: 0.45em 0.6em;
  border-radius: 4px;
  background: var(--field);
  border: 1px solid var(--line2);
  flex-direction: column;
  gap: 0.3em;
}
.rate-hover:hover .rate-popover { display: flex; }
.rate-row { display: flex; align-items: center; justify-content: space-between; gap: 0.45em; white-space: nowrap; }
.rate-side { display: inline-flex; align-items: center; gap: 0.2em; }

/* Seamless icon chrome (no heavy circular discs) */
.buttons { display: flex; align-items: center; gap: 0.15em; }
.buttons button {
  position: relative;
  display: grid;
  place-items: center;
  width: calc(var(--u) * 1.95);
  height: calc(var(--u) * 1.95);
  padding: 0;
  background: transparent;
  color: var(--muted);
  border: none;
  border-radius: 4px;
  font-size: calc(var(--u) * 0.92);
}
.buttons button:hover { background: var(--btn-hover); color: var(--text); }
.buttons button.on { background: var(--sel); color: var(--sel-ink); }
.buttons button.close:hover { background: var(--close); color: var(--bad-text); }
.buttons svg { width: 0.95em; height: 0.95em; }
.buttons svg.big { width: 1.05em; height: 1.05em; }
.notice-dot {
  position: absolute;
  top: 0.22em;
  right: 0.22em;
  width: 0.46em;
  height: 0.46em;
  border-radius: 50%;
  background: var(--rec);
  box-shadow: 0 0 0 2px var(--lead-solid);
  pointer-events: none;
}
</style>
