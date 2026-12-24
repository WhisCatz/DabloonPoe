<script setup lang="ts">
// The item check's three marks on a modifier, as in the map check (⛔ low, ⚠ fair, ★ good), each
// with its tier range: "from" and "to" boxes (one filled = that tier only, none = every tier).
// Clicking a mark turns it on (every tier) or off. Each keystroke saves.
// Then the gear score: T1's points (lower tiers 10% less each), and the points of any tier typed
// by hand ("per tier").
import { ref, watch } from "vue";
import { autoScore, DEFAULT_T1_POINTS, GRADES, type Grade, type RuleRanges, type TierRange } from "../item/item-rules";
import { t } from "../i18n";

const props = defineProps<{ ranges?: RuleRanges; tiers: number }>();
const emit = defineEmits<{ change: [ranges: RuleRanges] }>();

const ICONS: Record<Grade, string> = { low: "⛔", fair: "⚠", good: "★" };
const TITLES: Record<Grade, string> = {
  low: "Red: tiers too low for this build",
  fair: "Orange: fair tiers",
  good: "Green: the tiers you want",
};

/** Our own copy, changed at once: a click right after typing builds on it, not on the saved rule. */
const current = ref<RuleRanges>({});
/** The boxes' text, as typed (a single tier shows in "from" only). */
const texts = ref<Record<Grade, [string, string]>>({ low: ["", ""], fair: ["", ""], good: ["", ""] });
const root = ref<HTMLElement>();
/** The points boxes, as typed: T1's, and each tier's (index 0 = T1). */
const scoreText = ref("");
const tierTexts = ref<string[]>([]);
const perTier = ref(false);
function load(r: RuleRanges | undefined) {
  current.value = { ...r };
  scoreText.value = r?.score != null ? String(r.score) : "";
  tierTexts.value = Array.from({ length: props.tiers }, (_, i) => (r?.scores?.[i] != null ? String(r.scores[i]) : ""));
  if (r?.scores?.some((s) => s != null)) perTier.value = true;
  for (const g of GRADES) {
    const range = r?.[g];
    texts.value[g] = range && range.length === 2 ? [String(range[0]), range[0] === range[1] ? "" : String(range[1])] : ["", ""];
  }
}
load(props.ranges);
// The saved rule came back (or another one is shown): reload, unless the user is typing here.
watch(
  () => props.ranges,
  (r) => {
    if (!root.value?.contains(document.activeElement)) load(r);
  },
);

function set(g: Grade, range: TierRange | null) {
  current.value = { ...current.value, [g]: range };
  emit("change", current.value);
}
function toggle(g: Grade) {
  texts.value[g] = ["", ""];
  set(g, current.value[g] ? null : []);
}
/** A box typed in (turns the mark on): one box = that tier alone, none = every tier. */
function edit(g: Grade, side: 0 | 1, value: string) {
  texts.value[g][side] = value;
  const [from, to] = texts.value[g].map((v) => Number(v.trim()) || 0);
  if (from && to) set(g, [from, to]);
  else if (from || to) set(g, [from || to, from || to]);
  else set(g, []);
}
const parse = (v: string) => {
  const n = Number(v.trim().replace(",", "."));
  return v.trim() && Number.isFinite(n) ? n : null;
};
function editScore(value: string) {
  scoreText.value = value;
  current.value = { ...current.value, score: parse(value) };
  emit("change", current.value);
}
function editTier(i: number, value: string) {
  tierTexts.value[i] = value;
  current.value = { ...current.value, scores: tierTexts.value.map(parse) };
  emit("change", current.value);
}
/** What a tier gets without a typed value. */
const autoOf = (tier: number) => String(autoScore(current.value.score ?? DEFAULT_T1_POINTS, tier));
</script>

<template>
  <span ref="root" class="tier-marks">
    <span class="controls">
    <span v-for="g in GRADES" :key="g" class="mark" :class="[g, { on: current[g] }]">
      <button type="button" :title="t(TITLES[g])" @click.stop="toggle(g)">{{ ICONS[g] }}</button>
      <input type="text" inputmode="numeric" :value="texts[g][0]" :placeholder="current[g] ? t('all') : 'T'" :title="t('From tier')" @input="edit(g, 0, ($event.target as HTMLInputElement).value)" />
      <input type="text" inputmode="numeric" :value="texts[g][1]" :placeholder="current[g] ? t('all') : 'T'" :title="t('To tier')" @input="edit(g, 1, ($event.target as HTMLInputElement).value)" />
    </span>
    <span class="score" :class="{ on: current.score != null }">
      <input
        type="text"
        inputmode="decimal"
        :value="scoreText"
        :placeholder="`${DEFAULT_T1_POINTS} pts`"
        :title="t('Gear score: points of the best tier (T1), 100 when empty. Each lower tier gets 10% of them less.')"
        @input="editScore(($event.target as HTMLInputElement).value)"
      />
      <button type="button" class="per-tier" :class="{ open: perTier }" :title="t('Points of each tier, typed by hand')" @click.stop="perTier = !perTier">
        {{ t("per tier") }}
      </button>
    </span>
    </span>
    <span v-if="perTier" class="tiers">
      <label v-for="(_, i) in tierTexts" :key="i">
        T{{ i + 1 }}
        <input type="text" inputmode="decimal" :value="tierTexts[i]" :placeholder="autoOf(i + 1)" @input="editTier(i, ($event.target as HTMLInputElement).value)" />
      </label>
    </span>
  </span>
</template>

<style scoped>
.tier-marks { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 0.35em 0.5em; flex: 0 1 auto; max-width: 100%; }
.controls { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 0.3em 0.6em; }
.score, .mark { display: inline-flex; align-items: center; gap: 0.15em; }
input { text-align: center; padding: 0.05em 0.15em; font-size: calc(var(--u) * 0.87); }
.score input { width: 4.4em; }
.score.on input { border-color: var(--sel); font-weight: 700; }
.per-tier { font-size: calc(var(--u) * 0.84); padding: 0.12em 0.5em; }
.per-tier.open, .per-tier.open:hover:not(:disabled) { background: var(--sel); color: var(--sel-ink); }
/* Always lines of their own, under the marks: a tier's name and its box never part. */
.tiers { display: flex; flex-wrap: wrap; gap: 0.35em 0.7em; flex-basis: 100%; font-size: calc(var(--u) * 0.87); }
.tiers label { display: inline-flex; align-items: center; gap: 0.25em; white-space: nowrap; }
.tiers input { width: 3.4em; }
.mark button { min-width: 2em; padding: 0.1em 0.25em; background: var(--field); box-shadow: inset 0 0 0 1px var(--line2); line-height: 1.3; }
.mark:not(.on) button { filter: grayscale(1); color: var(--muted); }
/* A mark that is on: its pane, a thick rim, and its own sign. */
.mark.low.on button { background: var(--bad-pane); box-shadow: inset 0 0 0 2px var(--bad-line); color: var(--bad-text); }
.mark.fair.on button { background: var(--warn-pane); box-shadow: inset 0 0 0 2px var(--warn); color: var(--warn); }
.mark.good.on button { background: var(--good-pane); box-shadow: inset 0 0 0 2px var(--good-line); color: var(--good); }
.mark input { width: 2.1em; }
.mark.on input { border-color: var(--muted); }
</style>
