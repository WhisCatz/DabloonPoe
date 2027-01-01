<script setup lang="ts">
// Compact Stash Value view shared by the overlay and main window.
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { t } from "../i18n";
import { prices, refreshPrices } from "../prices";
import type { Settings } from "../settings";
import CoreModeSwitch, { type CoreMode } from "./CoreModeSwitch.vue";
import AppIcon from "./AppIcon.vue";
import ConfirmStrip from "./ConfirmStrip.vue";
import StashTrendChart from "./StashTrendChart.vue";
import {
  clearLeagueSnapshots,
  clearTabSnapshot,
  editSlotCount,
  ensureHistoryBaseline,
  evaluateAllTabs,
  formatCurrencyName,
  formatSignedCurrencyDelta,
  formatTotalPair,
  getStashHistorySeries,
  loadStashStore,
  stashState,
  stashTabLabel,
  type EvaluatedStashRow,
  type StashHistoryRange,
} from "../stash-value";

const props = defineProps<{
  league: string;
  settings: Settings | null;
  disableComparison?: boolean;
  gearCount?: number;
  stashCount?: number;
  overlay?: boolean;
}>();

const emit = defineEmits<{
  switchMode: [mode: CoreMode];
  layout: [];
}>();

const activeTab = ref<string>("all");
const showDust = ref(false);
const searchQuery = ref("");
const editingKey = ref<string | null>(null);
const editDraft = ref("");
const editInput = ref<HTMLInputElement | null>(null);

const activeLeague = computed(() => props.league || prices.snapshot?.league || "Standard");
const minChaos = computed(() => (showDust.value ? 0 : (props.settings?.stashValue?.minChaos ?? 1)));
const scanKeyLabel = computed(() => {
  const b = props.settings?.shortcuts?.stashScan;
  return b?.code ? b.label : "Ctrl + Shift + Q";
});

const overview = computed(() =>
  evaluateAllTabs(
    stashState.store.leagues[activeLeague.value],
    stashState.store.learned,
    prices.snapshot,
    minChaos.value,
    showDust.value,
  ),
);

// Auto-focus newly scanned tab when a fresh scan arrives (including rescans of the same tab).
watch(
  [() => stashState.lastScanSeq, () => stashState.lastScanTab],
  ([, tab]) => {
    if (tab && overview.value.tabs.some((x) => x.tab === tab)) {
      activeTab.value = tab;
    }
    nextTick(() => emit("layout"));
  },
);

watch(
  () => overview.value.tabs.map((x) => x.tab).join(","),
  () => {
    if (activeTab.value !== "all" && !overview.value.tabs.some((x) => x.tab === activeTab.value)) {
      activeTab.value = overview.value.tabs[0]?.tab ?? "all";
    }
    nextTick(() => emit("layout"));
  },
);

const currentTabSummary = computed(() =>
  activeTab.value === "all" ? null : overview.value.tabs.find((x) => x.tab === activeTab.value) ?? null,
);

const trimmedSearch = computed(() => searchQuery.value.trim().toLowerCase());

const rows = computed<EvaluatedStashRow[]>(() => {
  const q = trimmedSearch.value;
  if (!q) {
    return currentTabSummary.value ? currentTabSummary.value.visibleRows : overview.value.allVisibleRows;
  }
  // Auto-include low-value items while searching so any scanned currency/item can be found directly.
  const source = currentTabSummary.value ? currentTabSummary.value.rows : overview.value.allRows;
  return source.filter((r) => {
    if (r.name && r.name.toLowerCase().includes(q)) return true;
    if (activeTab.value === "all" && stashTabLabel(r.tab).toLowerCase().includes(q)) return true;
    return false;
  });
});

const hiddenCount = computed(() =>
  currentTabSummary.value ? currentTabSummary.value.hiddenCount : overview.value.allHiddenCount,
);

const unnamedCount = computed(() =>
  currentTabSummary.value
    ? currentTabSummary.value.unnamedCount
    : overview.value.tabs.reduce((sum, x) => sum + x.unnamedCount, 0),
);

const hiddenUnnamedCount = computed(() => (showDust.value ? 0 : unnamedCount.value));

const hasHiddenRows = computed(() => hiddenCount.value > 0 || hiddenUnnamedCount.value > 0);

