<script setup lang="ts">
// Compact Stash Value view shared by the overlay and main window.
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { t } from "../i18n";
import { prices, refreshPrices } from "../prices";
import type { Settings, StashBadgeMode } from "../settings";
import CoreModeSwitch, { type CoreMode } from "./CoreModeSwitch.vue";
import {
  clearLeagueSnapshots,
  clearTabSnapshot,
  editSlotCount,
  evaluateAllTabs,
  formatCurrencyName,
  formatTotalPair,
  loadStashStore,
  stashState,
  stashTabLabel,
  type EvaluatedStashRow,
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
  setBadges: [mode: StashBadgeMode];
  layout: [];
}>();

const activeTab = ref<string>("all");
const showDust = ref(false);
const editingKey = ref<string | null>(null);
const editDraft = ref("");
const editInput = ref<HTMLInputElement | null>(null);

const activeLeague = computed(() => props.league || prices.snapshot?.league || "Standard");
const badgeMode = computed<StashBadgeMode>(() => props.settings?.stashValue?.badges ?? "unit");
const minChaos = computed(() => (showDust.value ? 0 : (props.settings?.stashValue?.minChaos ?? 1)));
const scanKeyLabel = computed(() => {
  const b = props.settings?.shortcuts?.stashScan;
  return b?.code ? b.label : "Alt + S";
});

const overview = computed(() =>
  evaluateAllTabs(
    stashState.store.leagues[activeLeague.value],
    stashState.store.learned,
    prices.snapshot,
    minChaos.value,
  ),
);

// Auto-focus newly scanned tab when a fresh scan arrives.
watch(
  () => stashState.lastScanTab,
  (tab) => {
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

const rows = computed<EvaluatedStashRow[]>(() =>
  currentTabSummary.value ? currentTabSummary.value.visibleRows : overview.value.allVisibleRows,
);

const hiddenCount = computed(() =>
  currentTabSummary.value ? currentTabSummary.value.hiddenCount : overview.value.allHiddenCount,
);

const unnamedCount = computed(() =>
  currentTabSummary.value
    ? currentTabSummary.value.unnamedCount
    : overview.value.tabs.reduce((sum, x) => sum + x.unnamedCount, 0),
);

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
  await editSlotCount(activeLeague.value, r.tab, r.key, parsed);
}

function cancelEdit() {
  editingKey.value = null;
}

async function removeTab(tab: string) {
  await clearTabSnapshot(activeLeague.value, tab);
}

async function clearAll() {
  await clearLeagueSnapshots(activeLeague.value);
  activeTab.value = "all";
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
        <div v-if="currentTabSummary && overview.tabs.length > 1" class="total-block muted-block">
          <span class="total-label">{{ t("All tabs") }}</span>
          <span class="total-secondary">{{ grandTotal.primary }}</span>
        </div>
        <span v-if="latestScannedAt" class="freshness">{{ timeAgo(latestScannedAt) }}</span>
      </div>

      <div class="controls-row">
        <div class="badge-group" role="group" :aria-label="t('On-tab price badges')">
          <span class="ctrl-label">{{ t("Badges") }}</span>
          <button
            v-for="m in (['off', 'unit', 'total'] as const)"
            :key="m"
            type="button"
            class="seg-btn"
            :class="{ active: badgeMode === m }"
            @click="emit('setBadges', m)"
          >
            {{ m === "off" ? t("Off") : m === "unit" ? t("Unit") : t("Total") }}
          </button>
        </div>
        <button
          v-if="overview.tabs.length > 0"
          type="button"
          class="clear-btn"
          :title="t('Clear saved stash snapshots for this league')"
          @click="clearAll"
        >
          {{ t("Clear") }}
        </button>
      </div>
    </div>

    <p v-if="stashState.lastScanNotice" class="notice warn-note">{{ stashState.lastScanNotice }}</p>
    <p v-if="stashState.lastLearnedNote" class="notice good-note">{{ stashState.lastLearnedNote }}</p>

    <div v-if="overview.tabs.length > 0" class="tab-strip">
      <button
        type="button"
        class="tab-pill"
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
        role="button"
        tabindex="0"
        @click="activeTab = tab.tab"
        @keydown.enter.prevent="activeTab = tab.tab"
      >
        <span>{{ stashTabLabel(tab.tab) }}</span>
        <span class="pill-val">{{ formatCurrencyName(tab.totalPrimary, prices.snapshot, true) }}</span>
        <button
          type="button"
          class="pill-x"
          :aria-label="t('Remove {tab}', { tab: stashTabLabel(tab.tab) })"
          @click.stop="removeTab(tab.tab)"
        >
          ×
        </button>
      </div>
    </div>

    <p v-if="unnamedCount > 0" class="hint-line">
      {{ t("{count} unnamed slot(s) — price-check an item in that slot while the tab is open to name it.", { count: unnamedCount }) }}
    </p>
    <p v-if="unclearCount > 0" class="hint-line">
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

    <div v-else class="pane list-wrap">
      <div class="list-head">
        <span>{{ t("Item") }}</span>
        <span class="num">{{ t("Qty") }}</span>
        <span class="num">{{ t("Unit") }}</span>
        <span class="num">{{ t("Total") }}</span>
      </div>
      <div class="list-body">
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
          {{ t("No items above the current minimum value.") }}
        </p>
      </div>
      <div v-if="hiddenCount > 0 || showDust" class="list-foot">
        <span v-if="hiddenCount > 0">
          {{ t("{count} low-value item(s) hidden (still counted in total).", { count: hiddenCount }) }}
        </span>
        <span v-else>{{ t("Showing all scanned items.") }}</span>
        <button type="button" class="link-btn" @click="showDust = !showDust">
          {{ showDust ? t("Hide low value") : t("Show all") }}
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
.controls-row {
  display: flex;
  align-items: center;
  gap: 0.45em;
}
.badge-group {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: 5px;
  background: var(--field);
  border: 1px solid var(--line);
}
.ctrl-label {
  font-size: calc(var(--u) * 0.74);
  color: var(--muted);
  padding: 0 0.38em;
}
.seg-btn {
  padding: 0.14em 0.48em;
  border: none;
  border-radius: 3px;
  background: transparent;
  color: var(--muted);
  font-size: calc(var(--u) * 0.76);
  font-weight: 500;
}
.seg-btn:hover:not(.active) {
  color: var(--text);
}
.seg-btn.active {
  background: var(--raised);
  color: var(--text);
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
.tab-strip {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  gap: 0.3em;
}
.tab-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.38em;
  padding: 0.2em 0.55em;
  border-radius: 5px;
  border: 1px solid var(--line);
  background: var(--pane-solid);
  color: var(--text2);
  font-size: calc(var(--u) * 0.8);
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
  padding: 0 0.2em;
  border: none;
  background: transparent;
  color: var(--muted);
  font-size: 1em;
  line-height: 1;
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
  grid-template-columns: minmax(0, 1.8fr) 4.4em 5.6em 6.6em;
  align-items: center;
  gap: 0.4em;
  padding: 0.22em 0.3em;
}
.list-head {
  flex: none;
  border-bottom: 1px solid var(--line);
  font-size: calc(var(--u) * 0.74);
  color: var(--muted);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.list-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  max-height: 52vh;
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
