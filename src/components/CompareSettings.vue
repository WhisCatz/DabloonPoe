<script setup lang="ts">
// Compare item: toggle gear comparison, upgrade search threshold, and manage saved equipped gear paper doll.
import { computed, onMounted, onUnmounted, ref } from "vue";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { openUrl } from "@tauri-apps/plugin-opener";
import GearPaperDoll from "./GearPaperDoll.vue";
import { applyChanges, getSettings, saveSettings, type Changes, type ScoreLevel, type Settings } from "../settings";
import { modData, readItem } from "../mod-data";
import { activeProfile, resolveProfileRules } from "../profiles";
import { itemVerdict, scoreSkipped, type ItemRules } from "../item/item-rules";
import { WEAPON_SLOTS } from "../item/gear-slots";
import { DEFAULT_UPGRADE_MIN_PERCENT, UNKNOWN_BASE, clampUpgradeMinPercent, tradeUrl, upgradeSearch } from "../item/trade";
import { followLeague, LEAGUE_UNKNOWN } from "../league";
import { refreshPrices } from "../prices";
import { t } from "../i18n";

const settings = ref<Settings | null>(null);
const upgradeError = ref<string | null>(null);

const UPGRADE_PRESETS = [100, 105, 110, 115];

const DEFAULT_LEVELS: ScoreLevel[] = [
  { min: null, max: 260, label: "Brick", color: "#ff8a8a", listing: "dim" },
  { min: 260, max: 440, label: "Good", color: "#7fb7ff", listing: "normal" },
  { min: 440, max: 650, label: "Great", color: "#8fd6a8", listing: "highlight" },
  { min: 650, max: null, label: "Legendary", color: "#e5c06b", listing: "highlight" },
];

const check = computed(() => settings.value!.mapCheck);
const profile = computed(() => activeProfile(check.value));
const rules = computed<ItemRules>(() => resolveProfileRules(profile.value));

const levels = computed(() => {
  const saved = settings.value?.itemCheck?.levels;
  if (!saved?.length) return DEFAULT_LEVELS;
  if (saved.every((l) => l.max === undefined)) return saved.map((l, i) => ({ ...l, max: saved[i + 1]?.min ?? null }));
  return saved;
});

const upgradeMinPercent = computed(() =>
  clampUpgradeMinPercent(settings.value?.itemCheck?.upgradeMinPercent ?? DEFAULT_UPGRADE_MIN_PERCENT),
);

const leagues = followLeague(
  () => (settings.value ? (settings.value.prices?.league ?? "") : undefined),
  () => refreshPrices(settings.value?.prices),
);

async function save(changes: Changes<Settings>) {
  if (settings.value) settings.value = applyChanges(settings.value, changes);
  await saveSettings(changes);
}

async function saveItemCheck(change: Partial<Settings["itemCheck"]>) {
  await save({ itemCheck: change });
}

function setUpgradePercent(raw: number) {
  saveItemCheck({ upgradeMinPercent: clampUpgradeMinPercent(raw) });
}

const slotOrder = (slot: string) => {
  const i = WEAPON_SLOTS.indexOf(slot);
  return i < 0 ? 9 : i;
};

const myGear = computed(() =>
  Object.entries(settings.value?.myGear ?? {})
    .filter(([slot]) => slot !== "Weapon 2" && slot !== "Offhand 2")
    .map(([slot, text]) => {
      const item = readItem(text);
      const scored = item && settings.value?.itemCheck?.showScore && !scoreSkipped(item, settings.value.itemCheck.scoreSkip) ? itemVerdict(item, modData, rules.value, levels.value) : undefined;
      return { slot, name: item?.name || item?.baseType || t("Unknown item"), base: item?.name ? item.baseType : "", rarity: item?.rarity ?? "", scored };
    })
    .sort((a, b) => slotOrder(a.slot) - slotOrder(b.slot) || a.slot.localeCompare(b.slot)),
);

const gearTotal = computed(() => {
  const scored = myGear.value.filter((g) => g.scored);
  return { total: Math.round(scored.reduce((sum, g) => sum + (g.scored?.total ?? 0), 0)), count: scored.length, left: myGear.value.filter((g) => !g.scored).length };
});

async function removeGear(slot: string | null) {
  if (!settings.value) return;
  const slots = slot ? [slot] : Object.keys((await getSettings()).myGear ?? {});
  await save({ myGear: Object.fromEntries(slots.map((s) => [s, null])) });
}

async function findGearUpgrade(slot: string) {
  upgradeError.value = null;
  const text = settings.value?.myGear?.[slot];
  if (!text) return;
  const item = readItem(text);
  if (!item) return;
  if (!(await leagues.resolve())) {
    upgradeError.value = t(LEAGUE_UNKNOWN);
    return;
  }
  const search = upgradeSearch(item, modData, settings.value?.trade, rules.value, upgradeMinPercent.value);
  if (!search.found.searchable) {
    upgradeError.value = t(UNKNOWN_BASE);
    return;
  }
  await openUrl(tradeUrl(search.query, leagues.league.value));
}