const hiddenSummary = computed(() => {
  const low = hiddenCount.value;
  const unnamed = hiddenUnnamedCount.value;
  if (low > 0 && unnamed > 0) {
    return t("{low} low-value and {unnamed} unnamed hidden (low-value still counted in total).", { low, unnamed });
  }
  if (low > 0) {
    return t("{count} low-value item(s) hidden (still counted in total).", { count: low });
  }
  if (unnamed > 0) {
    return t("{count} unnamed slot(s) hidden.", { count: unnamed });
  }
  return t("Showing all scanned items.");
});

const unclearCount = computed(() =>
  currentTabSummary.value
    ? currentTabSummary.value.unreadableCount + currentTabSummary.value.coveredCount
    : overview.value.tabs.reduce((sum, x) => sum + x.unreadableCount + x.coveredCount, 0),
);

const grandTotal = computed(() => formatTotalPair(overview.value.grandTotalPrimary, prices.snapshot));
const activeSubtotal = computed(() =>
  currentTabSummary.value ? formatTotalPair(currentTabSummary.value.totalPrimary, prices.snapshot) : null,
);

const latestScannedAt = computed(() => {
  if (currentTabSummary.value) return currentTabSummary.value.scannedAt;
  return overview.value.tabs.reduce((m, x) => Math.max(m, x.scannedAt), 0);
});

const showTrend = ref(false);
const trendRange = ref<StashHistoryRange>("24h");

const leagueHistory = computed(() => stashState.store.history?.[activeLeague.value] ?? []);
const allRangeHistory = computed(() => getStashHistorySeries(leagueHistory.value, activeTab.value, "all"));
const trendSummary = computed(() => getStashHistorySeries(leagueHistory.value, activeTab.value, trendRange.value));
const sparklineSummary = computed(() =>
  trendSummary.value.points.length >= 2 ? trendSummary.value : allRangeHistory.value,
);
const hasSparkline = computed(() => sparklineSummary.value.points.length >= 2);
const trendTitle = computed(() =>
  currentTabSummary.value
    ? t("{tab} — Value Over Time", { tab: stashTabLabel(currentTabSummary.value.tab) })
    : t("All Tabs — Value Over Time"),
);

const sparklineGeometry = computed(() => {
  const pts = sparklineSummary.value.points;
  const w = 60;
  const h = 16;
  const pad = 2;
  if (pts.length < 2) {
    return { d: "", lastX: 0, lastY: 0, direction: "flat" as const, deltaLabel: "" };
  }
  const min = sparklineSummary.value.low;
  const max = sparklineSummary.value.high;
  const span = max - min || 1;
  const coords = pts.map((p, i) => {
    const x = pad + (i / (pts.length - 1)) * (w - pad * 2);
    const y = h - pad - ((p.value - min) / span) * (h - pad * 2);
    return [x, y] as const;
  });
  const d = coords.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const last = coords[coords.length - 1]!;
  const eps = (prices.snapshot?.units.exalted ?? prices.snapshot?.units.chaos ?? 0.01) * 0.05;
  const delta = sparklineSummary.value.delta;
  const direction: "up" | "down" | "flat" = delta > eps ? "up" : delta < -eps ? "down" : "flat";
  const deltaLabel = formatSignedCurrencyDelta(delta, prices.snapshot, true);
  return { d, lastX: Number(last[0].toFixed(1)), lastY: Number(last[1].toFixed(1)), direction, deltaLabel };
});

const confirmingClear = ref(false);

watch(
  [() => stashState.loaded, activeLeague, () => prices.snapshot, () => overview.value.tabs.length],
  ([loaded, league, snap, tabCount]) => {
    if (loaded && snap && tabCount > 0) {
      void ensureHistoryBaseline(league, snap);
    }
  },
  { immediate: true },
);

function timeAgo(ts: number): string {
  if (!ts) return "";
  const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (sec < 45) return t("just now");
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  return `${hr}h ago`;
}

function rowId(r: EvaluatedStashRow): string {
  return `${r.tab}:${r.key}`;
}

function startEdit(r: EvaluatedStashRow) {
  editingKey.value = rowId(r);
  editDraft.value = r.count !== null ? String(r.count) : "";
  nextTick(() => {
    editInput.value?.focus();
    editInput.value?.select();
  });
}

async function commitEdit(r: EvaluatedStashRow) {
  if (editingKey.value !== rowId(r)) return;
  const parsed = Number(editDraft.value.trim());
  editingKey.value = null;
  if (!Number.isFinite(parsed) || parsed < 0) return;
  await editSlotCount(activeLeague.value, r.tab, r.key, parsed, prices.snapshot);
}

