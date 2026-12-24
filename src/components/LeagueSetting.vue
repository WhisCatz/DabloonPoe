<script setup lang="ts">
// The league, at the top of the options: used by every check (currency prices, price check).
import { onMounted, onUnmounted, ref } from "vue";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getSettings, saveSettings, type Settings } from "../settings";
import { currentLeague, loadLeagues, prices, refreshPrices } from "../prices";
import { t } from "../i18n";

const settings = ref<Settings | null>(null);
const leagueError = ref("");

async function setLeague(league: string) {
  const next = await saveSettings({ prices: { league } });
  settings.value = next;
  refreshPrices(next.prices);
}

let unlisten: UnlistenFn | undefined;
onMounted(async () => {
  settings.value = await getSettings();
  unlisten = await listen<Settings>("settings-changed", ({ payload }) => (settings.value = payload));
  loadLeagues().catch((e) => (leagueError.value = String(e)));
});
onUnmounted(() => unlisten?.());
</script>

<template>
  <div v-if="settings" class="league pane option-body">
    <div class="row">
      <span class="name">{{ t("League") }}</span>
      <select :value="settings.prices.league" @change="setLeague(($event.target as HTMLSelectElement).value)">
        <option value="">
          {{ currentLeague(prices.leagues) ? t("Current league: {league}", { league: currentLeague(prices.leagues) }) : t("Current league (softcore)") }}
        </option>
        <option v-for="l in prices.leagues" :key="l.name" :value="l.name">{{ l.displayName }}</option>
        <option
          v-if="settings.prices.league && !prices.leagues.some((l) => l.name === settings!.prices.league)"
          :value="settings.prices.league"
        >
          {{ settings.prices.league }}
        </option>
      </select>
    </div>
    <p class="help">
      {{ t("Used by every check: the currency prices and the price check.") }}
      <template v-if="!settings.prices.league">{{ t("Follows the new league by itself when it starts.") }}</template>
      <template v-if="leagueError"> · {{ leagueError }}</template>
    </p>
  </div>
</template>

<style scoped>
.league { margin-bottom: 0.5em; padding: 0.5em 0.9em; border-radius: 9px; }
.league .row { margin: 0; }
.league .name { font-size: calc(var(--u) * 1.05); font-weight: 800; }
</style>
