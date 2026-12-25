<script setup lang="ts">
import AppIcon from "./AppIcon.vue";
// Item check: on/off, how rules apply (global, global with exceptions by item type, or by item
// type only), and every equipment modifier with its tier thresholds for the active build profile
// (the same rules as clicking a tier in the overlay).
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { applyChanges, getSettings, saveSettings, type Changes, type FrameSpot, type ListingLook, type MapProfile, type ScoreLevel, type Settings } from "../settings";
import { modData, readItem } from "../mod-data";
import { activeProfile, isDefaultMarketProfile, resolveProfileRules, withProfile } from "../profiles";
import { DEFAULT_SKIP, DEFAULT_T1_POINTS, NO_RULES, UNIQUE_TYPE, itemVerdict, scoreSkipped, scoreTypes, listingLook, verdictColor, rangeLabel, ruleClasses, ruleFamilies, withRule, type ItemRules, type RuleMode, type RuleRanges } from "../item/item-rules";
import {
  ASCENDANCY_PICKS,
  META_PRESET_DATA,
  STAT_CATEGORIES,
  STAT_PRESETS,
  STAT_RANKS,
  applyPreset,
  categoryOfStat,
  decodeProfileCode,
  encodeProfileCode,
  importPob2Code,
  rankOfRule,
  ruleFromRank,
  type StatRank,
} from "../item/stat-ranking";
import TierMarks from "./TierMarks.vue";
import { readable } from "../readable-color";
import { WEAPON_SLOTS, inactiveSlot, slotTitle } from "../item/gear-slots";
import { remembered } from "../options-place";
import { t } from "../i18n";

const settings = ref<Settings | null>(null);
const search = remembered("items.search", "");
const onlyRuled = remembered("items.onlyRuled", false);
/** The item type whose rules are shown ("" = the global ones). */
const scope = remembered("items.scope", "");
/** "Item types left out", unfolded. */
const skipOpen = remembered("items.skipOpen", false);
/** Simple 5-tier priority builder (default) vs. Advanced raw tier marks & points. */
const editorMode = remembered("items.editorMode", "simple");
/** Active stat category filter in Simple mode ("all" or a STAT_CATEGORIES id). */
const category = remembered("items.category", "all");
/** Selected starter preset / ascendancy in the preset bar. */
const selectedPreset = ref("market");
const selectedAscendancy = ref("");
/** Import/Export & optional PoB2 panels. */
const importPanel = ref<"none" | "code" | "pob2">("none");
const importInput = ref("");
const importStatus = ref<{ ok: boolean; text: string } | null>(null);
const copyDone = ref(false);

const check = computed(() => settings.value!.mapCheck);
const profile = computed(() => activeProfile(check.value));
const usingDefaultMarket = computed(() => isDefaultMarketProfile(profile.value));
const rules = computed<ItemRules>(() => resolveProfileRules(profile.value));
const classes = computed(() => ruleClasses(modData));
const families = computed(() => ruleFamilies(modData));
const shown = (text: string) => text;

const MODES: { id: RuleMode; label: string; help: string }[] = [
  { id: "global", label: "Global", help: "One rule per modifier, for every item." },
  { id: "exceptions", label: "Global, with exceptions by item type", help: "One rule per modifier, and other tiers for some item types (life on helmets…)." },
  { id: "perType", label: "By item type", help: "Separate rules for each item type: helmets, gloves, bows…" },
];

// The scope follows the mode: none in global mode, an item type in "by item type" mode.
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
    .filter((f) => editorMode.value !== "simple" || category.value === "all" || categoryOfStat(f.type) === category.value)
    .map((f) => {
      const own = rules.value.rules.find((r) => r.type === f.type && r.itemClass === scope.value);
      // In exceptions mode, a type without its own rule follows the global one.
      const inherited = !own && scope.value && rules.value.mode === "exceptions" ? rules.value.rules.find((r) => r.type === f.type && r.itemClass === "") : undefined;
      return { ...f, label: shown(f.text), own, inherited, rank: rankOfRule(own ?? inherited), ownRank: rankOfRule(own) };
    })
    .filter((f) => (!onlyRuled.value || f.own) && words.every((w) => f.label.toLowerCase().includes(w)));
});
const ruled = computed(() => rules.value.rules.filter((r) => r.itemClass === scope.value).length);

