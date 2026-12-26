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
  <div v-if="settings" class="settings-capsule league-bar">
    <div class="setting-row">
      <div class="setting-info">
        <span class="setting-name">{{ t("League") }}</span>
        <span class="setting-desc">
          {{ t("Used for all price checks and currency rates.") }}
          <template v-if="leagueError"> · {{ leagueError }}</template>
        </span>
      </div>
      <div class="setting-control">
        <select :value="settings.prices.league" :aria-label="t('League')" @change="setLeague(($event.target as HTMLSelectElement).value)">
          <option value="">
            {{ currentLeague(prices.leagues) ? t("Auto ({league})", { league: currentLeague(prices.leagues) }) : t("Auto (softcore)") }}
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
    </div>
  </div>
</template>

<style scoped>
.league-bar { margin-bottom: 0.9em; }
</style>
