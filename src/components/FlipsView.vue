<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from "vue";
import { openUrl } from "@tauri-apps/plugin-opener";
import { t } from "../i18n";
import { ninjaUrl, prices, refreshPrices } from "../prices";
import type { Settings } from "../settings";
import { findCurrencyFlips, type CurrencyFlip, type FlipTarget } from "../item/flips";
import CoreModeSwitch, { type CoreMode } from "./CoreModeSwitch.vue";
import AppIcon from "./AppIcon.vue";

const props = defineProps<{
  league?: string;
  settings?: Settings | null;
  disableComparison?: boolean;
  gearCount?: number;
  stashCount?: number;
  overlay?: boolean;
}>();

const emit = defineEmits<{
  switchMode: [mode: CoreMode];
  layout: [];
}>();

const target = ref<FlipTarget>("all");
const minVolume = ref<number>(50);
const pinnedMetaId = ref<string | null>(null);
const hoveredFlip = ref<CurrencyFlip | null>(null);
const tooltipPos = ref<{ top: number; left: number }>({ top: 0, left: 0 });
const refreshing = ref(false);

const MIN_VOLUME_OPTIONS = [10, 50, 100] as const;
const TARGET_OPTIONS: { id: FlipTarget; label: string }[] = [
  { id: "all", label: "Div + Chaos" },
  { id: "divine", label: "→ Div" },
  { id: "chaos", label: "→ Chaos" },
];

const activeLeague = computed(() => props.league || props.settings?.prices?.league || prices.snapshot?.league || "");

const scan = computed(() =>
  findCurrencyFlips(prices.exchange, {
    league: activeLeague.value || undefined,
    target: target.value,
    minVolume: minVolume.value,
    limit: 10,
  }),
);

function wikiUrl(name: string): string {
  return `https://www.poe2wiki.net/wiki/${encodeURIComponent(name.replace(/ /g, "_"))}`;
}

function openExternal(url: string | undefined) {
  if (!url) return;
  void openUrl(url).catch(() => {});
}

function togglePin(flip: CurrencyFlip) {
  if (pinnedMetaId.value === flip.metaId) {
    pinnedMetaId.value = null;
  } else {
    pinnedMetaId.value = flip.metaId;
    hoveredFlip.value = null;
  }
  nextTick(() => emit("layout"));
}

function onRowEnter(flip: CurrencyFlip, event: MouseEvent) {
  if (pinnedMetaId.value === flip.metaId) {
    hoveredFlip.value = null;
    return;
  }
  const el = event.currentTarget as HTMLElement | null;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  const cardWidth = 360;
  const cardHeight = 205;
  const margin = 10;
  const left = Math.max(margin, Math.min(window.innerWidth - cardWidth - margin, rect.left + rect.width * 0.28));
  const spaceBelow = window.innerHeight - rect.bottom;
  const top =
    spaceBelow >= cardHeight + margin
      ? rect.bottom + 6
      : Math.max(margin, rect.top - cardHeight - 6);
  tooltipPos.value = { top, left };
  hoveredFlip.value = flip;
}

function onRowLeave(flip: CurrencyFlip) {
  if (hoveredFlip.value?.metaId === flip.metaId) {
    hoveredFlip.value = null;
  }
}

async function manualRefresh() {
  if (refreshing.value || !props.settings?.prices) return;
  refreshing.value = true;
  try {
    await refreshPrices(props.settings.prices, true);
  } finally {
    refreshing.value = false;
  }
}