/** Shown at once, then saved. */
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
const setMode = (mode: RuleMode) => saveRules({ ...rules.value, mode });
/** Gear score options. */
async function saveScore(change: Partial<Settings["itemCheck"]>) {
  await save({ itemCheck: change });
}
/** The gear score is made for endgame items: while levelling, nearly everything looks bad. */
const ENDGAME_WARNING = "⚠ An endgame feature: the scores are made for high-level items. While levelling, almost everything you find will show as \"Bad gear\", which doesn't mean it is: a low-level item has low tiers by nature and can be the best you can get. Turn the gear score off while levelling if it gets in your way.";
/** Item types left out of the gear score or the price check's colours (uniques by default). */
const skipTypes = computed(() => [UNIQUE_TYPE, ...scoreTypes(modData)]);
const skipList = (key: "scoreSkip" | "tradeSkip") => settings.value?.itemCheck?.[key] ?? DEFAULT_SKIP;
function toggleSkip(key: "scoreSkip" | "tradeSkip", type: string) {
  const list = skipList(key);
  saveScore({ [key]: list.includes(type) ? list.filter((s) => s !== type) : [...list, type] });
}
// With 100 points for T1 (90 for T2…), six modifiers around T4-T5 make about 360: a typical rare.
const DEFAULT_LEVELS: ScoreLevel[] = [
  { min: null, max: 300, label: "Bad gear", color: "#ff8a8a", listing: "dim" },
  { min: 300, max: 420, label: "Good gear", color: "#f0a65a", listing: "normal" },
  { min: 420, max: null, label: "Awesome gear", color: "#8fd6a8", listing: "highlight" },
];
const resetLevels = () => saveScore({ levels: DEFAULT_LEVELS });
/** "Clear all": asked to confirm first, in the page (no system dialog). */
const confirmClear = ref<"all" | "points" | null>(null);
async function clearAll() {
  confirmClear.value = null;
  await saveRules({ mode: rules.value.mode, preset: "none", rules: [] });
}
/** Reset active profile back to inheriting the bundled Market Value (League Meta) preset. */
async function resetToMarket() {
  confirmClear.value = null;
  await saveRules({ mode: "exceptions", preset: "market", rules: [] });
}
/** Apply selected archetype or ascendancy preset (replace or merge keeping higher tiers). */
async function applySelectedPreset(mode: "replace" | "merge") {
  const id = selectedAscendancy.value || selectedPreset.value;
  if (!id) return;
  if (mode === "replace" && id === "market") {
    await resetToMarket();
    return;
  }
  const next = applyPreset(rules.value, id, mode);
  await saveRules(next);
}
/** Set a stat's rank in Simple mode (clicking the active rank removes the override). */
async function setRank(type: string, rank: StatRank) {
  const existing = rules.value.rules.find((r) => r.type === type && r.itemClass === scope.value);
  const next = rankOfRule(existing) === rank ? withRule(rules.value, type, scope.value, null) : withRule(rules.value, type, scope.value, ruleFromRank(rank));
  await saveRules({ ...next, preset: "custom" });
}
/** Copy a DBP1:... share code for the active profile's stat rankings. */
async function copyShareCode() {
  try {
    const code = encodeProfileCode(profile.value.name, rules.value);
    await navigator.clipboard.writeText(code);
    copyDone.value = true;
    window.setTimeout(() => (copyDone.value = false), 2200);
  } catch {
    importPanel.value = "code";
    importInput.value = encodeProfileCode(profile.value.name, rules.value);
    importStatus.value = { ok: true, text: "Clipboard unavailable — copy the share code above." };
  }
}
function toggleImport(panel: "code" | "pob2") {
  importPanel.value = importPanel.value === panel ? "none" : panel;
  importInput.value = "";
  importStatus.value = null;
}
async function runImport(mode: "replace" | "merge") {
  importStatus.value = null;
  try {
    if (importPanel.value === "code") {
      const decoded = decodeProfileCode(importInput.value);
      const next: ItemRules = mode === "replace"
        ? decoded.rules
        : {
            mode: rules.value.mode === "perType" ? "perType" : "exceptions",
            preset: "custom",
            rules: [...rules.value.rules, ...decoded.rules.rules.filter((r) => !rules.value.rules.some((e) => e.type === r.type && e.itemClass === r.itemClass))],
          };
      await saveRules(next);
      importStatus.value = { ok: true, text: `Imported "${decoded.name}" (${decoded.rules.rules.length} rules).` };
      importInput.value = "";
    } else if (importPanel.value === "pob2") {
      const res = await importPob2Code(importInput.value);
      await saveRules(res.rules);
      importStatus.value = { ok: true, text: res.summary };
      importInput.value = "";
    }
  } catch (e) {
    importStatus.value = { ok: false, text: e instanceof Error ? e.message : String(e) };
  }
}
/** Typed points removed (back to C-tier 25 for T1…), tier marks kept; verdicts back to 300 / 420. */
async function resetPoints() {
  confirmClear.value = null;
  const kept = rules.value.rules
    .map(({ score: _s, scores: _t, ...rest }) => rest)
    .filter((r) => r.good || r.fair || r.low);
  await saveRules({ ...rules.value, preset: "custom", rules: kept });
  await resetLevels();
}
const levels = computed(() => {
  const saved = settings.value?.itemCheck?.levels;
  if (!saved?.length) return DEFAULT_LEVELS;
  // Saved before the "to" boxes (lower bounds only): each level ends where the next one starts.
  if (saved.every((l) => l.max === undefined)) return saved.map((l, i) => ({ ...l, max: saved[i + 1]?.min ?? null }));
  return saved;
});
const levelColor = (l: ScoreLevel, i: number) => verdictColor({ rank: i, of: levels.value.length, color: l.color });
function setLevel(i: number, change: Partial<ScoreLevel>) {
  const next = levels.value.map((l, j) => (j === i ? { ...l, ...change } : l));
  saveScore({ levels: next });
}
/** The saved gear ("This is my gear"), by slot, with each item's name to show. */
const myGear = computed(() =>
  Object.entries(settings.value?.myGear ?? {})
    .map(([slot, text]) => {
      const item = readItem(text);
      // Its gear score and verdict, as the overlay shows them (none for uniques).
      const scored = item && settings.value?.itemCheck?.showScore && !scoreSkipped(item, settings.value.itemCheck.scoreSkip) ? itemVerdict(item, modData, rules.value, levels.value) : undefined;
      const inactive = inactiveSlot(slot, settings.value?.itemCheck?.weaponSets, settings.value?.itemCheck?.activeSet);
      return { slot, name: item?.name || item?.baseType || t("Unknown item"), base: item?.name ? item.baseType : "", rarity: item?.rarity ?? "", scored, inactive };
    })
    .sort((a, b) => slotOrder(a.slot) - slotOrder(b.slot) || a.slot.localeCompare(b.slot)),
);
/** Weapon sets first (set 1, then set 2), then the rest by name. */
const slotOrder = (slot: string) => {
  const i = WEAPON_SLOTS.indexOf(slot);
  return i < 0 ? 9 : i;
};
/** Weapon set slots saved: the choice between one set in use and both sets shows then. */
const hasWeapons = computed(() => myGear.value.some((g) => WEAPON_SLOTS.includes(g.slot)));
const weaponSets = computed(() => settings.value?.itemCheck?.weaponSets ?? "swap");
const activeSet = computed(() => settings.value?.itemCheck?.activeSet ?? 1);
/** The saved gear's total gear score (uniques, items without known tiers and the set not in use left out). */
const gearTotal = computed(() => {
  const scored = myGear.value.filter((g) => g.scored && !g.inactive);
  return { total: Math.round(scored.reduce((sum, g) => sum + (g.scored?.total ?? 0), 0) * 10) / 10, count: scored.length, left: myGear.value.filter((g) => !g.scored && !g.inactive).length };
});
/** "Ring 1" translated; an item type as it is. */
const slotName = (slot: string) => {
  const title = slotTitle(slot);
  return title.params || /^Ring \d$/.test(slot) ? t(title.key, title.params) : slot;
};
async function removeGear(slot: string | null) {
  if (!settings.value) return;
  const slots = slot ? [slot] : Object.keys((await getSettings()).myGear ?? {});
  await save({ myGear: Object.fromEntries(slots.map((s) => [s, null])) });
}
const SPOTS: { id: FrameSpot; label: string }[] = [
  { id: "none", label: "Off" },
  { id: "title", label: "Title bar" },
  { id: "border", label: "Border" },
];
/** A spot the other colour already uses is greyed out ("none" never is). */
const takenBy = (which: "gradeFrame" | "scoreFrame", spot: FrameSpot) =>
  spot !== "none" && settings.value?.itemCheck?.[which === "gradeFrame" ? "scoreFrame" : "gradeFrame"] === spot;