function cancelEdit() {
  editingKey.value = null;
}

async function removeTab(tab: string) {
  await clearTabSnapshot(activeLeague.value, tab, prices.snapshot);
}

function requestClearAll() {
  confirmingClear.value = true;
}

async function confirmClearAll() {
  confirmingClear.value = false;
  await clearLeagueSnapshots(activeLeague.value);
  activeTab.value = "all";
  showTrend.value = false;
}

onMounted(() => {
  void loadStashStore();
  if (props.settings?.prices) void refreshPrices(props.settings.prices);
  nextTick(() => emit("layout"));
});
</script>

<template>
  <section class="stash-view">
    <header class="item-head stash-head">
      <div class="head-row">
        <h2>{{ t("Stash Value") }}</h2>
        <CoreModeSwitch
          mode="stash"
          :disable-comparison="disableComparison"
          :gear-count="gearCount"
          :stash-count="stashCount"
          @select="emit('switchMode', $event)"
        />
      </div>
    </header>

    <div class="pane summary-bar">
      <div class="totals">
        <div class="total-block">
          <span class="total-label">{{ currentTabSummary ? stashTabLabel(currentTabSummary.tab) : t("Total") }}</span>
          <span class="total-main">{{ (activeSubtotal ?? grandTotal).primary }}</span>
          <span v-if="(activeSubtotal ?? grandTotal).secondary" class="total-sub">
            {{ (activeSubtotal ?? grandTotal).secondary }}
          </span>
        </div>
        <span v-if="latestScannedAt" class="freshness">{{ timeAgo(latestScannedAt) }}</span>
        <button
          v-if="overview.tabs.length > 0"
          type="button"
          class="trend-pill"
          :class="[hasSparkline ? sparklineGeometry.direction : 'idle', { active: showTrend }]"
          :title="showTrend ? t('Back to stash items') : t('View stash value trend over time')"
          :aria-pressed="showTrend"
          @click="showTrend = !showTrend"
        >
          <template v-if="hasSparkline">
            <svg class="sparkline-svg" viewBox="0 0 60 16" width="60" height="16" aria-hidden="true">
              <path :d="sparklineGeometry.d" fill="none" class="sparkline-path" />
              <circle :cx="sparklineGeometry.lastX" :cy="sparklineGeometry.lastY" r="2" class="sparkline-dot" />
            </svg>
            <span class="trend-pill-delta">{{ sparklineGeometry.deltaLabel }}</span>
          </template>
          <template v-else>
            <AppIcon name="bar-chart" class="trend-pill-icon" />
            <span class="trend-pill-idle">{{ t("Trend") }}</span>
          </template>
        </button>
      </div>

      <div class="controls-row">
        <span
          v-if="overview.tabs.length > 0"
          class="scan-hint"
          :title="t('Open a specialty stash tab in Path of Exile 2 and press {key} to scan', { key: scanKeyLabel })"
        >
          {{ t("Scan:") }} <kbd>{{ scanKeyLabel }}</kbd>
        </span>
        <button
          v-if="overview.tabs.length > 0"
          type="button"
          class="clear-btn"
          :title="t('Clear saved stash snapshots for this league')"
          @click="requestClearAll"
        >
          {{ t("Clear") }}
        </button>
      </div>
    </div>

    <ConfirmStrip
      v-if="confirmingClear"
      :question="t('Clear all saved stash tabs and trend history for this league?')"
      :action="t('Clear')"
      @yes="confirmClearAll"
      @no="confirmingClear = false"
    />

    <p v-if="stashState.lastScanNotice" class="notice warn-note">{{ stashState.lastScanNotice }}</p>

    <div v-if="overview.tabs.length > 0 && !showTrend" class="search-row">
      <div class="stash-search">
        <AppIcon name="search" class="search-icon" />
        <input
          v-model="searchQuery"
          type="text"
          class="search-input"
          :placeholder="t('Search items…')"
          :aria-label="t('Search stash items')"
          autocomplete="off"
          spellcheck="false"
        />
        <button
          v-if="searchQuery"
          type="button"
          class="search-clear"
          :aria-label="t('Clear search')"
          @click="searchQuery = ''"
        >
          <AppIcon name="x" />
        </button>
      </div>
    </div>

    <div v-if="overview.tabs.length > 0" class="tab-strip">
      <button
        type="button"
        class="tab-pill tab-pill-single"
        :class="{ active: activeTab === 'all' }"
        @click="activeTab = 'all'"
      >
        <span>{{ t("All") }}</span>
        <span class="pill-val">{{ grandTotal.primary }}</span>
      </button>
      <div
        v-for="tab in overview.tabs"
        :key="tab.tab"
        class="tab-pill"
        :class="{ active: activeTab === tab.tab }"
      >
        <button
          type="button"
          class="tab-pill-main"
          @click="activeTab = tab.tab"
        >
          <span>{{ stashTabLabel(tab.tab) }}</span>
          <span class="pill-val">{{ formatCurrencyName(tab.totalPrimary, prices.snapshot, true) }}</span>
        </button>
        <button
          type="button"
          class="pill-x"
          :aria-label="t('Remove {tab}', { tab: stashTabLabel(tab.tab) })"
          @click="removeTab(tab.tab)"
        >
          ×
        </button>
      </div>
    </div>

    <p v-if="!showTrend && showDust && unnamedCount > 0" class="hint-line">
      {{ t("{count} unnamed slot(s) — price-check an item in that slot while the tab is open to name it.", { count: unnamedCount }) }}
    </p>
    <p v-if="!showTrend && unclearCount > 0" class="hint-line">
      {{ t("{count} slot(s) unclear or covered — click any count to edit, or rescan without a tooltip over it.", { count: unclearCount }) }}
    </p>

    <div v-if="overview.tabs.length === 0" class="pane empty-stash">
      <h3>{{ t("No stash tabs scanned yet") }}</h3>
      <p>
        {{ t("Open a specialty stash tab in Path of Exile 2 (Currency, Essence, Abyss, Breach, Ritual, Expedition, Delirium, Fragments, or Socketables) and press") }}
        <kbd>{{ scanKeyLabel }}</kbd>.
      </p>
      <p class="empty-sub">
        {{ t("Each scan saves locally per league with no account login required.") }}
      </p>
    </div>

    <StashTrendChart
      v-else-if="showTrend"
      :title="trendTitle"
      :range="trendRange"
      :summary="trendSummary"
      :price-snapshot="prices.snapshot"
      @update:range="trendRange = $event"
      @close="showTrend = false"
    />

    <div v-else class="pane list-wrap">
      <div class="list-body">
        <div class="list-head">
          <span>{{ t("Item") }}</span>
          <span class="num">{{ t("Qty") }}</span>
          <span class="num">{{ t("Unit") }}</span>
          <span class="num">{{ t("Total") }}</span>
        </div>
        <div v-for="r in rows" :key="rowId(r)" class="item-row" :class="{ unclear: r.unreadable }">
          <span class="col-name">
            <span class="name-text">{{ r.name || t("Unnamed slot") }}</span>
            <span v-if="activeTab === 'all'" class="tab-tag">{{ stashTabLabel(r.tab) }}</span>
          </span>
          <span class="col-qty num">
            <input
              v-if="editingKey === rowId(r)"
              ref="editInput"
              v-model="editDraft"
              type="number"
              min="0"
              class="qty-input"
              @blur="commitEdit(r)"
              @keydown.enter.prevent="commitEdit(r)"
              @keydown.escape.prevent="cancelEdit"
            />
            <button
              v-else
              type="button"
              class="qty-btn"
              :title="t('Click to edit stack count')"
              @click="startEdit(r)"
            >
              <template v-if="r.unreadable">?</template>
              <template v-else>{{ r.approx ? "~" : "" }}{{ r.count ?? 0 }}</template>
              <span v-if="r.edited" class="edited-dot" :title="t('Edited manually')"></span>
            </button>
          </span>
          <span class="col-unit num">
            {{ formatCurrencyName(r.unitPrimary, prices.snapshot, true) }}
          </span>
          <span class="col-total num">
            {{ formatCurrencyName(r.totalPrimary, prices.snapshot) }}
          </span>
        </div>
        <p v-if="rows.length === 0" class="no-rows">
          {{ trimmedSearch ? t('No items match "{query}".', { query: searchQuery.trim() }) : t("No items above the current minimum value.") }}
        </p>
      </div>
      <div v-if="!trimmedSearch && (hasHiddenRows || showDust)" class="list-foot">
        <span>{{ hiddenSummary }}</span>
        <button type="button" class="link-btn" @click="showDust = !showDust">
          {{ showDust ? t("Hide extras") : t("Show all") }}
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.stash-view {
  display: flex;
  flex-direction: column;
  gap: 0.45em;
  min-height: 0;
  flex: 1;
}
.stash-head {
  flex: none;
  margin: 0;
  padding: 0.25em 0.35em 0.35em;
}
.head-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5em;
}
.stash-head h2 {
  font-size: calc(var(--u) * 1.12);
  font-weight: 600;
  margin: 0;
}
.summary-bar {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.45em 0.7em;
  padding: 0.48em 0.7em;
}
.totals {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.3em 0.75em;
}
.total-block {
  display: inline-flex;
  align-items: baseline;
  gap: 0.4em;
}
.total-label {
  font-size: calc(var(--u) * 0.78);
  color: var(--muted);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.total-main {
  font-size: calc(var(--u) * 1.14);
  font-weight: 600;
  color: var(--accent);
  font-variant-numeric: tabular-nums;
}
.total-sub,
.total-secondary {
  font-size: calc(var(--u) * 0.84);
  color: var(--text2);
  font-variant-numeric: tabular-nums;
}
.freshness {
  font-size: calc(var(--u) * 0.76);
  color: var(--muted);
}
.trend-pill {
  align-self: center;
  display: inline-flex;
  align-items: center;
  gap: 0.42em;
  padding: 0.16em 0.48em;
  border-radius: 5px;
  border: 1px solid var(--line);
  background: var(--pane-solid);
  color: var(--muted);
  font-size: calc(var(--u) * 0.76);
  font-variant-numeric: tabular-nums;
  cursor: pointer;
}
.trend-pill:hover {
  border-color: var(--line2);
  background: var(--raised);
}
.trend-pill.active {
  border-color: var(--accent);
  background: var(--raised);
}
.sparkline-svg {
  display: block;
  overflow: visible;
  flex: none;
}
.sparkline-path {
  stroke: var(--accent);
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.sparkline-dot {
  fill: var(--accent);
}
.trend-pill.up .sparkline-path {
  stroke: var(--good);
}
.trend-pill.up .sparkline-dot {
  fill: var(--good);
}
.trend-pill.up .trend-pill-delta {
  color: var(--good);
}
.trend-pill.down .sparkline-path {
  stroke: var(--bad);
}
.trend-pill.down .sparkline-dot {
  fill: var(--bad);
}
.trend-pill.down .trend-pill-delta {
  color: var(--bad);
}
.trend-pill-delta {
  font-weight: 600;
  color: var(--text2);
}
.trend-pill-icon {
  width: 0.95em;
  height: 0.95em;
  color: var(--muted);
}
.trend-pill-idle {
  color: var(--text2);
}
.controls-row {
  display: flex;
  align-items: center;
  gap: 0.5em;
}
.scan-hint {
  display: inline-flex;
  align-items: center;
  gap: 0.3em;
  font-size: calc(var(--u) * 0.76);
  color: var(--muted);
}
.clear-btn {
  padding: 0.2em 0.55em;
  font-size: calc(var(--u) * 0.78);
  color: var(--muted);
}
.clear-btn:hover {
  color: var(--text);
}
.notice {
  flex: none;
  margin: 0;
  padding: 0.35em 0.65em;
  border-radius: 5px;
  font-size: calc(var(--u) * 0.82);
}
.warn-note {
  background: var(--warn-pane);
  color: var(--warn-text);
}
.good-note {
  background: var(--good-pane);
  color: var(--good);
}
.search-row {
  flex: none;
  display: flex;
  align-items: center;
}
.tab-strip {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.3em;
}
.stash-search {
  display: inline-flex;
  align-items: center;
  gap: 0.28em;
  padding: 0.18em 0.48em;
  border-radius: 5px;
  border: 1px solid var(--line);
  background: var(--field);
  color: var(--muted);
  width: 14em;
  max-width: 100%;
  flex: none;
}
.stash-search:focus-within {
  border-color: var(--accent);
  color: var(--text);
}
.search-icon {
  flex: none;
  width: 0.85em;
  height: 0.85em;
  opacity: 0.75;
}
.search-input {
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  color: var(--text);
  font-size: calc(var(--u) * 0.8);
  padding: 0.04em 0;
  outline: none;
}
.search-input::placeholder {
  color: var(--muted);
}
.search-clear {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0.08em;
  border: none;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
}
.search-clear:hover {
  color: var(--text);
}
.tab-pill {
  display: inline-flex;
  align-items: center;
  border-radius: 5px;
  border: 1px solid var(--line);
  background: var(--pane-solid);
  color: var(--text2);
  font-size: calc(var(--u) * 0.8);
}
.tab-pill-single {
  gap: 0.38em;
  padding: 0.2em 0.55em;
  cursor: pointer;
}
.tab-pill-main {
  display: inline-flex;
  align-items: center;
  gap: 0.38em;
  padding: 0.2em 0.35em 0.2em 0.55em;
  border: none;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.tab-pill:hover {
  border-color: var(--line2);
  color: var(--text);
}
.tab-pill.active {
  background: var(--raised);
  border-color: var(--accent);
  color: var(--text);
}
.pill-val {
  color: var(--muted);
  font-variant-numeric: tabular-nums;
  font-size: 0.92em;
}
.tab-pill.active .pill-val {
  color: var(--accent);
}
.pill-x {
  padding: 0.2em 0.45em 0.2em 0.15em;
  border: none;
  background: transparent;
  color: var(--muted);
  font-size: 1em;
  line-height: 1;
  cursor: pointer;
}
.pill-x:hover {
  color: var(--bad);
}
.hint-line {
  flex: none;
  margin: 0;
  padding: 0 0.2em;
  font-size: calc(var(--u) * 0.78);
  color: var(--muted);
}
.empty-stash {
  flex: 1;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 0.45em;
  padding: 1.15em 1.2em;
}
.empty-stash h3 {
  margin: 0;
  font-size: calc(var(--u) * 1.05);
  color: var(--text);
}
.empty-stash p {
  margin: 0;
  font-size: calc(var(--u) * 0.88);
  color: var(--text2);
  line-height: 1.45;
}
.empty-stash .empty-sub {
  font-size: calc(var(--u) * 0.8);
  color: var(--muted);
}
.list-wrap {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 0.4em 0.55em;
  gap: 0.25em;
}
.list-head,
.item-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) calc(var(--u) * 4.2) calc(var(--u) * 5.8) calc(var(--u) * 6.8);
  align-items: center;
  gap: calc(var(--u) * 0.4);
  padding: calc(var(--u) * 0.22) calc(var(--u) * 0.3);
}
.list-head {
  position: sticky;
  top: 0;
  z-index: 1;
  background: var(--pane-solid);
  border-bottom: 1px solid var(--line);
  margin-bottom: 0.15em;
  font-size: calc(var(--u) * 0.74);
  color: var(--muted);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.list-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}
.item-row {
  border-radius: 4px;
  font-size: calc(var(--u) * 0.86);
}
.item-row:hover {
  background: var(--raised);
}
.item-row.unclear {
  background: var(--warn-pane);
}
.col-name {
  display: flex;
  align-items: center;
  gap: 0.4em;
  min-width: 0;
}
.name-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text);
}
.tab-tag {
  flex: none;
  font-size: 0.78em;
  padding: 0.04em 0.36em;
  border-radius: 4px;
  background: var(--field);
  color: var(--muted);
}
.num {
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.col-unit {
  color: var(--muted);
  font-size: 0.92em;
}
.col-total {
  color: var(--text);
  font-weight: 500;
}
.qty-btn {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 0.25em;
  min-width: 2.6em;
  padding: 0.08em 0.35em;
  margin-right: -0.35em;
  border: 1px solid transparent;
  border-radius: 4px;
  background: transparent;
  color: var(--text2);
  font-size: inherit;
  font-variant-numeric: tabular-nums;
}
.qty-btn:hover {
  border-color: var(--line2);
  background: var(--field);
  color: var(--text);
}
.edited-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--accent);
}
.qty-input {
  width: 4em;
  padding: 0.08em 0.25em;
  text-align: right;
  font-size: inherit;
  background: var(--field);
  color: var(--text);
  border: 1px solid var(--accent);
  border-radius: 4px;
}
.no-rows {
  margin: 0.8em 0;
  text-align: center;
  font-size: calc(var(--u) * 0.84);
  color: var(--muted);
}
.list-foot {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5em;
  padding-top: 0.3em;
  border-top: 1px solid var(--line);
  font-size: calc(var(--u) * 0.78);
  color: var(--muted);
}
.link-btn {
  padding: 0.1em 0.4em;
  border: none;
  background: transparent;
  color: var(--accent);
  font-size: inherit;
}
.link-btn:hover {
  text-decoration: underline;
}
</style>
