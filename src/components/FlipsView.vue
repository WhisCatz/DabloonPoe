<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from "vue";
import { openUrl } from "@tauri-apps/plugin-opener";
import { t } from "../i18n";
import { ninjaUrl, prices, refreshPrices } from "../prices";
import type { Settings } from "../settings";
import { findCurrencyFlips, type CurrencyFlip, type FlipMode, type FlipTarget } from "../item/flips";
import type { ExchangeUnitId } from "../item/exchange-pairs";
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
const mode = ref<FlipMode>("fast");
const minVolume = ref<number>(50);
const pinnedMetaId = ref<string | null>(null);
const hoveredFlip = ref<CurrencyFlip | null>(null);
const tooltipPos = ref<{ top: number; left: number }>({ top: 0, left: 0 });
const refreshing = ref(false);
const copiedMetaId = ref<string | null>(null);
let copyTimer: number | undefined;

const MIN_VOLUME_OPTIONS = [10, 50, 100] as const;
const TARGET_OPTIONS: { id: FlipTarget; label: string }[] = [
  { id: "all", label: "Div + Chaos" },
  { id: "divine", label: "→ Div" },
  { id: "chaos", label: "→ Chaos" },
];
const MODE_OPTIONS: { id: FlipMode; label: string; title: string }[] = [
  {
    id: "fast",
    label: "Fast Fill",
    title: "Competitive limit prices nudged inside the spread and anchored to live poe.ninja prices so orders fill faster",
  },
  {
    id: "max",
    label: "Max Profit",
    title: "Full hourly VWAP spread for wider margin (orders may take longer to fill)",
  },
];

const activeLeague = computed(() => props.league || props.settings?.prices?.league || prices.snapshot?.league || "");

/** Live poe.ninja item prices converted to Exalted Orbs for stale-digest cross-checking. */
const referencePrices = computed<Record<string, number> | undefined>(() => {
  const snap = prices.snapshot;
  if (!snap || (activeLeague.value && snap.league.toLowerCase() !== activeLeague.value.toLowerCase())) {
    return undefined;
  }
  const exUnit = snap.units.exalted;
  if (!exUnit || !Number.isFinite(exUnit) || exUnit <= 0) return undefined;
  const out: Record<string, number> = {};
  for (const [name, val] of Object.entries(snap.values)) {
    if (Number.isFinite(val) && val > 0) out[name] = val / exUnit;
  }
  return out;
});

/** Live poe.ninja unit rates in Exalted Orbs for accurate buy-unit conversion and cross-rate drift cues. */
const referenceUnitToEx = computed<Partial<Record<ExchangeUnitId, number>> | undefined>(() => {
  const snap = prices.snapshot;
  if (!snap || (activeLeague.value && snap.league.toLowerCase() !== activeLeague.value.toLowerCase())) {
    return undefined;
  }
  const exUnit = snap.units.exalted;
  if (!exUnit || !Number.isFinite(exUnit) || exUnit <= 0) return undefined;
  const out: Partial<Record<ExchangeUnitId, number>> = { exalted: 1 };
  if (snap.units.chaos && Number.isFinite(snap.units.chaos) && snap.units.chaos > 0) {
    out.chaos = snap.units.chaos / exUnit;
  }
  if (snap.units.divine && Number.isFinite(snap.units.divine) && snap.units.divine > 0) {
    out.divine = snap.units.divine / exUnit;
  }
  return out;
});