/** A number box: empty = off (null). */
const numberOrNull = (v: string) => {
  const n = Number(v.trim().replace(",", "."));
  return v.trim() && Number.isFinite(n) ? n : null;
};
const setRule = (type: string, ranges: RuleRanges) => saveRules({ ...withRule(rules.value, type, scope.value, ranges), preset: "custom" });
/** "★ T1 · ⛔ T8–T9" */
const rulesLabel = (rule: RuleRanges) =>
  [
    ...(["good", "fair", "low"] as const).flatMap((g) => (rule[g] ? [`${{ good: "★", fair: "⚠", low: "⛔" }[g]} ${rangeLabel(rule[g]!)}`] : [])),
    ...(rule.score != null ? [t("{n} pts", { n: rule.score })] : []),
  ].join(" · ");
const pick = async (index: number) => {
  deleteArmed.value = false;
  await save({ mapCheck: { active: index } });
};
const deleteArmed = ref(false);
let disarmTimer: number | undefined;
async function addProfile(copy: boolean) {
  if (!settings.value) return;
  const name = t("Profile {n}", { n: check.value.profiles.length + 1 });
  const p = profile.value;
  const fresh: MapProfile = copy
    ? { name, brick: [...(p.brick ?? [])], danger: [...p.danger], wanted: [...p.wanted], items: { ...(p.items ?? NO_RULES), rules: [...(p.items?.rules ?? [])] } }
    : { name, brick: [], danger: [], wanted: [], items: { ...NO_RULES, rules: [] } };
  await save({ mapCheck: { profiles: [...check.value.profiles, fresh], active: check.value.profiles.length } });
}
async function renameProfile(name: string) {
  const trimmed = name.trim();
  if (trimmed && settings.value) {
    await save({ mapCheck: { profiles: withProfile(check.value, { ...profile.value, name: trimmed }).profiles } });
  }
}
async function removeProfile() {
  if (!settings.value || check.value.profiles.length < 2) return;
  window.clearTimeout(disarmTimer);
  if (!deleteArmed.value) {
    deleteArmed.value = true;
    disarmTimer = window.setTimeout(() => (deleteArmed.value = false), 4000);
    return;
  }
  deleteArmed.value = false;
  const index = Math.min(check.value.active, check.value.profiles.length - 1);
  await save({ mapCheck: { profiles: check.value.profiles.filter((_, i) => i !== index), active: 0 } });
}
/** "Gloves, Helmets, Quivers…": where a modifier rolls, to tell same-text families apart. */
const classesShort = (list: string[]) => (list.length > 3 ? `${list.slice(0, 3).join(", ")}… (${list.length})` : list.join(", "));

