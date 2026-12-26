<script setup lang="ts">
// Currency prices (poe.ninja): on/off and the currencies they're shown in.
import { computed, onMounted, onUnmounted, ref } from "vue";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getSettings, saveSettings, type Settings } from "../settings";
import { CATEGORY_NAMES, prices, PRICE_UNITS, refreshPrices, type PriceUnit } from "../prices";
import { gameName, t } from "../i18n";

const settings = ref<Settings | null>(null);
const refreshing = ref(false);

async function refreshNow() {
  if (!settings.value || refreshing.value) return;
  refreshing.value = true;
  try {
    await refreshPrices(settings.value.prices, true);
  } finally {
    refreshing.value = false;
  }
}

async function update(change: Partial<Settings["prices"]>) {
  if (!settings.value) return;
  settings.value = { ...settings.value, prices: { ...settings.value.prices, ...change } };
  const next = await saveSettings({ prices: change });
  refreshPrices(next.prices);
}
function toggleUnit(id: PriceUnit) {
  const units = settings.value!.prices.units;
  update({ units: units.includes(id) ? units.filter((u) => u !== id) : [...units, id] });
}

const updated = computed(() => {
  const s = prices.snapshot;
  return s ? new Date(s.fetchedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
});

const names = (categories: string[]) => categories.map((c) => t(CATEGORY_NAMES[c] ?? c)).join(", ");
const kept = computed(() => (prices.snapshot && !prices.snapshot.missing?.length ? prices.failed : []));

let unlisten: UnlistenFn | undefined;
onMounted(async () => {
  settings.value = await getSettings();
  unlisten = await listen<Settings>("settings-changed", ({ payload }) => (settings.value = payload));
  refreshPrices(settings.value.prices);
});
onUnmounted(() => unlisten?.());
</script>

<template>
  <div v-if="settings" class="prices-group">
    <h3 class="settings-group-title">{{ t("Currency prices (poe.ninja)") }}</h3>
    <div class="settings-capsule">
      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-name">{{ t("Show currency prices") }}</span>
          <span class="setting-desc">{{ t("Fetch hourly poe.ninja prices for currencies, runes, and fragments.") }}</span>
        </div>
        <div class="setting-control">
          <input
            type="checkbox"
            class="pill-toggle"
            :aria-label="t('Show currency prices')"
            :checked="settings.prices.enabled"
            @change="update({ enabled: !settings.prices.enabled })"
          />
        </div>
      </div>

      <template v-if="settings.prices.enabled">
        <div class="setting-row">
          <div class="setting-info">
            <span class="setting-name">{{ t("Display units") }}</span>
            <span class="setting-desc">{{ t("Choose which currencies to show values in.") }}</span>
          </div>
          <div class="setting-control unit-checks">
            <label v-for="u in PRICE_UNITS" :key="u.id" class="unit-check">
              <input type="checkbox" :checked="settings.prices.units.includes(u.id)" @change="toggleUnit(u.id)" />
              <span>{{ t(gameName(u.name)) }}</span>
            </label>
          </div>
        </div>

        <div class="setting-row">
          <div class="setting-info">
            <span class="setting-name">{{ t("Price data") }}</span>
            <span class="setting-desc">
              <template v-if="prices.error && !prices.failed.length">{{ t("Couldn't fetch prices:") }} {{ prices.error }}</template>
              <template v-else-if="prices.snapshot">{{ t("{league} · updated {time} (hourly).", { league: prices.snapshot.league, time: updated }) }}</template>
              <template v-else-if="prices.failed.length">{{ t("poe.ninja didn't respond; will retry later.") }}</template>
              <template v-else>{{ t("Refreshes automatically every hour.") }}</template>
            </span>
            <span v-if="prices.snapshot?.missing?.length" class="setting-desc missing">
              {{ t("Missing: {list}. Will retry later.", { list: names(prices.snapshot.missing) }) }}
            </span>
            <span v-else-if="kept.length" class="setting-desc missing">
              {{ t("Incomplete refresh ({list}); keeping previous prices.", { list: names(kept) }) }}
            </span>
          </div>
          <div class="setting-control">
            <button type="button" class="refresh" :disabled="refreshing" @click="refreshNow">
              {{ refreshing ? t("Refreshing…") : t("Refresh now") }}
            </button>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.unit-checks { display: flex; flex-wrap: wrap; gap: 0.7em; }
.unit-check { display: inline-flex; align-items: center; gap: 0.35em; cursor: pointer; font-size: calc(var(--u) * 0.88); }
.missing { color: var(--warn); }
</style>
