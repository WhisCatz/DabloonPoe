<script setup lang="ts">
// Stat ranking: enable rankings, configure Gear Score verdicts, and edit S+ to C modifier tiers.
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { applyChanges, getSettings, saveSettings, type Changes, type FrameSpot, type ListingLook, type ScoreLevel, type Settings } from "../settings";
import { modData } from "../mod-data";
import { activeProfile, isDefaultMarketProfile, resolveProfileRules, withProfile } from "../profiles";
import { DEFAULT_SKIP, DEFAULT_T1_POINTS, UNIQUE_TYPE, scoreTypes, listingLook, verdictColor, ruleClasses, ruleFamilies, withRule, type ItemRules } from "../item/item-rules";
import {
  STAT_CATEGORIES,
  STAT_RANKS,
  categoryOfStat,
  rankOfRule,
  ruleFromRank,
  type StatRank,
} from "../item/stat-ranking";
import { readable } from "../readable-color";
import { remembered } from "../options-place";
import { t } from "../i18n";

const settings = ref<Settings | null>(null);
const search = remembered("items.search", "");
const onlyRuled = remembered("items.onlyRuled", false);
const scope = remembered("items.scope", "");
const skipOpen = remembered("items.skipOpen", false);
const category = remembered("items.category", "all");
const confirmClear = ref(false);

const check = computed(() => settings.value!.mapCheck);
const profile = computed(() => activeProfile(check.value));
const usingDefaultMarket = computed(() => isDefaultMarketProfile(profile.value));
const rules = computed<ItemRules>(() => resolveProfileRules(profile.value));
const classes = computed(() => ruleClasses(modData));
const families = computed(() => ruleFamilies(modData));

watch(
  () => (settings.value ? rules.value.mode : undefined),
  (mode) => {
    if (!mode) return;
    if (mode === "global") scope.value = "";
    else if (mode === "perType" && !scope.value) scope.value = classes.value[0] ?? "";
  },
  { immediate: true },
);

const rows = computed(() => {
  const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
  return families.value
    .filter((f) => !scope.value || f.classes.includes(scope.value))
    .filter((f) => category.value === "all" || categoryOfStat(f.type) === category.value)
    .map((f) => {
      const own = rules.value.rules.find((r) => r.type === f.type && r.itemClass === scope.value);
      const inherited = !own && scope.value && rules.value.mode === "exceptions" ? rules.value.rules.find((r) => r.type === f.type && r.itemClass === "") : undefined;
      return { ...f, label: f.text, own, inherited, rank: rankOfRule(own ?? inherited), ownRank: rankOfRule(own) };
    })
    .filter((f) => (!onlyRuled.value || f.own) && words.every((w) => f.label.toLowerCase().includes(w)));
});
const ruled = computed(() => rules.value.rules.filter((r) => r.itemClass === scope.value).length);

async function save(changes: Changes<Settings>) {
  if (settings.value) settings.value = applyChanges(settings.value, changes);
  await saveSettings(changes);
}
async function saveRules(next: ItemRules) {
  if (!settings.value) return;
  await save({ mapCheck: { profiles: withProfile(check.value, { ...profile.value, items: next }).profiles } });
}
async function saveEnabled(enabled: boolean) {
  await save({ itemCheck: { enabled } });
}
async function saveScore(change: Partial<Settings["itemCheck"]>) {
  await save({ itemCheck: change });
}
const pickProfile = async (index: number) => {
  await save({ mapCheck: { active: index } });
};

const ENDGAME_WARNING = "Best for endgame (ilvl 75+) gear — low-level items naturally roll lower tiers.";
const skipTypes = computed(() => [UNIQUE_TYPE, ...scoreTypes(modData)]);
const skipList = (key: "scoreSkip" | "tradeSkip") => settings.value?.itemCheck?.[key] ?? DEFAULT_SKIP;
function toggleSkip(key: "scoreSkip" | "tradeSkip", type: string) {
  const list = skipList(key);
  saveScore({ [key]: list.includes(type) ? list.filter((s) => s !== type) : [...list, type] });
}