function formatVol(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k` : String(n);
}

onMounted(() => {
  if (props.settings?.prices) void refreshPrices(props.settings.prices);
  nextTick(() => emit("layout"));
});
</script>

<template>
  <section class="flips-view">
    <header class="item-head flips-head">
      <div class="head-row">
        <h2>{{ t("Currency Flips") }}</h2>
        <CoreModeSwitch
          mode="flips"
          :disable-comparison="disableComparison"
          :gear-count="gearCount"
          :stash-count="stashCount"
          @select="emit('switchMode', $event)"
        />
      </div>
    </header>

    <div class="pane flips-bar">
      <div class="filter-group">
        <span class="filter-label">{{ t("Target") }}</span>
        <div class="seg" role="group" :aria-label="t('Target currency')">
          <button
            v-for="opt in TARGET_OPTIONS"
            :key="opt.id"
            type="button"
            :class="{ active: target === opt.id }"
            @click="target = opt.id; pinnedMetaId = null; hoveredFlip = null"
          >
            {{ t(opt.label) }}
          </button>
        </div>

        <span class="filter-label sep">{{ t("Min vol/hr") }}</span>
        <div class="seg" role="group" :aria-label="t('Minimum hourly volume')">
          <button
            v-for="vol in MIN_VOLUME_OPTIONS"
            :key="vol"
            type="button"
            :class="{ active: minVolume === vol }"
            @click="minVolume = vol; pinnedMetaId = null; hoveredFlip = null"
          >
            {{ vol }}
          </button>
        </div>
      </div>

      <div class="meta-group">
        <span v-if="scan" class="window-tag" :title="t('GGG Currency Exchange hourly digest window')">
          {{ scan.windowLabel }}
        </span>
        <button
          type="button"
          class="refresh-btn"
          :disabled="refreshing"
          :title="t('Refresh hourly Currency Exchange rates')"
          @click="manualRefresh"
        >
          {{ refreshing ? t("Updating…") : t("Refresh") }}
        </button>
      </div>
    </div>

    <div class="flips-scroll">
      <div v-if="!scan" class="pane empty-state">
        <p class="empty-title">{{ t("Hourly exchange rates not loaded yet") }}</p>
        <p class="empty-sub">
          {{ t("Waiting for GGG's public Currency Exchange digest for {league}.", { league: activeLeague || t("current league") }) }}
        </p>
      </div>

      <div v-else-if="!scan.hasVolumes" class="pane empty-state">
        <p class="empty-title">{{ t("Updating hourly volume data…") }}</p>
        <p class="empty-sub">
          {{ t("Click Refresh to pull the latest hourly Currency Exchange volumes.") }}
        </p>
      </div>

      <div v-else-if="!scan.flips.length" class="pane empty-state">
        <p class="empty-title">{{ t("No profitable flips match these filters") }}</p>
        <p class="empty-sub">
          {{ t("Try lowering Min vol/hr or switching Target to Div + Chaos.") }}
        </p>
      </div>

      <div v-else class="pane table-wrap">
        <div class="table-head">
          <span class="col-item">{{ t("Item") }}</span>
          <span class="col-route">{{ t("Route") }}</span>
          <span class="col-profit">{{ t("Profit") }}</span>
          <span class="col-vol">{{ t("Vol/hr") }}</span>
          <span class="col-links"></span>
        </div>

        <div class="table-body">
          <div
            v-for="flip in scan.flips"
            :key="flip.metaId"
            class="flip-entry"
            :class="{ pinned: pinnedMetaId === flip.metaId }"
          >
            <div
              class="flip-row"
              role="button"
              tabindex="0"
              :aria-expanded="pinnedMetaId === flip.metaId"
              @click="togglePin(flip)"
              @keydown.enter.prevent="togglePin(flip)"
              @keydown.space.prevent="togglePin(flip)"
              @mouseenter="onRowEnter(flip, $event)"
              @mouseleave="onRowLeave(flip)"
            >
              <span class="col-item item-cell">
                <AppIcon
                  class="caret"
                  :name="pinnedMetaId === flip.metaId ? 'chevron-down' : 'chevron-right'"
                />
                <span class="item-name">{{ flip.itemName }}</span>
              </span>

              <span class="col-route">
                <span class="route-pill" :class="flip.sellUnit">{{ flip.routeLabel }}</span>
              </span>

              <span class="col-profit profit-cell">
                <span class="profit-pct">+{{ flip.playbook.realizedProfitPct.toFixed(1) }}%</span>
                <span class="profit-net">{{ flip.playbook.netProfitText }}</span>
              </span>

              <span class="col-vol vol-cell" :title="t('Lowest leg: {vol}/hr (Buy {buy}/hr, Sell {sell}/hr)', { vol: flip.lowestLegVolume, buy: flip.buyVolume, sell: flip.sellVolume })">
                <span class="vol-num">{{ formatVol(flip.lowestLegVolume) }}</span>
                <span class="liq-dot" :class="flip.liquidity"></span>
              </span>

              <span class="col-links links-cell">
                <button
                  v-if="ninjaUrl(flip.itemName)"
                  type="button"
                  class="icon-link"
                  :title="t('Open on poe.ninja')"
                  @click.stop="openExternal(ninjaUrl(flip.itemName))"
                >
                  <AppIcon name="external-link" />
                </button>
                <button
                  type="button"
                  class="icon-link"
                  :title="t('Open on PoE2 Wiki')"
                  @click.stop="openExternal(wikiUrl(flip.itemName))"
                >
                  <AppIcon name="globe" />
                </button>
              </span>
            </div>

            <!-- Inline pinned Trade Playbook (stays visible while trading at Faustus) -->
            <div v-if="pinnedMetaId === flip.metaId" class="playbook-inline">
              <div class="pb-header">
                <span class="pb-title">{{ t("Trade Playbook") }}</span>
                <span class="pb-rates">
                  {{ flip.buyRateText }} · {{ flip.sellRateText }} · {{ flip.crossRateText }}
                </span>
              </div>
              <div class="pb-steps">
                <div class="pb-step">
                  <AppIcon name="coins" class="pb-icon" />
                  <div class="pb-step-text">
                    <div class="pb-step-head">{{ t("1. Buy {item} with {unit}", { item: flip.itemName, unit: flip.buyLabel }) }}</div>
                    <div class="pb-step-sub">{{ flip.playbook.buyStepText }}</div>
                  </div>
                </div>
                <div class="pb-step">
                  <AppIcon name="scale" class="pb-icon" />
                  <div class="pb-step-text">
                    <div class="pb-step-head">{{ t("2. Sell for {unit}", { unit: flip.sellLabel }) }}</div>
                    <div class="pb-step-sub">{{ flip.playbook.sellStepText }}</div>
                  </div>
                </div>
              </div>
              <div class="pb-summary">
                <span class="pb-pnl">{{ flip.playbook.summaryText }}</span>
                <span class="pb-vol-note">{{ t("Lowest leg: {vol}/hr", { vol: flip.lowestLegVolume.toLocaleString("en-US") }) }}</span>
              </div>
            </div>
          </div>
        </div>

        <div class="table-foot">
          <span>{{ t("Top {shown} of {total} routes · Hover to preview playbook, click a row to pin", { shown: scan.flips.length, total: scan.totalMatches }) }}</span>
          <span>{{ t("Hourly VWAP · GGG Currency Exchange") }}</span>
        </div>
      </div>
    </div>

    <!-- Floating hover Trade Playbook preview (zero layout footprint) -->
    <div
      v-if="hoveredFlip"
      class="playbook-tooltip"
      :style="{ top: `${tooltipPos.top}px`, left: `${tooltipPos.left}px` }"
      role="tooltip"
    >
      <div class="tt-head">
        <span class="tt-item">{{ hoveredFlip.itemName }}</span>
        <span class="tt-pct">+{{ hoveredFlip.playbook.realizedProfitPct.toFixed(1) }}%</span>
      </div>
      <div class="tt-rates">
        {{ hoveredFlip.buyRateText }} → {{ hoveredFlip.sellRateText }}
      </div>
      <div class="tt-steps">
        <div class="tt-step">
          <span class="tt-num">1</span>
          <span>{{ hoveredFlip.playbook.buyStepText }}</span>
        </div>
        <div class="tt-step">
          <span class="tt-num">2</span>
          <span>{{ hoveredFlip.playbook.sellStepText }}</span>
        </div>
      </div>
      <div class="tt-summary">{{ hoveredFlip.playbook.summaryText }}</div>
      <div class="tt-hint">{{ t("Click row to pin playbook") }}</div>
    </div>
  </section>
</template>

<style scoped>
.flips-view {
  display: flex;
  flex-direction: column;
  gap: 0.45em;
  min-height: 0;
  height: 100%;
}
.flips-head {
  flex: none;
  margin: 0;
  padding: 0.25em 0.2em 0.35em;
}
.head-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.6em;
}
.flips-head h2 {
  font-size: calc(var(--u) * 1.16);
  font-weight: 600;
  margin: 0;
}

.flips-bar {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.4em 0.7em;
  padding: 0.4em 0.65em;
}
.filter-group {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.4em;
}
.filter-label {
  font-size: calc(var(--u) * 0.78);
  color: var(--muted);
}
.filter-label.sep {
  margin-left: 0.45em;
}
.seg {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: 4px;
  background: var(--field);
  border: 1px solid var(--line);
}
.seg button {
  border: none;
  border-radius: 3px;
  background: transparent;
  color: var(--muted);
  font-size: calc(var(--u) * 0.78);
  padding: 0.14em 0.52em;
  line-height: 1.3;
  white-space: nowrap;
}
.seg button:hover:not(.active) {
  color: var(--text);
}
.seg button.active {
  background: var(--raised);
  color: var(--text);
}

.meta-group {
  display: flex;
  align-items: center;
  gap: 0.5em;
}
.window-tag {
  font-size: calc(var(--u) * 0.78);
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.refresh-btn {
  font-size: calc(var(--u) * 0.78);
  padding: 0.18em 0.6em;
}

.flips-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
}
.empty-state {
  padding: 1.4em 1.1em;
  text-align: center;
}
.empty-title {
  margin: 0 0 0.25em;
  font-size: calc(var(--u) * 0.96);
  color: var(--text);
  font-weight: 600;
}
.empty-sub {
  margin: 0;
  font-size: calc(var(--u) * 0.84);
  color: var(--muted);
}

.table-wrap {
  display: flex;
  flex-direction: column;
  padding: 0;
  overflow: hidden;
}
.table-head,
.flip-row {
  display: grid;
  grid-template-columns: minmax(0, 1.8fr) 6.2em 9.8em 4.8em 3.6em;
  align-items: center;
  gap: 0.5em;
  padding: 0.42em 0.7em;
}
.table-head {
  font-size: calc(var(--u) * 0.74);
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--muted);
  border-bottom: 1px solid var(--line);
  background: var(--raised);
}
.table-head .col-profit,
.table-head .col-vol {
  text-align: right;
}

.flip-entry {
  border-bottom: 1px solid color-mix(in srgb, var(--line) 65%, transparent);
}
.flip-entry:last-child {
  border-bottom: none;
}
.flip-row {
  cursor: pointer;
  font-size: calc(var(--u) * 0.88);
  transition: background-color 0.1s ease;
}
.flip-row:hover {
  background: color-mix(in srgb, var(--raised) 72%, transparent);
}
.flip-entry.pinned .flip-row {
  background: color-mix(in srgb, var(--accent) 10%, var(--raised));
}

.item-cell {
  display: flex;
  align-items: center;
  gap: 0.35em;
  min-width: 0;
}
.caret {
  flex: none;
  color: var(--muted);
}
.item-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text);
}

.route-pill {
  display: inline-block;
  font-size: calc(var(--u) * 0.76);
  padding: 0.1em 0.45em;
  border-radius: 4px;
  border: 1px solid var(--line);
  background: var(--field);
  color: var(--text2);
  white-space: nowrap;
}
.route-pill.divine {
  border-color: color-mix(in srgb, var(--accent) 45%, var(--line));
  color: var(--accent);
}
.route-pill.chaos {
  border-color: color-mix(in srgb, var(--chaos) 45%, var(--line));
  color: var(--chaos);
}

.profit-cell {
  display: flex;
  align-items: baseline;
  justify-content: flex-end;
  gap: 0.45em;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.profit-pct {
  color: var(--good);
  font-weight: 600;
}
.profit-net {
  font-size: calc(var(--u) * 0.78);
  color: var(--muted);
}

.vol-cell {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 0.35em;
  font-variant-numeric: tabular-nums;
  color: var(--text2);
  font-size: calc(var(--u) * 0.84);
}
.liq-dot {
  width: 0.48em;
  height: 0.48em;
  border-radius: 50%;
  flex: none;
}
.liq-dot.high {
  background: var(--good);
}
.liq-dot.medium {
  background: var(--warn);
}
.liq-dot.low {
  background: var(--muted);
}

.links-cell {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 0.2em;
}
.icon-link {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.65em;
  height: 1.65em;
  padding: 0;
  border: none;
  border-radius: 3px;
  background: transparent;
  color: var(--muted);
}
.icon-link:hover {
  background: var(--btn);
  color: var(--text);
}

/* Inline pinned Trade Playbook */
.playbook-inline {
  padding: 0.55em 0.8em 0.65em 1.75em;
  background: var(--field);
  border-top: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
  display: flex;
  flex-direction: column;
  gap: 0.45em;
}
.pb-header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.3em 0.8em;
}
.pb-title {
  font-size: calc(var(--u) * 0.74);
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--accent);
  font-weight: 600;
}
.pb-rates {
  font-size: calc(var(--u) * 0.78);
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.pb-steps {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.55em;
}
.pb-step {
  display: flex;
  align-items: flex-start;
  gap: 0.45em;
  padding: 0.42em 0.55em;
  border-radius: 4px;
  background: var(--pane-solid);
  border: 1px solid var(--line);
}
.pb-icon {
  flex: none;
  margin-top: 0.14em;
  color: var(--accent);
}
.pb-step-text {
  min-width: 0;
}
.pb-step-head {
  font-size: calc(var(--u) * 0.8);
  color: var(--text);
  font-weight: 600;
  margin-bottom: 0.12em;
}
.pb-step-sub {
  font-size: calc(var(--u) * 0.8);
  color: var(--text2);
  font-variant-numeric: tabular-nums;
}
.pb-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.3em 0.8em;
  padding-top: 0.3em;
  border-top: 1px solid color-mix(in srgb, var(--line) 55%, transparent);
}
.pb-pnl {
  font-size: calc(var(--u) * 0.82);
  color: var(--good);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.pb-vol-note {
  font-size: calc(var(--u) * 0.76);
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}

.table-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.3em 0.8em;
  padding: 0.38em 0.7em;
  font-size: calc(var(--u) * 0.74);
  color: var(--muted);
  border-top: 1px solid var(--line);
  background: var(--raised);
}

/* Floating hover Trade Playbook tooltip */
.playbook-tooltip {
  position: fixed;
  z-index: 60;
  width: 360px;
  max-width: calc(100vw - 20px);
  padding: 0.6em 0.75em;
  border-radius: 6px;
  background: var(--lead-solid);
  border: 1px solid var(--edge);
  box-shadow: 0 8px 24px var(--shade);
  pointer-events: none;
  display: flex;
  flex-direction: column;
  gap: 0.35em;
}
.tt-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.5em;
}
.tt-item {
  font-size: calc(var(--u) * 0.88);
  font-weight: 600;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tt-pct {
  font-size: calc(var(--u) * 0.88);
  font-weight: 600;
  color: var(--good);
  font-variant-numeric: tabular-nums;
  flex: none;
}
.tt-rates {
  font-size: calc(var(--u) * 0.76);
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.tt-steps {
  display: flex;
  flex-direction: column;
  gap: 0.25em;
  padding: 0.35em 0.45em;
  border-radius: 4px;
  background: var(--pane-solid);
  border: 1px solid var(--line);
}
.tt-step {
  display: flex;
  align-items: baseline;
  gap: 0.4em;
  font-size: calc(var(--u) * 0.79);
  color: var(--text2);
  font-variant-numeric: tabular-nums;
}
.tt-num {
  flex: none;
  width: 1.25em;
  height: 1.25em;
  border-radius: 50%;
  background: var(--raised);
  color: var(--accent);
  font-size: calc(var(--u) * 0.72);
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.tt-summary {
  font-size: calc(var(--u) * 0.8);
  color: var(--good);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.tt-hint {
  font-size: calc(var(--u) * 0.72);
  color: var(--muted);
}
</style>