let unlisten: UnlistenFn | undefined;
onMounted(async () => {
  settings.value = await getSettings();
  unlisten = await listen<Settings>("settings-changed", ({ payload }) => (settings.value = payload));
});
onUnmounted(() => {
  unlisten?.();
  leagues.stop();
});
</script>

<template>
  <section v-if="settings" class="compare-settings">
    <h2>{{ t("Compare item") }}</h2>

    <h3 class="settings-group-title">{{ t("Compare item") }}</h3>
    <div class="settings-capsule">
      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-name">{{ t("Compare with my gear") }}</span>
          <span class="setting-desc">{{ t("Save equipped items via \"This is my gear\" to compare upgrades side by side.") }}</span>
        </div>
        <div class="setting-control">
          <input
            type="checkbox"
            class="pill-toggle"
            :aria-label="t('Compare with my gear')"
            :checked="settings.itemCheck?.compare !== false"
            @change="saveItemCheck({ compare: settings.itemCheck?.compare === false })"
          />
        </div>
      </div>

      <div v-if="settings.itemCheck?.compare !== false" class="setting-row">
        <div class="setting-info">
          <span class="setting-name">{{ t("Upgrade search minimum") }}</span>
          <span class="setting-desc">{{ t("Minimum stat % used when opening \"Find upgrade\" on the trade site (100% = exact, 105% = +5% higher).") }}</span>
        </div>
        <div class="setting-control upgrade-pct">
          <div class="pct-chips">
            <button
              v-for="pct in UPGRADE_PRESETS"
              :key="pct"
              type="button"
              class="pct-chip"
              :class="{ on: upgradeMinPercent === pct }"
              @click="setUpgradePercent(pct)"
            >{{ pct }}%</button>
          </div>
          <label class="pct-input-wrap">
            <input
              type="number"
              class="pct-input"
              min="100"
              max="200"
              step="1"
              :aria-label="t('Upgrade search minimum')"
              :value="upgradeMinPercent"
              @change="setUpgradePercent(Number(($event.target as HTMLInputElement).value))"
            />
            <span class="pct-unit">%</span>
          </label>
        </div>
      </div>
    </div>

    <template v-if="settings.itemCheck?.compare !== false">
      <h3 class="settings-group-title">{{ t("Saved gear") }}</h3>
      <div class="settings-capsule">
        <div class="setting-row stack">
          <GearPaperDoll
            :my-gear="settings.myGear"
            :rules="rules"
            :score-levels="levels"
            :score-skip="settings.itemCheck?.scoreSkip"
            :show-score="!!settings.itemCheck?.showScore"
            @remove="(slot) => removeGear(slot)"
            @find-upgrade="findGearUpgrade"
            @reset-all="removeGear(null)"
          />
          <p v-if="upgradeError" class="upgrade-error">{{ upgradeError }}</p>
          <p v-if="gearTotal.count" class="gear-total">
            <strong>{{ t("Total gear score: {n}", { n: gearTotal.total }) }}</strong>
            <span class="setting-desc">
              {{ gearTotal.count === 1 ? t("1 item") : t("{n} items, average {avg}", { n: gearTotal.count, avg: Math.round(gearTotal.total / gearTotal.count) }) }}<template v-if="gearTotal.left"> · {{ t("{n} not scored", { n: gearTotal.left }) }}</template>
            </span>
          </p>
        </div>
      </div>
    </template>
  </section>
</template>

<style scoped>
.compare-settings { display: flex; flex-direction: column; }
.upgrade-pct { display: flex; align-items: center; gap: 0.45em; flex-wrap: wrap; justify-content: flex-end; }
.pct-chips { display: inline-flex; gap: 0.25em; }
.pct-chip { padding: 0.16em 0.48em; font-size: calc(var(--u) * 0.8); font-variant-numeric: tabular-nums; border-radius: 4px; border: 1px solid var(--line); background: var(--field); color: var(--text2); }
.pct-chip:hover { border-color: var(--line2); background: var(--btn-hover); color: var(--text); }
.pct-chip.on { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 18%, var(--field)); color: var(--text); }
.pct-input-wrap { display: inline-flex; align-items: center; gap: 0.2em; }
.pct-input { width: 4.1em; padding: 0.16em 0.35em; text-align: right; font-size: calc(var(--u) * 0.84); font-variant-numeric: tabular-nums; border-radius: 4px; border: 1px solid var(--line); background: var(--field); color: var(--text); }
.pct-unit { font-size: calc(var(--u) * 0.82); color: var(--muted); }
.upgrade-error { margin: 0.2em 0 0; font-size: calc(var(--u) * 0.82); color: var(--bad); }
.gear-total { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0.5em; margin: 0.2em 0 0; color: var(--text); }
</style>