let unlisten: UnlistenFn | undefined;
onMounted(async () => {
  settings.value = await getSettings();
  unlisten = await listen<Settings>("settings-changed", ({ payload }) => (settings.value = payload));
});
onUnmounted(() => unlisten?.());
</script>

<template>
  <section v-if="settings" class="item-check">
    <h2>{{ t("Item check") }}</h2>
    <label class="check">
      <input type="checkbox" :checked="settings.itemCheck?.enabled !== false" @change="saveEnabled(settings.itemCheck?.enabled === false)" />
      <span>
        <span class="name">{{ t("Colour each modifier by its tier") }}</span>
        <span class="help">{{
          t("Mark the tiers of a modifier ★ green (wanted), ⚠ orange (fair) or ⛔ red (too low): the overlay colours them, with a summary at the top of the item. Each mark has a tier range (\"from\" and \"to\"; one box for one tier, none for every tier), and any can stay off. Click a modifier in the overlay, or set it here.")
        }}</span>
      </span>
    </label>

    <label class="check">
      <input type="checkbox" :checked="settings.itemCheck?.compare !== false" @change="saveScore({ compare: settings.itemCheck?.compare === false })" />
      <span>
        <span class="name">{{ t("Compare with my gear") }}</span>
        <span class="help">{{
          t("Buttons on equipment: \"This is my gear\" saves the item shown as the one you wear (one per slot, three rings for the Ritualist), \"Compare\" puts it side by side with the item shown. Saving is done by hand only: reading what your character wears from the game would break GGG's rules. A shortcut can open the comparison (Options → Shortcuts, not set by default).")
        }}</span>
      </span>
    </label>
    <div v-if="settings.itemCheck?.compare !== false" class="my-gear">
      <span class="label">{{ t("My saved gear:") }}</span>
      <p v-if="!myGear.length" class="help">{{ t("None yet: copy your own item in game, then click \"This is my gear\" on it.") }}</p>
      <ul v-else>
        <li v-for="g in myGear" :key="g.slot" :class="{ inactive: g.inactive }" :title="g.inactive ? t('Weapon set not in use: left out of the total') : ''">
          <span class="slot">{{ slotName(g.slot) }}</span>
          <span class="item" :class="g.rarity.toLowerCase()">{{ g.name }}<span v-if="g.base" class="base"> · {{ g.base }}</span></span>
          <span v-if="g.scored" class="gear-pts" :style="g.scored.verdict && { color: readable(g.scored.verdict.color) }" :title="g.scored.verdict ? t(g.scored.verdict.label) : ''">{{ g.scored.total }}</span>
          <button type="button" :title="t('Forget this item (save another one from the overlay)')" @click="removeGear(g.slot)"><AppIcon name="x" /></button>
        </li>
      </ul>
      <div v-if="hasWeapons" class="weapon-sets">
        <span class="label">{{ t("Weapon sets:") }}</span>
        <label>
          <input type="radio" name="weapon-sets" :checked="weaponSets === 'swap'" @change="saveScore({ weaponSets: 'swap' })" />
          {{ t("Only the set in use counts") }}
        </label>
        <button v-if="weaponSets === 'swap'" type="button" class="swap" :title="t('Swap weapon sets, as in game: the other set counts in the total and is compared with')" @click="saveScore({ activeSet: activeSet === 1 ? 2 : 1 })">
          ⇄ {{ t("Set {n} in use: swap", { n: activeSet }) }}
        </button>
        <label>
          <input type="radio" name="weapon-sets" :checked="weaponSets === 'both'" @change="saveScore({ weaponSets: 'both' })" />
          {{ t("Both sets count") }}
        </label>
      </div>
      <p v-if="gearTotal.count" class="gear-total">
        <b>{{ t("Total gear score: {n}", { n: gearTotal.total }) }}</b>
        <span class="help">
          {{ gearTotal.count === 1 ? t("1 item") : t("{n} items, average {avg}", { n: gearTotal.count, avg: Math.round(gearTotal.total / gearTotal.count) }) }}<template v-if="gearTotal.left"> · {{ t("{n} not scored (types left out)", { n: gearTotal.left }) }}</template>
        </span>
      </p>
      <button v-if="myGear.length > 1" type="button" class="clear" @click="removeGear(null)">{{ t("Remove all") }}</button>
    </div>
    <template v-if="settings.itemCheck?.enabled !== false">
      <div class="block score-options">
        <label class="check">
          <input type="checkbox" :checked="!!settings.itemCheck?.showScore" @change="saveScore({ showScore: !settings.itemCheck?.showScore })" />
          <span>
            <span class="name">{{ t("Gear score") }}</span>
            <span class="help">{{
              t("Every modifier's tiers are worth points: 100 for T1, 90 for T2, 80 for T3… The item's score is the sum of its modifiers' points, shown at the top of the item with a verdict, and on the price check's listings. Change a modifier's points in its \"pts\" box (the best tier's points, each lower tier 10% less; \"per tier\" to type them one by one, 0 to ignore it).")
            }}</span>
            <span class="note-warn endgame">{{ t(ENDGAME_WARNING) }}</span>
          </span>
        </label>
        <div v-if="!!settings.itemCheck?.showScore" class="levels">
          <span class="label"
            >{{ t("Verdicts (score from … to …; an empty box has no limit):") }}
            <button type="button" class="small" :title="t('Bad up to 300, Good from 300 to 420, Awesome from 420')" @click="resetLevels">{{ t("Default values") }}</button></span
          >
          <span v-for="(l, i) in levels" :key="i" class="level">
            <input type="color" class="colour" :value="levelColor(l, i)" :title="t('Colour of this verdict')" @change="setLevel(i, { color: ($event.target as HTMLInputElement).value })" />
            <input type="text" class="name-box" :style="{ color: readable(levelColor(l, i)) }" :value="t(l.label)" @change="setLevel(i, { label: ($event.target as HTMLInputElement).value })" />
            <input type="text" inputmode="decimal" class="min" :value="l.min ?? ''" :placeholder="t('no min')" @change="setLevel(i, { min: numberOrNull(($event.target as HTMLInputElement).value) })" />
            <span class="to">{{ t("to") }}</span>
            <input type="text" inputmode="decimal" class="min" :value="l.max ?? ''" :placeholder="t('no max')" @change="setLevel(i, { max: numberOrNull(($event.target as HTMLInputElement).value) })" />
            <select
              v-if="settings.itemCheck?.tradeVerdicts !== false"
              class="look"
              :value="listingLook({ rank: i, of: levels.length, listing: l.listing })"
              :title="t('How the price check shows listings with this verdict')"
              @change="setLevel(i, { listing: ($event.target as HTMLSelectElement).value as ListingLook })"
            >
              <option value="highlight">{{ t("Listings highlighted") }}</option>
              <option value="normal">{{ t("Listings normal") }}</option>
              <option value="dim">{{ t("Listings dimmed") }}</option>
            </select>
          </span>
        </div>
        <label v-if="!!settings.itemCheck?.showScore" class="check sub">
          <input type="checkbox" :checked="settings.itemCheck?.tradeVerdicts !== false" @change="saveScore({ tradeVerdicts: settings.itemCheck?.tradeVerdicts === false })" />
          <span>{{ t("Colour the price check's listings by these verdicts (each verdict's listings highlighted, normal or dimmed, as chosen above)") }}</span>
        </label>
        <details v-if="!!settings.itemCheck?.showScore" class="skip" :open="skipOpen" @toggle="skipOpen = ($event.target as HTMLDetailsElement).open">
          <summary>
            {{ t("Item types left out") }}
            <span class="help">{{ t("{a} from the gear score, {b} from the price check", { a: skipList('scoreSkip').length, b: skipList('tradeSkip').length }) }}</span>
          </summary>
          <p class="help">{{ t("A type left out of the gear score gets no score or verdict (flasks and charms would always look bad, for example); left out of the price check, its listings are neither scored nor coloured. Left out of both by default: uniques (hard to scale), charms, flasks, coins, tablets and relics.") }}</p>
          <table>
            <thead>
              <tr><th></th><th>{{ t("Gear score") }}</th><th>{{ t("Price check") }}</th></tr>
            </thead>
            <tbody>
              <tr v-for="type in skipTypes" :key="type" :class="{ unique: type === UNIQUE_TYPE }">
                <td>{{ type === UNIQUE_TYPE ? t("Uniques (every type)") : type === "Coins" ? t("Coins (Prospero's Coin)") : type }}</td>
                <td><input type="checkbox" :checked="!skipList('scoreSkip').includes(type)" :title="t('Counted in the gear score')" @change="toggleSkip('scoreSkip', type)" /></td>
                <td><input type="checkbox" :checked="!skipList('tradeSkip').includes(type)" :title="t('Scored and coloured in the price check')" @change="toggleSkip('tradeSkip', type)" /></td>
              </tr>
            </tbody>
          </table>
        </details>
      </div>

      <div class="frames">
        <span class="label">{{ t("Overlay colours:") }}</span>
        <div v-for="f in ([{ key: 'gradeFrame', label: 'Most frequent tier mark (★ ⚠ ⛔)' }, { key: 'scoreFrame', label: 'Gear score verdict' }] as const)" :key="f.key" class="frame-row">
          <span class="frame-name">{{ t(f.label) }}</span>
          <label
            v-for="spot in SPOTS"
            :key="spot.id"
            class="spot"
            :class="{ taken: takenBy(f.key, spot.id) }"
            :title="takenBy(f.key, spot.id) ? t('Already used by the other colour') : ''"
          >
            <input
              type="radio"
              :name="f.key"
              :disabled="takenBy(f.key, spot.id)"
              :checked="(settings.itemCheck?.[f.key] ?? 'none') === spot.id"
              @change="saveScore({ [f.key]: spot.id })"
            />
            {{ t(spot.label) }}
          </label>
        </div>
      </div>

      <div class="row profile-row">
        <span class="label">{{ t("Build profile") }}</span>
        <select :value="Math.min(check.active, check.profiles.length - 1)" @change="pick(Number(($event.target as HTMLSelectElement).value))">
          <option v-for="(p, i) in check.profiles" :key="i" :value="i">{{ p.name }}</option>
        </select>
        <input class="rename" :value="profile.name" :title="t('Rename this profile')" @change="renameProfile(($event.target as HTMLInputElement).value)" />
        <button type="button" class="small" @click="addProfile(false)">{{ t("New") }}</button>
        <button type="button" class="small" :title="t('A new profile with the same stat rankings and rules')" @click="addProfile(true)">{{ t("Copy") }}</button>
        <button type="button" class="small" :disabled="check.profiles.length < 2" :class="{ armed: deleteArmed }" @click="removeProfile">
          {{ deleteArmed ? t("Click again to delete") : t("Delete") }}
        </button>
      </div>

      <div class="block preset-bar">
        <div class="preset-head">
          <span class="label">{{ t("Stat ranking presets") }}</span>
          <span v-if="usingDefaultMarket" class="preset-tag">{{ t("Active: Market Value ({league})", { league: META_PRESET_DATA.league }) }}</span>
          <span v-else-if="rules.preset && rules.preset !== 'none' && rules.preset !== 'custom'" class="preset-tag">{{ t("Preset: {id}", { id: rules.preset }) }}</span>
        </div>
        <div class="row preset-controls">
          <select v-model="selectedPreset" :title="t('Starter archetype preset')" @change="selectedAscendancy = ''">
            <option v-for="p in STAT_PRESETS" :key="p.id" :value="p.id">{{ p.name }}</option>
          </select>
          <select v-model="selectedAscendancy" :title="t('Optional Ascendancy quick-pick')">
            <option value="">{{ t("Ascendancy (optional)…") }}</option>
            <option v-for="a in ASCENDANCY_PICKS" :key="a.id" :value="a.id">{{ a.name }}</option>
          </select>
          <button type="button" class="small" :title="t('Replace this profile with the chosen preset')" @click="applySelectedPreset('replace')">{{ t("Apply") }}</button>
          <button type="button" class="small" :title="t('Stack onto current rules, keeping the higher tier for overlapping stats')" @click="applySelectedPreset('merge')">{{ t("Merge") }}</button>
        </div>
        <p class="help">
          {{ STAT_PRESETS.find((p) => p.id === selectedPreset)?.shortDesc }}
        </p>
        <div class="row share-row">
          <button type="button" class="small" @click="copyShareCode">{{ copyDone ? t("Copied!") : t("Copy share code") }}</button>
          <button type="button" class="small" :class="{ active: importPanel === 'code' }" @click="toggleImport('code')">{{ t("Import code") }}</button>
          <button type="button" class="small" :class="{ active: importPanel === 'pob2' }" :title="t('Optional: paste a Path of Building 2 export string to infer starter stat rankings')" @click="toggleImport('pob2')">
            {{ t("Import PoB2 (optional)") }}
          </button>
        </div>
        <div v-if="importPanel !== 'none'" class="import-box">
          <textarea
            v-model="importInput"
            rows="2"
            :placeholder="importPanel === 'code' ? t('Paste a DBP1:… DabloonPoe share code') : t('Paste a Path of Building 2 export string (base64) or XML')"
          />
          <div class="row">
            <button type="button" class="small" :disabled="!importInput.trim()" @click="runImport('replace')">{{ t("Import (replace)") }}</button>
            <button v-if="importPanel === 'code'" type="button" class="small" :disabled="!importInput.trim()" @click="runImport('merge')">{{ t("Import (merge)") }}</button>
            <button type="button" class="small" @click="importPanel = 'none'">{{ t("Close") }}</button>
          </div>
          <p v-if="importStatus" class="help" :class="{ err: !importStatus.ok, ok: importStatus.ok }">{{ importStatus.text }}</p>
        </div>
      </div>

      <div class="row builder-bar">
        <span class="label">{{ t("Editor") }}</span>
        <div class="seg">
          <button type="button" class="small" :class="{ active: editorMode === 'simple' }" @click="editorMode = 'simple'">{{ t("Simple (S+ / S / A / B / C)") }}</button>
          <button type="button" class="small" :class="{ active: editorMode === 'advanced' }" @click="editorMode = 'advanced'">{{ t("Advanced (tiers & pts)") }}</button>
        </div>
        <span class="help inline">{{ t("Unranked mods default to C ({n} pts).", { n: DEFAULT_T1_POINTS }) }}</span>
      </div>

      <div v-if="editorMode === 'simple'" class="cat-pills">
        <button type="button" class="small" :class="{ active: category === 'all' }" @click="category = 'all'">{{ t("All") }}</button>
        <button v-for="c in STAT_CATEGORIES" :key="c.id" type="button" class="small" :class="{ active: category === c.id }" @click="category = c.id">{{ t(c.label) }}</button>
      </div>

      <div v-if="editorMode === 'advanced'" class="modes">
        <label v-for="m in MODES" :key="m.id" class="check">
          <input type="radio" name="rule-mode" :checked="rules.mode === m.id" @change="setMode(m.id)" />
          <span>
            <span class="name">{{ t(m.label) }}</span>
            <span class="help">{{ t(m.help) }}</span>
          </span>
        </label>
      </div>

      <div class="row">
        <template v-if="rules.mode !== 'global'">
          <span class="label">{{ t("Rules for") }}</span>
          <select v-model="scope">
            <option v-if="rules.mode === 'exceptions'" value="">{{ t("Every item (global rules)") }}</option>
            <option v-for="c in classes" :key="c" :value="c">{{ c }}</option>
          </select>
        </template>
        <input v-model="search" class="search" type="search" :placeholder="t('Search a modifier…')" />
        <label class="check small"><input v-model="onlyRuled" type="checkbox" /> {{ t("Only ranked") }}</label>
        <span class="count">{{ t("{n} rules", { n: ruled }) }}</span>
      </div>
      <p v-if="rules.mode === 'exceptions' && scope" class="help">
        {{ t("Rules for {type} replace the global ones on that item type. Without one, the global rule applies.", { type: scope }) }}
      </p>

      <div class="clear-all">
        <template v-if="!confirmClear">
          <button v-if="!usingDefaultMarket" type="button" class="small" :title="t('Restore the bundled League Meta Market Value rankings')" @click="resetToMarket">
            {{ t("Reset to Market Value") }}
          </button>
          <button v-if="editorMode === 'advanced'" type="button" class="small" :title="t('Points back to C-tier (25 for T1) and verdicts back to 300 / 420. Tier marks (★ ⚠ ⛔) are kept.')" @click="confirmClear = 'points'">
            {{ t("Default points") }}
          </button>
          <button type="button" class="small danger" :disabled="!rules.rules.length" @click="confirmClear = 'all'">{{ t("Clear all") }}</button>
        </template>
        <div v-else-if="confirmClear === 'points'" class="confirm">
          <p>⚠ {{ t("This removes the points you typed on every modifier of the profile \"{name}\" and sets the verdicts back to 300 / 420. Your tier marks (★ ⚠ ⛔) are kept. It can't be undone.", { name: profile.name }) }}</p>
          <button type="button" class="small danger" @click="resetPoints">{{ t("Yes, back to the default points") }}</button>
          <button type="button" class="small" @click="confirmClear = null">{{ t("Cancel") }}</button>
        </div>
        <div v-else class="confirm">
          <p>⚠ {{ t("This removes every rule of the profile \"{name}\": all stat ranks, tier marks and custom points, on every item type. It can't be undone.", { name: profile.name }) }}</p>
          <button type="button" class="small danger" @click="clearAll">{{ t("Yes, remove everything") }}</button>
          <button type="button" class="small" @click="confirmClear = null">{{ t("Cancel") }}</button>
        </div>
      </div>
      <div class="list" data-keep-scroll="items">
        <div v-for="r in rows" :key="r.type" class="mod" :class="{ ruled: r.own }">
          <span class="text" :title="`${t('{n} tiers at most', { n: r.tiers })}\n${r.classes.join(', ')}`"
            >{{ r.label }} <span class="kind">{{ t(r.kind === "prefix" ? "prefix" : "suffix") }}<template v-if="!scope"> · {{ classesShort(r.classes) }}</template></span></span
          >
          <span v-if="r.inherited" class="inherited" :title="t('The global rule applies here, until you set one for this item type.')">{{ t("global: {rule}", { rule: editorMode === 'simple' && r.rank ? r.rank : rulesLabel(r.inherited) }) }}</span>
          <div v-if="editorMode === 'simple'" class="rank-btns">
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
          <TierMarks v-else :ranges="r.own" :tiers="r.tiers" @change="(ranges) => setRule(r.type, ranges)" />
        </div>
        <p v-if="!rows.length" class="help">{{ t("No modifier matches.") }}</p>
      </div>
    </template>
  </section>