const DEFAULT_LEVELS: ScoreLevel[] = [
  { min: null, max: 260, label: "Brick", color: "#ff8a8a", listing: "dim" },
  { min: 260, max: 440, label: "Good", color: "#7fb7ff", listing: "normal" },
  { min: 440, max: 650, label: "Great", color: "#8fd6a8", listing: "highlight" },
  { min: 650, max: null, label: "Legendary", color: "#e5c06b", listing: "highlight" },
];
const resetLevels = () => saveScore({ levels: DEFAULT_LEVELS });

async function clearAll() {
  confirmClear.value = false;
  await saveRules({ mode: rules.value.mode, preset: "none", rules: [] });
}
async function resetToMarket() {
  confirmClear.value = false;
  await saveRules({ mode: "exceptions", preset: "market", rules: [] });
}
async function setRank(type: string, rank: StatRank) {
  const existing = rules.value.rules.find((r) => r.type === type && r.itemClass === scope.value);
  const next = rankOfRule(existing) === rank ? withRule(rules.value, type, scope.value, null) : withRule(rules.value, type, scope.value, ruleFromRank(rank));
  await saveRules({ ...next, preset: "custom" });
}

const levels = computed(() => {
  const saved = settings.value?.itemCheck?.levels;
  if (!saved?.length) return DEFAULT_LEVELS;
  if (saved.every((l) => l.max === undefined)) return saved.map((l, i) => ({ ...l, max: saved[i + 1]?.min ?? null }));
  return saved;
});
const levelColor = (l: ScoreLevel, i: number) => verdictColor({ rank: i, of: levels.value.length, color: l.color });
function setLevel(i: number, change: Partial<ScoreLevel>) {
  const next = levels.value.map((l, j) => (j === i ? { ...l, ...change } : l));
  saveScore({ levels: next });
}

const SPOTS: { id: FrameSpot; label: string }[] = [
  { id: "none", label: "Off" },
  { id: "title", label: "Title bar" },
  { id: "border", label: "Border" },
];
const numberOrNull = (v: string) => {
  const n = Number(v.trim().replace(",", "."));
  return v.trim() && Number.isFinite(n) ? n : null;
};
const classesShort = (list: string[]) => (list.length > 3 ? `${list.slice(0, 3).join(", ")}… (${list.length})` : list.join(", "));

let unlisten: UnlistenFn | undefined;
onMounted(async () => {
  settings.value = await getSettings();
  unlisten = await listen<Settings>("settings-changed", ({ payload }) => (settings.value = payload));
});
onUnmounted(() => unlisten?.());
</script>