const scan = computed(() =>
  findCurrencyFlips(prices.exchange, {
    league: activeLeague.value || undefined,
    target: target.value,
    mode: mode.value,
    minVolume: minVolume.value,
    referencePrices: referencePrices.value,
    referenceUnitToEx: referenceUnitToEx.value,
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

async function copyItemName(flip: CurrencyFlip) {
  try {
    await navigator.clipboard.writeText(flip.itemName);
    copiedMetaId.value = flip.metaId;
    if (copyTimer) window.clearTimeout(copyTimer);
    copyTimer = window.setTimeout(() => {
      if (copiedMetaId.value === flip.metaId) copiedMetaId.value = null;
    }, 1400);
  } catch {
    // Ignore clipboard write failures in non-secure dev contexts.
  }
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
  const cardWidth = 370;
  const cardHeight = 220;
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

onUnmounted(() => {
  if (copyTimer) window.clearTimeout(copyTimer);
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

        <span class="filter-label sep">{{ t("Pricing") }}</span>
        <div class="seg" role="group" :aria-label="t('Limit order pricing mode')">
          <button
            v-for="opt in MODE_OPTIONS"
            :key="opt.id"
            type="button"
            :class="{ active: mode === opt.id }"
            :title="t(opt.title)"
            @click="mode = opt.id; hoveredFlip = null"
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
        <span v-if="scan" class="window-tag" :title="t('Last completed GGG Currency Exchange hourly digest (historical, not live orderbook)')">
          {{ scan.windowLabel }} ({{ scan.ageLabel }})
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

      <div v-else-if="!scan.hasVolumes || !scan.hasStocks" class="pane empty-state">
        <p class="empty-title">{{ t("Updating hourly stock & volume data…") }}</p>
        <p class="empty-sub">
          {{ t("Click Refresh to pull the latest hourly Currency Exchange stock and volumes.") }}
        </p>
      </div>

      <div v-else-if="!scan.flips.length" class="pane empty-state">
        <p class="empty-title">{{ t("No fillable flips match these filters") }}</p>
        <p class="empty-sub">
          {{ t("Try lowering Min vol/hr, switching to Max Profit, or selecting Div + Chaos.") }}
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
                <span
                  v-if="flip.priceMoved"
                  class="moved-pill"
                  :title="t('Live price ({ref}) is above this hourly buy target — verify Market Ratio before ordering', { ref: flip.referenceBuyText || '' })"
                >
                  {{ t("Moved") }}
                </span>
              </span>

              <span class="col-route route-cell">
                <span class="route-pill" :class="flip.sellUnit">{{ flip.routeLabel }}</span>
              </span>

              <span class="col-profit profit-cell">
                <span class="profit-pct">+{{ flip.playbook.realizedProfitPct.toFixed(1) }}%</span>
                <span class="profit-net">{{ flip.playbook.netProfitText }}</span>
              </span>

              <span class="col-vol vol-cell" :title="t('Lowest leg: {vol}/hr (Buy {buy}/hr, Sell {sell}/hr) · Fill risk: {risk}', { vol: flip.lowestLegVolume, buy: flip.buyVolume, sell: flip.sellVolume, risk: flip.fillRiskText })">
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

            <!-- Inline pinned Trade Playbook (matches Faustus I Want | I Have layout) -->
            <div v-if="pinnedMetaId === flip.metaId" class="playbook-inline">
              <div class="pb-header">
                <div class="pb-head-left">
                  <span class="pb-title">{{ t("Trade Playbook") }}</span>
                  <span class="pb-mode-tag">
                    {{ mode === "fast" ? t("Limit · Fast Fill") : t("Limit · Max Profit") }}
                  </span>
                  <button
                    type="button"
                    class="copy-btn"
                    :title="t('Copy item name to paste into Currency Exchange search')"
                    @click.stop="copyItemName(flip)"
                  >
                    {{ copiedMetaId === flip.metaId ? t("Copied!") : t("Copy name") }}
                  </button>
                </div>
                <span class="pb-rates">
                  {{ flip.buyRateText }} · {{ flip.sellRateText }} · {{ flip.crossRateText }}<span v-if="flip.liveCrossRateText" class="pb-live-cross" :title="t('Live poe.ninja rate differs from the hourly Currency Exchange digest')"> ({{ flip.liveCrossRateText }})</span>
                </span>
              </div>
              <div class="pb-steps">
                <div class="pb-step">
                  <AppIcon name="coins" class="pb-icon" />
                  <div class="pb-step-text">
                    <div class="pb-step-head">
                      <span>{{ t("1. Buy {item} (limit order)", { item: flip.itemName }) }}</span>
                      <span v-if="flip.playbook.buyRatioText" class="pb-ratio" :title="t('Faustus Market Ratio (I Want : I Have)')">{{ flip.playbook.buyRatioText }}</span>
                    </div>
                    <div class="pb-step-sub">{{ flip.playbook.buyStepText }}</div>
                  </div>
                </div>
                <div class="pb-step">
                  <AppIcon name="scale" class="pb-icon" />
                  <div class="pb-step-text">
                    <div class="pb-step-head">
                      <span>{{ t("2. Sell for {unit} (limit order)", { unit: flip.sellLabel }) }}</span>
                      <span v-if="flip.playbook.sellRatioText" class="pb-ratio" :title="t('Faustus Market Ratio (I Want : I Have)')">{{ flip.playbook.sellRatioText }}</span>
                    </div>
                    <div class="pb-step-sub">{{ flip.playbook.sellStepText }}</div>
                  </div>
                </div>
              </div>
              <div class="pb-summary">
                <span class="pb-pnl-group">
                  <span class="pb-pnl">{{ flip.playbook.summaryText }}</span>
                  <span class="pb-cap" :title="t('Maximum buy price per item before this flip loses money at the target sell rate')">
                    {{ t("Max buy: {cap}", { cap: flip.playbook.breakEvenBuyText }) }}
                  </span>
                </span>
                <span class="pb-exec">
                  <span v-if="flip.priceMoved && flip.referenceBuyText" class="pb-moved">
                    {{ t("Price moved ({ref})", { ref: flip.referenceBuyText }) }}
                  </span>
                  <span class="pb-vol-note">{{ t("Lowest leg: {vol}/hr", { vol: flip.lowestLegVolume.toLocaleString("en-US") }) }}</span>
                  <span class="pb-risk" :class="flip.fillRisk">{{ t("Fill risk: {risk}", { risk: flip.fillRiskText }) }}</span>
                </span>
              </div>
            </div>
          </div>
        </div>

        <div class="table-foot">
          <span>{{ t("Top {shown} of {total} routes · Hover to preview, click a row to pin", { shown: scan.flips.length, total: scan.totalMatches }) }}</span>
          <span>{{ t("Hourly rates · Place as limit orders") }}</span>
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
        {{ hoveredFlip.buyRateText }} → {{ hoveredFlip.sellRateText }} · {{ t("Max buy: {cap}", { cap: hoveredFlip.playbook.breakEvenBuyText }) }}
      </div>
      <div class="tt-steps">
        <div class="tt-step">
          <span class="tt-num">1</span>
          <span>{{ hoveredFlip.playbook.buyStepText }}<span v-if="hoveredFlip.playbook.buyRatioText" class="tt-ratio"> ({{ hoveredFlip.playbook.buyRatioText }})</span></span>
        </div>
        <div class="tt-step">
          <span class="tt-num">2</span>
          <span>{{ hoveredFlip.playbook.sellStepText }}<span v-if="hoveredFlip.playbook.sellRatioText" class="tt-ratio"> ({{ hoveredFlip.playbook.sellRatioText }})</span></span>
        </div>
      </div>
      <div class="tt-summary">{{ hoveredFlip.playbook.summaryText }}</div>
      <div class="tt-foot">
        <span v-if="hoveredFlip.priceMoved && hoveredFlip.referenceBuyText" class="tt-moved">
          {{ t("Price moved ({ref})", { ref: hoveredFlip.referenceBuyText }) }}
        </span>
        <span v-else class="tt-risk" :class="hoveredFlip.fillRisk">{{ t("Fill risk: {risk}", { risk: hoveredFlip.fillRiskText }) }}</span>
        <span class="tt-hint">{{ t("Click row to pin") }}</span>
      </div>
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
/* Use --u (not em) so .table-head (0.74u) and .flip-row (0.88u) share identical pixel tracks. */
.table-head,
.flip-row {
  display: grid;
  grid-template-columns:
    minmax(0, 1fr)
    calc(var(--u) * 5.8)
    calc(var(--u) * 9.8)
    calc(var(--u) * 4.8)
    calc(var(--u) * 3.4);
  align-items: center;
  gap: calc(var(--u) * 0.55);
  padding: calc(var(--u) * 0.38) calc(var(--u) * 0.65);
}
.table-head {
  font-size: calc(var(--u) * 0.74);
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--muted);
  border-bottom: 1px solid var(--line);
  background: var(--raised);
}
.table-head .col-route {
  text-align: center;
}
.table-head .col-profit,
.table-head .col-vol {
  text-align: right;
}
.table-head .col-vol,
.vol-cell {
  padding-right: calc(var(--u) * 0.35);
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

.route-cell {
  display: flex;
  justify-content: center;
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
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.3em 0.8em;
}
.pb-head-left {
  display: flex;
  align-items: center;
  gap: 0.55em;
}
.pb-title {
  font-size: calc(var(--u) * 0.74);
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--accent);
  font-weight: 600;
}
.pb-mode-tag {
  font-size: calc(var(--u) * 0.72);
  color: var(--muted);
  padding: 0.06em 0.42em;
  border-radius: 3px;
  border: 1px solid var(--line);
  background: var(--raised);
  white-space: nowrap;
}
.moved-pill {
  flex: none;
  font-size: calc(var(--u) * 0.68);
  line-height: 1.25;
  padding: 0.06em 0.36em;
  border-radius: 3px;
  border: 1px solid color-mix(in srgb, var(--warn) 48%, var(--line));
  background: color-mix(in srgb, var(--warn) 12%, transparent);
  color: var(--warn);
  white-space: nowrap;
}
.copy-btn {
  font-size: calc(var(--u) * 0.73);
  padding: 0.1em 0.5em;
  border-radius: 3px;
  border: 1px solid var(--line);
  background: var(--raised);
  color: var(--text2);
  line-height: 1.3;
}
.copy-btn:hover {
  background: var(--btn-hover);
  color: var(--text);
}
.pb-rates {
  font-size: calc(var(--u) * 0.78);
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.pb-live-cross {
  color: var(--warn);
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
  flex: 1;
  min-width: 0;
}
.pb-step-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.4em;
  font-size: calc(var(--u) * 0.8);
  color: var(--text);
  font-weight: 600;
  margin-bottom: 0.12em;
}
.pb-ratio {
  flex: none;
  padding: 0.04em 0.38em;
  border-radius: 3px;
  border: 1px solid var(--line);
  background: var(--field);
  color: var(--accent);
  font-size: calc(var(--u) * 0.72);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.tt-ratio {
  color: var(--accent);
  font-variant-numeric: tabular-nums;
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
.pb-pnl-group {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 0.3em 0.65em;
}
.pb-pnl {
  font-size: calc(var(--u) * 0.82);
  color: var(--good);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.pb-cap {
  font-size: calc(var(--u) * 0.76);
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.pb-exec {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.3em 0.65em;
  font-size: calc(var(--u) * 0.76);
  font-variant-numeric: tabular-nums;
}
.pb-moved,
.tt-moved {
  color: var(--warn);
}
.pb-vol-note {
  color: var(--muted);
}
.pb-risk.low,
.tt-risk.low {
  color: var(--good);
}
.pb-risk.medium,
.tt-risk.medium {
  color: var(--warn);
}
.pb-risk.high,
.tt-risk.high {
  color: var(--bad);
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
  width: 370px;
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
.tt-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5em;
  font-size: calc(var(--u) * 0.72);
}
.tt-hint {
  color: var(--muted);
}
</style>