</template>

<style scoped>
.label { color: var(--text); font-weight: 600; }
.label .small { margin-left: 0.4em; }
.modes { display: flex; flex-direction: column; margin: 0.5em 0; }
input.search { width: 16em; }
.count { font-size: calc(var(--u) * 0.88); }
.list { max-height: max(18rem, 70vh); overflow-y: auto; margin-top: 0.4em; display: flex; flex-direction: column; gap: 0.15em; }
/* One block per modifier: its name first, its marks at the end of the line (under the name in a
   narrow window), then the points of each tier on lines of their own. */
.mod { display: flex; flex-wrap: wrap; align-items: center; gap: 0.35em 0.8em; padding: 0.35em 0.7em; border-radius: 5px; background: var(--raised); color: var(--current-mods); }
.mod > .tier-marks { display: contents; }
.mod.ruled { background: var(--prefix); box-shadow: inset 3px 0 0 var(--sel); }
.mod .text { flex: 1 1 16em; min-width: 0; line-height: 1.3; overflow-wrap: anywhere; }
.kind, .inherited { color: var(--muted); font-size: 0.88em; }
.my-gear { margin: 0.2em 0 0.6em 1.7em; }
.my-gear ul { list-style: none; margin: 0.3em 0; padding: 0; display: grid; gap: 0.15em; }
.my-gear li { display: flex; flex-wrap: wrap; align-items: center; gap: 0.2em 0.6em; padding: 0.2em 0.6em; border-radius: 5px; background: var(--raised); }
.my-gear .slot { color: var(--muted); flex: 0 0 auto; width: 7.5em; }
.my-gear .item { flex: 1; color: var(--text); }
/* The game's own colours: magic, rare, unique. */
.my-gear .item.magic { color: var(--link); }
.my-gear .item.rare { color: var(--accent); }
.my-gear .item.unique { color: var(--defence-text); }
.my-gear .base { color: var(--muted); }
.my-gear li button { padding: 0.15em 0.45em; }
.my-gear li.inactive { background: var(--btn-off); outline: 1px dashed var(--line2); outline-offset: -1px; }
.my-gear li.inactive :is(.item, .gear-pts) { color: var(--muted) !important; }
.my-gear .gear-pts { margin-left: auto; font-weight: 700; }
.my-gear .gear-total { margin: 0.3em 0; color: var(--text); }
.my-gear .gear-total .help { margin-left: 0.5em; }
.my-gear .weapon-sets { display: flex; flex-wrap: wrap; gap: 0.3em 0.8em; align-items: center; margin: 0.4em 0; }
.my-gear .weapon-sets label { display: inline-flex; gap: 0.4em; align-items: center; cursor: pointer; }
.block { margin: 0.6em 0; padding: 0.4em 0.8em 0.6em; border-radius: 9px; background: var(--raised); }
.endgame { display: block; margin-top: 0.4em; font-size: calc(var(--u) * 0.88); }
.levels { display: flex; flex-direction: column; align-items: flex-start; gap: 0.3em; margin: 0.4em 0 0 1.7em; }
.level { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 0.35em; max-width: 100%; }
.levels input.min { width: 4.8em; text-align: center; }
.levels .to { color: var(--muted); }
.levels input.name-box { width: 11em; font-weight: 600; }
.frames { margin: 0.6em 0; }
.frame-row { display: flex; flex-wrap: wrap; align-items: center; gap: 0.3em 0.8em; margin: 0.3em 0 0 1.7em; }
.frame-name { min-width: 15em; }
.spot { display: inline-flex; align-items: center; gap: 0.4em; cursor: pointer; }
.spot.taken { color: var(--muted); text-decoration: line-through; cursor: not-allowed; }
.clear-all { margin: 0.4em 0; display: flex; flex-wrap: wrap; gap: 0.3em; }
.confirm p { flex-basis: 100%; margin: 0; }
.skip { margin: 0.5em 0 0 1.7em; }
.skip summary .help { margin-left: 0.5em; }
.skip table { border-collapse: collapse; margin-top: 0.3em; }
.skip th { font-weight: 400; color: var(--muted); font-size: 0.88em; padding: 0 0.8em; }
.skip td { padding: 0.1em 0.8em 0.1em 0; }
.skip td:not(:first-child) { text-align: center; }
.skip tr.unique td:first-child { color: var(--defence-text); }
.preset-bar { display: flex; flex-direction: column; gap: 0.35em; }
.preset-head { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5em; }
.preset-tag { font-size: calc(var(--u) * 0.84); padding: 0.1em 0.5em; border-radius: 999px; background: color-mix(in srgb, var(--accent) 16%, var(--pane)); color: var(--accent); border: 1px solid color-mix(in srgb, var(--accent) 45%, transparent); }
.preset-controls { flex-wrap: wrap; gap: 0.35em; }
.share-row { flex-wrap: wrap; gap: 0.35em; margin-top: 0.1em; }
.import-box { display: flex; flex-direction: column; gap: 0.35em; margin-top: 0.2em; }
.import-box textarea { width: 100%; box-sizing: border-box; resize: vertical; background: var(--field); color: var(--text); border: 1px solid var(--line); border-radius: 5px; padding: 0.35em 0.5em; font-family: inherit; font-size: calc(var(--u) * 0.88); }
.import-box .ok { color: var(--good); }
.import-box .err { color: var(--bad); }
.builder-bar { margin: 0.4em 0 0.25em; flex-wrap: wrap; gap: 0.45em; }
.seg { display: inline-flex; gap: 0.25em; }
.cat-pills { display: flex; flex-wrap: wrap; gap: 0.25em; margin: 0.2em 0 0.45em; }
button.active { background: var(--sel); color: var(--sel-ink); border-color: var(--sel); }
.rank-btns { display: inline-flex; gap: 0.2em; flex-shrink: 0; }
.rank-btn { min-width: 2.1em; padding: 0.14em 0.38em; font-size: calc(var(--u) * 0.82); font-weight: 600; border-radius: 4px; border: 1px solid var(--line); background: var(--btn-off); color: var(--muted); cursor: pointer; }
.rank-btn:hover { border-color: var(--line2); color: var(--text); }
.rank-btn.inherited { border-style: dashed; opacity: 0.8; }
.rank-btn.rk-Sp.on, .rank-btn.rk-Sp.inherited { background: color-mix(in srgb, var(--accent) 22%, var(--field)); color: var(--accent); border-color: var(--accent); }
.rank-btn.rk-S.on, .rank-btn.rk-S.inherited { background: color-mix(in srgb, var(--good) 20%, var(--field)); color: var(--good); border-color: var(--good); }
.rank-btn.rk-A.on, .rank-btn.rk-A.inherited { background: color-mix(in srgb, var(--info) 18%, var(--field)); color: var(--info); border-color: var(--info); }
.rank-btn.rk-B.on, .rank-btn.rk-B.inherited { background: color-mix(in srgb, var(--warn) 18%, var(--field)); color: var(--warn); border-color: var(--warn); }
.rank-btn.rk-C.on, .rank-btn.rk-C.inherited { background: color-mix(in srgb, var(--muted) 16%, var(--field)); color: var(--text2); border-color: var(--muted); }
.rank-btn.rk-ignore.on, .rank-btn.rk-ignore.inherited { background: color-mix(in srgb, var(--bad) 18%, var(--field)); color: var(--bad); border-color: var(--bad); }
</style>