<template>
  <section v-if="settings" class="stat-ranking-settings">
    <h2>{{ t("Stat ranking") }}</h2>

    <h3 class="settings-group-title">{{ t("Stat ranking") }}</h3>
    <div class="settings-capsule">
      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-name">{{ t("Stat rankings & highlights") }}</span>
          <span class="setting-desc">{{ t("Highlight modifiers, score gear, and show rank badges using your build profile.") }}</span>
        </div>
        <div class="setting-control">
          <input
            type="checkbox"
            class="pill-toggle"
            :aria-label="t('Stat rankings & highlights')"
            :checked="settings.itemCheck?.enabled !== false"
            @change="saveEnabled(settings.itemCheck?.enabled === false)"
          />
        </div>
      </div>

      <div v-if="settings.itemCheck?.enabled !== false" class="setting-row">
        <div class="setting-info">
          <span class="setting-name">{{ t("Editing profile") }}</span>
          <span class="setting-desc">{{ t("Rankings below apply to this build profile.") }}</span>
        </div>
        <div class="setting-control">
          <select :value="Math.min(check.active, check.profiles.length - 1)" :aria-label="t('Editing profile')" @change="pickProfile(Number(($event.target as HTMLSelectElement).value))">
            <option v-for="(p, i) in check.profiles" :key="i" :value="i">{{ p.name }}</option>
          </select>
        </div>
      </div>
    </div>

    <template v-if="settings.itemCheck?.enabled !== false">
      <h3 class="settings-group-title">{{ t("Gear score") }}</h3>
      <div class="settings-capsule">
        <div class="setting-row">
          <div class="setting-info">
            <span class="setting-name">{{ t("Show Gear Score") }}</span>
            <span class="setting-desc">{{ t("Scores items from your S+–C rankings and displays a verdict badge.") }}</span>
            <span class="note-warn endgame">{{ t(ENDGAME_WARNING) }}</span>
          </div>
          <div class="setting-control">
            <input
              type="checkbox"
              class="pill-toggle"
              :aria-label="t('Show Gear Score')"
              :checked="!!settings.itemCheck?.showScore"
              @change="saveScore({ showScore: !settings.itemCheck?.showScore })"
            />
          </div>
        </div>

        <template v-if="!!settings.itemCheck?.showScore">
          <div class="setting-row stack">
            <div class="verdict-head">
              <div class="setting-info">
                <span class="setting-name">{{ t("Verdict ranges") }}</span>
                <span class="setting-desc">{{ t("Leave min or max blank for no limit.") }}</span>
              </div>
              <button type="button" class="small" @click="resetLevels">{{ t("Defaults") }}</button>
            </div>
            <div class="levels">
              <span v-for="(l, i) in levels" :key="i" class="level">
                <input type="color" class="colour" :value="levelColor(l, i)" :title="t('Verdict colour')" @change="setLevel(i, { color: ($event.target as HTMLInputElement).value })" />
                <input type="text" class="name-box" :style="{ color: readable(levelColor(l, i)) }" :value="t(l.label)" @change="setLevel(i, { label: ($event.target as HTMLInputElement).value })" />
                <input type="text" inputmode="decimal" class="min" :value="l.min ?? ''" :placeholder="t('no min')" @change="setLevel(i, { min: numberOrNull(($event.target as HTMLInputElement).value) })" />
                <span class="to">{{ t("to") }}</span>
                <input type="text" inputmode="decimal" class="min" :value="l.max ?? ''" :placeholder="t('no max')" @change="setLevel(i, { max: numberOrNull(($event.target as HTMLInputElement).value) })" />
                <select
                  v-if="settings.itemCheck?.tradeVerdicts !== false"
                  class="look"
                  :value="listingLook({ rank: i, of: levels.length, listing: l.listing })"
                  @change="setLevel(i, { listing: ($event.target as HTMLSelectElement).value as ListingLook })"
                >
                  <option value="highlight">{{ t("Highlighted") }}</option>
                  <option value="normal">{{ t("Normal") }}</option>
                  <option value="dim">{{ t("Dimmed") }}</option>
                </select>
              </span>
            </div>
          </div>

          <div class="setting-row">
            <div class="setting-info">
              <span class="setting-name">{{ t("Colour price check listings") }}</span>
              <span class="setting-desc">{{ t("Tint trade listings according to their Gear Score verdict.") }}</span>
            </div>
            <div class="setting-control">
              <input
                type="checkbox"
                class="pill-toggle"
                :aria-label="t('Colour price check listings')"
                :checked="settings.itemCheck?.tradeVerdicts !== false"
                @change="saveScore({ tradeVerdicts: settings.itemCheck?.tradeVerdicts === false })"
              />
            </div>
          </div>

          <div class="setting-row">
            <div class="setting-info">
              <span class="setting-name">{{ t("Overlay verdict colour") }}</span>
              <span class="setting-desc">{{ t("Tint the overlay title bar or border with the item's verdict colour.") }}</span>
            </div>
            <div class="setting-control">
              <select
                :value="settings.itemCheck?.scoreFrame ?? 'none'"
                :aria-label="t('Overlay verdict colour')"
                @change="saveScore({ scoreFrame: ($event.target as HTMLSelectElement).value as FrameSpot })"
              >
                <option v-for="spot in SPOTS" :key="spot.id" :value="spot.id">{{ t(spot.label) }}</option>
              </select>
            </div>
          </div>

          <div class="setting-row stack">
            <details class="skip" :open="skipOpen" @toggle="skipOpen = ($event.target as HTMLDetailsElement).open">
              <summary>
                <span class="setting-name">{{ t("Excluded item types") }}</span>
                <span class="setting-desc">{{ t("{a} from Gear Score, {b} from Price check", { a: skipList('scoreSkip').length, b: skipList('tradeSkip').length }) }}</span>
              </summary>
              <table>
                <thead>
                  <tr><th></th><th>{{ t("Gear score") }}</th><th>{{ t("Price check") }}</th></tr>
                </thead>
                <tbody>
                  <tr v-for="type in skipTypes" :key="type" :class="{ unique: type === UNIQUE_TYPE }">
                    <td>{{ type === UNIQUE_TYPE ? t("Uniques (all)") : type === "Coins" ? t("Coins (Prospero's Coin)") : type }}</td>
                    <td><input type="checkbox" :checked="!skipList('scoreSkip').includes(type)" @change="toggleSkip('scoreSkip', type)" /></td>
                    <td><input type="checkbox" :checked="!skipList('tradeSkip').includes(type)" @change="toggleSkip('tradeSkip', type)" /></td>
                  </tr>
                </tbody>
              </table>
            </details>
          </div>
        </template>
      </div>

      <h3 class="settings-group-title">{{ t("Modifier rankings") }}</h3>
      <div class="settings-capsule">
        <div class="setting-row stack">
          <div class="setting-info">
            <span class="setting-name">{{ t("Stat tiers (S+ / S / A / B / C)") }}</span>
            <span class="setting-desc">{{ t("Unranked modifiers default to C ({n} pts).", { n: DEFAULT_T1_POINTS }) }}</span>
          </div>

          <div class="cat-pills">
            <button type="button" class="filter-pill" :class="{ active: category === 'all' }" @click="category = 'all'">{{ t("All") }}</button>
            <button v-for="c in STAT_CATEGORIES" :key="c.id" type="button" class="filter-pill" :class="{ active: category === c.id }" @click="category = c.id">{{ t(c.label) }}</button>
          </div>

          <div class="filter-bar">
            <select v-if="rules.mode !== 'global'" v-model="scope" :aria-label="t('Item scope')">
              <option v-if="rules.mode === 'exceptions'" value="">{{ t("Global rules") }}</option>
              <option v-for="c in classes" :key="c" :value="c">{{ c }}</option>
            </select>
            <input v-model="search" class="search" type="search" :placeholder="t('Search modifiers…')" />
            <label class="only-ranked"><input v-model="onlyRuled" type="checkbox" /> {{ t("Only ranked") }}</label>
            <span class="count">{{ t("{n} rules", { n: ruled }) }}</span>
          </div>

          <div class="clear-all">
            <template v-if="!confirmClear">
              <button v-if="!usingDefaultMarket" type="button" class="small" @click="resetToMarket">{{ t("Reset to Market Value") }}</button>
              <button type="button" class="small danger" :disabled="!rules.rules.length" @click="confirmClear = true">{{ t("Clear all") }}</button>
            </template>
            <div v-else class="confirm">
              <p>⚠ {{ t("Remove all stat rankings for \"{name}\"?", { name: profile.name }) }}</p>
              <button type="button" class="small danger" @click="clearAll">{{ t("Yes, clear") }}</button>
              <button type="button" class="small" @click="confirmClear = false">{{ t("Cancel") }}</button>
            </div>
          </div>

          <div class="list" data-keep-scroll="items">
            <div v-for="r in rows" :key="r.type" class="mod" :class="{ ruled: r.own }">
              <span class="text" :title="`${t('{n} tiers at most', { n: r.tiers })}\n${r.classes.join(', ')}`">
                {{ r.label }}
                <span class="kind">{{ t(r.kind === "prefix" ? "prefix" : "suffix") }}<template v-if="!scope"> · {{ classesShort(r.classes) }}</template></span>
              </span>
              <span v-if="r.inherited && r.rank" class="inherited">{{ t("global: {rule}", { rule: r.rank }) }}</span>
              <div class="rank-btns">
                <button
                  v-for="rk in STAT_RANKS"
                  :key="rk.id"
                  type="button"
                  class="rank-btn"
                  :class="[`rk-${rk.id.replace('+', 'p')}`, { on: r.ownRank === rk.id, inherited: !r.ownRank && r.rank === rk.id }]"
                  :title="`${rk.label} (${rk.score} pts) — ${rk.description}`"
                  @click="setRank(r.type, rk.id)"
                >
                  {{ rk.short }}
                </button>
              </div>
            </div>
            <p v-if="!rows.length" class="setting-desc">{{ t("No matching modifiers.") }}</p>
          </div>
        </div>
      </div>
    </template>
  </section>
