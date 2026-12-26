<script setup lang="ts">
// Compare item: toggle gear comparison, manage saved equipped gear paper doll, and weapon set mode.
import { computed, onMounted, onUnmounted, ref } from "vue";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import GearPaperDoll from "./GearPaperDoll.vue";
import { applyChanges, getSettings, saveSettings, type Changes, type ScoreLevel, type Settings } from "../settings";
import { modData, readItem } from "../mod-data";
import { activeProfile, resolveProfileRules } from "../profiles";
import { itemVerdict, scoreSkipped, type ItemRules } from "../item/item-rules";
import { WEAPON_SLOTS, inactiveSlot } from "../item/gear-slots";
import { t } from "../i18n";

const settings = ref<Settings | null>(null);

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

async function save(changes: Changes<Settings>) {
  if (settings.value) settings.value = applyChanges(settings.value, changes);
  await saveSettings(changes);
}

async function saveItemCheck(change: Partial<Settings["itemCheck"]>) {
  await save({ itemCheck: change });
}

const slotOrder = (slot: string) => {
  const i = WEAPON_SLOTS.indexOf(slot);
  return i < 0 ? 9 : i;
};

const myGear = computed(() =>
  Object.entries(settings.value?.myGear ?? {})
    .map(([slot, text]) => {
      const item = readItem(text);
      const scored = item && settings.value?.itemCheck?.showScore && !scoreSkipped(item, settings.value.itemCheck.scoreSkip) ? itemVerdict(item, modData, rules.value, levels.value) : undefined;
      const inactive = inactiveSlot(slot, settings.value?.itemCheck?.weaponSets, settings.value?.itemCheck?.activeSet);
      return { slot, name: item?.name || item?.baseType || t("Unknown item"), base: item?.name ? item.baseType : "", rarity: item?.rarity ?? "", scored, inactive };
    })
    .sort((a, b) => slotOrder(a.slot) - slotOrder(b.slot) || a.slot.localeCompare(b.slot)),
);

const hasWeapons = computed(() => myGear.value.some((g) => WEAPON_SLOTS.includes(g.slot)));
const weaponSets = computed(() => settings.value?.itemCheck?.weaponSets ?? "swap");
const activeSet = computed(() => settings.value?.itemCheck?.activeSet ?? 1);

const gearTotal = computed(() => {
  const scored = myGear.value.filter((g) => g.scored && !g.inactive);
  return { total: Math.round(scored.reduce((sum, g) => sum + (g.scored?.total ?? 0), 0)), count: scored.length, left: myGear.value.filter((g) => !g.scored && !g.inactive).length };
});

async function removeGear(slot: string | null) {
  if (!settings.value) return;
  const slots = slot ? [slot] : Object.keys((await getSettings()).myGear ?? {});
  await save({ myGear: Object.fromEntries(slots.map((s) => [s, null])) });
}

let unlisten: UnlistenFn | undefined;
onMounted(async () => {
  settings.value = await getSettings();
  unlisten = await listen<Settings>("settings-changed", ({ payload }) => (settings.value = payload));
});
onUnmounted(() => unlisten?.());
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

      <div v-if="settings.itemCheck?.compare !== false && hasWeapons" class="setting-row">
        <div class="setting-info">
          <span class="setting-name">{{ t("Weapon sets") }}</span>
          <span class="setting-desc">{{ t("Choose whether one active weapon set or both count toward total score.") }}</span>
        </div>
        <div class="setting-control">
          <select :value="weaponSets" :aria-label="t('Weapon sets')" @change="saveItemCheck({ weaponSets: ($event.target as HTMLSelectElement).value as 'swap' | 'both' })">
            <option value="swap">{{ t("Active set only") }}</option>
            <option value="both">{{ t("Both sets") }}</option>
          </select>
        </div>
      </div>
    </div>

    <template v-if="settings.itemCheck?.compare !== false">
      <h3 class="settings-group-title">{{ t("Saved gear") }}</h3>
      <div class="settings-capsule">
        <div class="setting-row stack">
          <GearPaperDoll
            :my-gear="settings.myGear"
            :active-set="activeSet"
            :weapon-sets="weaponSets"
            :rules="rules"
            :score-levels="levels"
            :score-skip="settings.itemCheck?.scoreSkip"
            :show-score="!!settings.itemCheck?.showScore"
            @remove="(slot) => removeGear(slot)"
            @reset-all="removeGear(null)"
            @set-active-set="(s) => saveItemCheck({ activeSet: s })"
          />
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
.gear-total { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0.5em; margin: 0.2em 0 0; color: var(--text); }
</style>