</template>

<style scoped>
.stat-ranking-settings { display: flex; flex-direction: column; }
.endgame { display: inline-block; margin-top: 0.35em; font-size: calc(var(--u) * 0.82); padding: 0.25em 0.6em; }
.verdict-head { display: flex; align-items: center; justify-content: space-between; gap: 0.6em; }
.levels { display: flex; flex-direction: column; gap: 0.35em; }
.level { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 0.35em; }
.levels input.min { width: 4.5em; text-align: center; }
.levels .to { color: var(--muted); }
.levels input.name-box { width: 9.5em; font-weight: 600; }
.skip summary { display: flex; align-items: baseline; gap: 0.55em; }
.skip table { border-collapse: collapse; margin-top: 0.45em; }
.skip th { font-weight: 500; color: var(--muted); font-size: 0.86em; padding: 0 0.8em 0.2em; }
.skip td { padding: 0.12em 0.8em 0.12em 0; }
.skip td:not(:first-child) { text-align: center; }
.skip tr.unique td:first-child { color: var(--defence-text); }
.cat-pills { display: flex; flex-wrap: wrap; gap: 0.3em; }
.filter-pill {
  padding: 0.18em 0.68em;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: transparent;
  color: var(--text2);
  font-size: calc(var(--u) * 0.82);
  font-weight: 600;
}
.filter-pill:hover { border-color: var(--line2); color: var(--text); }
.filter-pill.active { background: var(--accent); border-color: var(--accent); color: var(--sel-ink); }
.filter-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5em; }
.search { width: 14em; }
.only-ranked { display: inline-flex; align-items: center; gap: 0.35em; cursor: pointer; font-size: calc(var(--u) * 0.86); }
.count { font-size: calc(var(--u) * 0.84); color: var(--muted); margin-left: auto; }
.clear-all { display: flex; flex-wrap: wrap; gap: 0.35em; }
.confirm p { flex-basis: 100%; margin: 0; }
.list { max-height: max(18rem, 60vh); overflow-y: auto; display: flex; flex-direction: column; gap: 0.2em; }
.mod { display: flex; flex-wrap: wrap; align-items: center; gap: 0.35em 0.8em; padding: 0.38em 0.7em; border-radius: 6px; background: var(--pane); color: var(--current-mods); }
.mod.ruled { background: var(--prefix); box-shadow: inset 3px 0 0 var(--sel); }
.mod .text { flex: 1 1 15em; min-width: 0; line-height: 1.3; overflow-wrap: anywhere; }
.kind, .inherited { color: var(--muted); font-size: 0.86em; }
.rank-btns { display: inline-flex; gap: 0.2em; flex-shrink: 0; }
.rank-btn { min-width: 2.1em; padding: 0.14em 0.38em; font-size: calc(var(--u) * 0.82); font-weight: 600; border-radius: 4px; border: 1px solid var(--line); background: var(--btn-off); color: var(--muted); cursor: pointer; }
.rank-btn:hover { border-color: var(--line2); color: var(--text); }
.rank-btn.inherited { border-style: dashed; opacity: 0.8; }
</style>
