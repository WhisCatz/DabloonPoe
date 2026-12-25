<script setup lang="ts">
import GameTerms from "./GameTerms.vue";
import { tierClass } from "../glass";
import { readable } from "../readable-color";
import { computed, onUnmounted, ref, watch } from "vue";
import { modData, readItem } from "../mod-data";
import { compareEffects, groupEffects, parsedItemMetrics, upgradeDiffs } from "../item/compare-effects";
import { gameName, t } from "../i18n";
import type { ItemSection } from "../settings";
import { affixSlots, isFractured, isSimpleCopy, type ParsedItem } from "../item/parser";
import { weaponDps } from "../item/weapon";
import { TOOLTIP_HIGHLIGHT } from "../tooltip";
import { gearSlotsFor, inactiveSlot, slotTitle } from "../item/gear-slots";
import { tiersTooltip as sharedTiersTooltip } from "../item/tiers-tooltip";
import {
  baseTiers,
  currentModTiers,
  findBaseName,
  isRelic,
  possibleMods,
  type BaseProps,
  type ModTier,
} from "../item/possible-mods";
import { defaultScope, gradeColourOf, hasScores, itemGrades, itemScore, modTypes, rangeLabel, ruleFor, verdict, withRule, type ItemRules, type RuleMode, type RuleRanges } from "../item/item-rules";
import TierMarks from "./TierMarks.vue";

const props = withDefaults(
  defineProps<{
    item: ParsedItem;
    columns?: number;
    /** Parts left out (overlay settings). */
    hidden?: ItemSection[];
    /** Item check: the build profile's tier rules (undefined: the item check is off). */
    rules?: ItemRules;
    /** Gear score verdicts (undefined: the score isn't shown). */
    scoreLevels?: { min: number | null; max?: number | null; label: string; color?: string }[];
    /** The user's own gear, saved by hand (slot → item text), to compare with. */
    myGear?: Record<string, string>;
    /** Weapon sets: only the set in use is compared with ("swap"), or both. */
    weaponSets?: "swap" | "both";
    activeSet?: 1 | 2;
    /** This item's copied text, to save it as the user's gear. */
    itemText?: string;
    /** "This is my gear" and "Compare" buttons shown. */
    compare?: boolean;
    /** Opened by the compare shortcut: the comparison is shown at once. */
    compareNow?: boolean;
  }>(),
  { columns: 1, hidden: () => [] },
);

const emit = defineEmits<{
  layout: [];
  openOption: [search: string];
  rules: [rules: ItemRules];
  saveGear: [slot: string, text: string | null];
  frame: [colours: { grade?: string; score?: string } | null];
}>();

const data = modData;
const relic = computed(() => isRelic(props.item, data));
const possible = computed(() => possibleMods(props.item, data));

// Gear score: the sum of the modifiers' points by the profile's rules, with its verdict.
const score = computed(() => {
  if (!props.scoreLevels || !hasScores(props.rules)) return undefined;
  const result = itemScore(props.item, modData, props.rules);
  return result.parts.some((p) => p !== undefined) ? result : undefined;
});
const scoreVerdict = computed(() => (score.value && props.scoreLevels ? verdict(score.value.total, props.scoreLevels) : undefined));

// My gear: saved by hand from a copy in game, compared with the item shown.
const gearSlots = computed(() => (!props.compare || relic.value || !possible.value || props.item.rarity === "Currency" ? [] : gearSlotsFor(props.item.itemClass)));
const picking = ref(false);
watch(() => props.item, () => (picking.value = false));
function saveIn(slot: string) {
  picking.value = false;
  emit("saveGear", slot, props.itemText!);
}
const savedName = (slot: string) => {
  const text = props.myGear?.[slot];
  const item = text ? readItem(text) : null;
  return item ? item.name || item.baseType : "";
};
const sameText = (a?: string, b?: string) => !!a && !!b && a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();
const savedHere = computed(() => gearSlots.value.find((s) => sameText(props.myGear?.[s], props.itemText)));
const comparing = ref<string | null>(null);
const mine = computed(() => {
  const text = comparing.value ? props.myGear?.[comparing.value] : undefined;
  return text ? readItem(text) : null;
});
const allocated = computed(() => [...(props.item.allocations ?? []), ...props.item.enchants.filter((l) => l.startsWith("Allocates "))]);
const effectRows = computed(() => (mine.value ? compareEffects(props.item, mine.value, modData) : []));
const effectGroups = computed(() => groupEffects(effectRows.value));
const mineScore = computed(() => (mine.value && score.value && props.rules ? itemScore(mine.value, modData, props.rules) : undefined));
const compareDiffs = computed(() => (mine.value ? upgradeDiffs(parsedItemMetrics(props.item, modData), parsedItemMetrics(mine.value, modData)) : []));
const showModDiff = ref(false);
const noGearSaved = ref(false);
watch(
  () => [props.item, props.compareNow] as const,
  ([, now]) => {
    comparing.value = null;
    showModDiff.value = false;
    noGearSaved.value = false;
    if (!now || !gearSlots.value.length) return;
    const saved = gearSlots.value.find((s) => props.myGear?.[s] && s !== savedHere.value && !inactiveSlot(s, props.weaponSets, props.activeSet));
    if (saved) comparing.value = saved;
    else noGearSaved.value = true;
  },
  { immediate: true },
);
const slotLabel = (slot: string) => {
  const title = slotTitle(slot);
  if (title.params || /^Ring \d$/.test(slot)) return t(title.key, title.params);
  return props.item.itemClassLabel ?? slot;
};
const anySaved = computed(() => gearSlots.value.some((s) => props.myGear?.[s]));
function toggleCompare(slot: string) {
  comparing.value = comparing.value === slot ? null : slot;
  emit("layout");
}
const MANUAL =
  "Your gear is saved by hand: copy your own item in game, then click \"This is my gear\". DabloonPoe never reads what your character wears: doing it automatically would break GGG's rules.";
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `${n}` : "=");

// Item check: each modifier coloured by the profile's rule on its family.
const types = computed(() => (props.rules ? modTypes(props.item, data) : []));
const modGrades = computed(() => (props.rules ? itemGrades(props.item, data, props.rules) : []));
const gradeCount = (g: string) => modGrades.value.filter((x) => x === g).length;
const hasGrades = computed(() => modGrades.value.some(Boolean));
const gradeColour = computed(() => gradeColourOf(modGrades.value));
const editing = ref<number | null>(null);
const editScope = ref("");
watch(() => props.item, () => (editing.value = null));
function toggleEdit(index: number) {
  if (editing.value === index) {
    editing.value = null;
  } else {
    editing.value = index;
    const rules = props.rules!;
    const type = types.value[index]!;
    editScope.value =
      rules.mode === "exceptions"
        ? rules.rules.some((r) => r.type === type && r.itemClass === props.item.itemClass)
          ? props.item.itemClass
          : ""
        : defaultScope(rules.mode, props.item.itemClass);
  }
  emit("layout");
}
const editedRule = computed(() => {
  if (editing.value === null || !props.rules) return undefined;
  const type = types.value[editing.value]!;
  return props.rules.rules.find((r) => r.type === type && r.itemClass === editScope.value);
});
function setRule(ranges: RuleRanges) {
  if (editing.value === null || !props.rules) return;
  const next = withRule(props.rules, types.value[editing.value]!, editScope.value, ranges);
  emit("rules", { ...next, mode: modeFor(props.rules.mode, editScope.value) });
}
const modeFor = (mode: RuleMode, scope: string): RuleMode =>
  (mode === "global" && scope) || (mode === "perType" && !scope) ? "exceptions" : mode;
const scopeTitle = computed(() =>
  props.rules && modeFor(props.rules.mode, editScope.value) !== props.rules.mode
    ? t("Setting a mark here switches the item check to \"Global, with exceptions by item type\" (Options → Item check).")
    : t("Where this rule applies: every item, or only this item type."),
);
const ruleTitle = (index: number) => {
  const rule = props.rules && types.value[index] ? ruleFor(props.rules, types.value[index]!, props.item.itemClass) : undefined;
  const parts = rule
    ? (["good", "fair", "low"] as const).flatMap((g) => (rule[g] ? [`${{ good: "★", fair: "⚠", low: "⛔" }[g]} ${rangeLabel(rule[g]!)}`] : []))
    : [];
  return parts.length
    ? t("Your rule: {rule}. Click to change it.", { rule: parts.join(" · ") })
    : t("Click to mark which tiers of this modifier are wanted, fair or too low for your build.");
};

const slots = computed(() => affixSlots(props.item));
const modTiers = computed(() => currentModTiers(props.item, data));
const uniqueMods = computed(() => (props.item.rarity === "Unique" ? props.item.mods.filter((m) => m.kind === "unique" || m.kind === "implicit") : []));

const SIDE = { prefixes: "prefix", suffixes: "suffix" } as const;
const groups = computed(() => {
  const modsOf = (kind: "prefix" | "suffix") =>
    props.item.mods.map((mod, index) => ({ mod, index, tiers: modTiers.value[index] })).filter(({ mod }) => mod.kind === kind);
  return [
    { key: "prefixes" as const, label: "Prefixes", slot: slots.value.prefixes, mods: modsOf("prefix") },
    { key: "suffixes" as const, label: "Suffixes", slot: slots.value.suffixes, mods: modsOf("suffix") },
  ];
});

const baseName = computed(() => possible.value?.baseName ?? findBaseName(props.item, data) ?? props.item.baseType);
const baseLabel = (english: string) => gameName(english);

const DEFENCES: Record<string, string> = { str: "Armour", dex: "Evasion", int: "Energy Shield" };
const defenceType = computed(() => {
  const tags = data.bases[baseName.value]?.tags ?? [];
  const tag = tags.find((t) => /^(str|dex|int)(_(str|dex|int))*_(armour|shield)$/.test(t));
  if (!tag) return undefined;
  return tag.split("_").slice(0, -1).map((a) => DEFENCES[a]).join(" / ");
});

const tiersTooltip = (tiers: ModTier[] | undefined, currentTier?: number) => sharedTiersTooltip(props.item, tiers, currentTier);

function formatBaseProps(p: BaseProps): string {
  const parts: string[] = [];
  if (p.armour) parts.push(`${p.armour} Armour`);
  if (p.evasion) parts.push(`${p.evasion} Evasion`);
  if (p.energyShield) parts.push(`${p.energyShield} ES`);
  if (p.physical) parts.push(`${p.physical[0]}-${p.physical[1]} Phys`);
  if (p.attacksPerSecond) parts.push(`${p.attacksPerSecond} APS`);
  if (p.critChance) parts.push(`${p.critChance}% Crit`);
  return parts.join(", ");
}

const baseTooltip = computed(() => {
  const list = baseTiers(baseName.value, data);
  if (list.length === 0) return "";
  const lines = list.map(({ name, base }) => {
    const mark = name === baseName.value ? `  ${t("◀ this item")}` : "";
    const p = base.props;
    const stats = [formatBaseProps(p), p.physical && p.attacksPerSecond ? `${formatDps(((p.physical[0] + p.physical[1]) / 2) * p.attacksPerSecond)} ${t("DPS")}` : ""]
      .filter(Boolean)
      .join(", ");
    const line = `Lv ${base.level}  ${baseLabel(name)}${stats ? `:  ${stats}` : ""}${mark}`;
    return name === baseName.value ? TOOLTIP_HIGHLIGHT + line : line;
  });
  return [t("{n} bases of this type (base values, before quality and mods)", { n: list.length }), ...lines].join("\n");
});

const dps = computed(() => weaponDps(props.item));
const formatDps = (n: number) => (n >= 10 ? Math.round(n).toString() : n.toFixed(1));
const dpsTitle = computed(() =>
  t("Damage per second of the weapon alone, from the damage and attack speed shown in game (quality and the weapon's own mods included)."),
);

watch(
  () => ({ grade: gradeColour.value, score: score.value ? scoreVerdict.value?.color : undefined }),
  (colours) => emit("frame", colours),
  { immediate: true, deep: true },
);
onUnmounted(() => emit("frame", null));

const head = ref<HTMLElement>();
const headHeight = ref(0);
const headObserver = new ResizeObserver(([e]) => (headHeight.value = Math.round(e.target.getBoundingClientRect().height)));
watch(head, (el, old) => {
  if (old) headObserver.unobserve(old);
  if (el) headObserver.observe(el);
});
onUnmounted(() => headObserver.disconnect());
</script>

<template>
  <div class="layout" :style="{ '--head-h': `${headHeight}px` }">
    <header ref="head" class="item-head">
      <h2 v-if="item.name">{{ item.name }}</h2>
      <h2 class="base" :class="{ hint: baseTooltip }" :title="baseTooltip">
        {{ item.baseLabel ?? (item.rarity === "Magic" ? item.baseType : baseLabel(baseName)) }}
      </h2>
    </header>
  <section class="item">
    <div class="pane facts">
    <p class="meta">
      <span v-if="item.rarity === 'Magic' && baseName !== item.baseType">{{ t("Base: {base} · ", { base: baseLabel(baseName) }) }}</span>
      <span v-else-if="item.baseLabel && item.rarity === 'Magic'">{{ t("Base: {base} · ", { base: baseLabel(baseName) }) }}</span>
      {{ item.itemClass }}<span v-if="defenceType"> ({{ defenceType }})</span> · {{ t(item.rarity) }}
      <span v-if="item.itemLevel"> · ilvl {{ item.itemLevel }}</span>
      <span v-if="item.corrupted" class="warn"> · {{ t("Corrupted") }}</span>
      <span v-if="item.unidentified" class="warn">
        · {{ item.unidentifiedTier ? t("Unidentified (Tier {tier})", { tier: item.unidentifiedTier }) : t("Unidentified") }}</span
      >
    </p>
    <div v-if="allocated.length" class="current">
      <p v-for="allocation in allocated" :key="allocation" class="mod-lines">{{ allocation }}</p>
    </div>
    <p v-if="hasGrades" class="grades">
      <span v-if="gradeCount('good')" class="g-good">★ {{ t(gradeCount("good") === 1 ? "1 good modifier" : "{n} good modifiers", { n: gradeCount("good") }) }}</span>
      <span v-if="gradeCount('fair')" class="g-fair">⚠ {{ t(gradeCount("fair") === 1 ? "1 fair" : "{n} fair", { n: gradeCount("fair") }) }}</span>
      <span v-if="gradeCount('low')" class="g-low">⛔ {{ t(gradeCount("low") === 1 ? "1 low tier" : "{n} low tiers", { n: gradeCount("low") }) }}</span>
    </p>
    <p v-if="score" class="gear-score" :style="{ color: readable(scoreVerdict?.color ?? 'var(--muted)') }">
      <b>{{ t("Gear score") }} {{ score.total }}</b><template v-if="scoreVerdict"> · {{ t(scoreVerdict.label) }}</template>
    </p>
    <div v-if="gearSlots.length && itemText" class="my-gear">
      <span v-if="savedHere" class="saved-here">✓ {{ t("Saved as my gear ({slot})", { slot: slotLabel(savedHere) }) }}</span>
      <template v-for="slot in gearSlots" :key="slot">
        <button
          v-if="slot !== savedHere && myGear?.[slot] && !inactiveSlot(slot, weaponSets, activeSet)"
          :class="{ on: comparing === slot }"
          :title="t('Compare this item with the one you saved as yours.')"
          @click="toggleCompare(slot)"
        >
          ⇄ {{ t("Compare with my gear ({slot})", { slot: slotLabel(slot) }) }}
        </button>
      </template>
      <template v-if="!savedHere">
        <button
          v-if="gearSlots.length === 1"
          :title="t('Save this item as the one you wear in this slot, to compare others with it.') + '\n' + t(MANUAL)"
          @click="saveIn(gearSlots[0])"
        >
          {{ t(myGear?.[gearSlots[0]] ? "Replace my gear ({slot})" : "This is my gear ({slot})", { slot: slotLabel(gearSlots[0]) }) }}
        </button>
        <button v-else :class="{ on: picking }" :title="t('Save this item as the one you wear in a slot, to compare others with it.') + '\n' + t(MANUAL)" @click="picking = !picking">
          {{ t("This is my gear…") }}
        </button>
      </template>
      <div v-if="picking && !savedHere" class="slot-pick">
        <span class="label">{{ t("Where do you wear it?") }}</span>
        <button v-for="slot in gearSlots" :key="slot" @click="saveIn(slot)">
          {{ slotLabel(slot) }}<span v-if="myGear?.[slot]" class="replaces"> · {{ t("replaces {name}", { name: savedName(slot) }) }}</span>
        </button>
      </div>
      <span v-if="noGearSaved" class="no-gear">{{ t("No gear saved for this slot yet: copy your own item in game, then click \"This is my gear\".") }}</span>
      <span v-if="!anySaved && !noGearSaved" class="manual">{{ t(MANUAL) }}</span>
    </div>
    </div>
    <div v-if="comparing && mine" class="pane compare">
      <div class="compare-grid">
        <div class="compare-card">
          <p class="compare-kicker">{{ t("Current Equipped") }}</p>
          <p class="compare-name">{{ mine.name ? `${mine.name} — ${mine.baseType}` : mine.baseType }}</p>
          <p class="compare-sub">
            {{ mine.itemClass }}<template v-if="mine.itemLevel"> · ilvl {{ mine.itemLevel }}</template><template v-if="mine.quality"> · +{{ mine.quality }}% Q</template>
          </p>
          <div class="metric-tiles">
            <div v-for="d in compareDiffs" :key="'m-' + d.id" class="metric-tile">
              <span class="tile-label">{{ t(d.label) }}</span>
              <strong class="tile-val">{{ d.baseline }}{{ d.unit ?? "" }}</strong>
            </div>
            <div v-if="mineScore" class="metric-tile">
              <span class="tile-label">{{ t("Gear score") }}</span>
              <strong class="tile-val">{{ mineScore.total }}</strong>
            </div>
          </div>
        </div>
        <div class="compare-card candidate">
          <p class="compare-kicker">{{ t("This Item (Candidate)") }}</p>
          <p class="compare-name">{{ item.name ? `${item.name} — ${item.baseType}` : item.baseType }}</p>
          <p class="compare-sub">
            {{ item.itemClass }}<template v-if="item.itemLevel"> · ilvl {{ item.itemLevel }}</template><template v-if="item.quality"> · +{{ item.quality }}% Q</template>
          </p>
          <div class="metric-tiles">
            <div v-for="d in compareDiffs" :key="'c-' + d.id" class="metric-tile">
              <span class="tile-label">{{ t(d.label) }}</span>
              <strong class="tile-val">{{ d.candidate }}{{ d.unit ?? "" }}</strong>
            </div>
            <div v-if="score" class="metric-tile">
              <span class="tile-label">{{ t("Gear score") }}</span>
              <strong class="tile-val">{{ score.total }}</strong>
            </div>
          </div>
        </div>
      </div>

      <div v-if="compareDiffs.length || (score && mineScore)" class="upgrade-box">
        <div class="upgrade-head">
          <span>{{ t("Upgrade Comparison") }}</span>
          <span class="upgrade-vs">{{ item.name || item.baseType }} vs {{ mine.name || mine.baseType }}</span>
        </div>
        <div class="upgrade-pills">
          <span
            v-for="d in compareDiffs"
            :key="'u-' + d.id"
            class="upgrade-pill"
            :class="{ up: d.diff > 0, down: d.diff < 0 }"
          >{{ t(d.label) }}: {{ signed(d.diff) }}{{ d.unit ?? "" }}</span>
          <span
            v-if="score && mineScore && score.total !== mineScore.total"
            class="upgrade-pill"
            :class="{ up: score.total > mineScore.total, down: score.total < mineScore.total }"
          >{{ t("Gear score") }}: {{ signed(Math.round((score.total - mineScore.total) * 10) / 10) }}</span>
        </div>
      </div>

      <div v-if="effectGroups.length" class="mod-diff-wrap">
        <button type="button" class="mod-diff-toggle" @click="showModDiff = !showModDiff">
          {{ showModDiff ? "▾" : "▸" }} {{ t("Mod differences ({n})", { n: effectRows.length }) }}
        </button>
        <template v-if="showModDiff">
          <section v-for="group in effectGroups" :key="group.kind" class="effect-group" :class="group.kind">
            <h4>{{ t(group.title) }}</h4>
            <p v-for="(r, i) in group.rows" :key="i" class="effect-line">
              <span>{{ group.kind === 'added' ? '+ ' : group.kind === 'removed' ? '− ' : '' }}{{ r.line }}</span>
              <span v-if="r.kind === 'changed'" class="effect-change"> — {{ r.diff }} {{ t("(was {value})", { value: r.mine }) }}</span>
            </p>
          </section>
        </template>
      </div>
      <p v-if="!compareDiffs.length && !effectRows.length && !mineScore" class="effect">{{ t("Nothing to compare on these two items.") }}</p>
    </div>
    <p v-if="dps && !hidden.includes('dps')" class="pane dps" :title="dpsTitle">
      <span class="dps-total">{{ t("DPS") }} {{ formatDps(dps.total) }}</span>
      <span v-if="dps.physical"> · {{ t("Physical") }} <b class="phys">{{ formatDps(dps.physical) }}</b></span>
      <span v-if="dps.elemental"> · {{ t("Elemental") }} <b class="ele">{{ formatDps(dps.elemental) }}</b></span>
      <span v-if="dps.chaos"> · {{ t("Chaos") }} <b class="chaos">{{ formatDps(dps.chaos) }}</b></span>
      <span v-if="dps.physicalAtQ20 && dps.physicalAtQ20 - dps.physical >= 0.5" class="q20">
        · {{ t("Physical at 20% quality: {dps}", { dps: formatDps(dps.physicalAtQ20) }) }}</span
      >
    </p>
    <p v-if="item.unidentified && item.rarity !== 'Normal'" class="warn note-warn">
      {{ t("Unidentified: its modifiers stay hidden until you identify it.") }}
    </p>
    <p v-else-if="isSimpleCopy(item)" class="warn note-warn">{{ t("Simple copy: affix types and tiers are missing.") }}</p>

    <div v-if="uniqueMods.length" class="group unique-mods" data-role="defence">
      <h3 class="tab-label">{{ t("Unique modifiers") }}</h3>
      <ul class="current">
        <li v-for="(mod, i) in uniqueMods" :key="i" class="glass-row" :data-role="mod.kind === 'implicit' ? 'implicit' : 'defence'" :class="{ implicit: mod.kind === 'implicit' }">
          <span class="mod-lines"><span v-for="line in mod.lines" :key="line"><GameTerms :text="line.replace(/\s+[—-]\s+(Unscalable Value|Valeur non modifiable)$/i, '')" /></span></span>
        </li>
      </ul>
    </div>
    <div v-else class="groups" :style="{ gridTemplateColumns: `repeat(${columns}, 1fr)` }">
    <div v-for="group in groups" :key="group.label" class="group" :data-role="SIDE[group.key]">
      <h3 class="tab-label">
        {{ t(group.label) }} {{ group.slot.used }}/{{ group.slot.max }}
        <span v-if="group.slot.used < group.slot.max" class="free">{{ t("{n} free", { n: group.slot.max - group.slot.used }) }}</span>
        <span v-else class="muted">{{ t("full") }}</span>
      </h3>
      <ul class="current">
        <template v-for="({ mod, index, tiers }, i) in group.mods" :key="i">
        <li
          tabindex="0"
          class="glass-row"
          :class="[
            { hint: tiers, fractured: isFractured(mod), 'rule-click': rules && types[index], open: editing === index },
            modGrades[index] ? `g-${modGrades[index]}` : '',
          ]"
          :title="
            tiersTooltip(tiers, mod.tier) +
            (isFractured(mod) ? `\n\n${t('Fractured')}` : '') +
            (rules && types[index] ? `\n\n${ruleTitle(index)}` : '')
          "
          @click="rules && types[index] && toggleEdit(index)"
        >
          <span class="tier" :class="tierClass(mod.tier)">T{{ mod.tier }}<span v-if="tiers" class="of">/{{ tiers.length }}</span></span>
          <span class="mod-lines"
            ><span v-for="(line, j) in mod.lines" :key="line"
              ><GameTerms :text="line" /><span v-if="j === 0 && isFractured(mod)" class="fractured-badge">◈ {{ t("Fractured") }}</span></span
            ></span
          >
          <span v-if="score?.parts[index] != null" class="pts" :title="t('Gear score points of this tier')">{{ t("{n} pts", { n: score.parts[index]! }) }}</span>
        </li>
        <li v-if="rules && editing === index" class="rule-edit">
          <select v-model="editScope" :title="scopeTitle">
            <option value="">{{ t("Every item") }}</option>
            <option :value="item.itemClass">{{ t("Only {type}", { type: item.itemClassLabel ?? item.itemClass }) }}</option>
          </select>
          <TierMarks :ranges="editedRule" :tiers="tiers?.length ?? mod.tier ?? 1" @change="setRule" />
        </li>
        </template>
      </ul>
    </div>
    </div>
  </section>
  </div>
</template>

<style scoped>
.layout { display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.25em; align-items: start; }
.item { min-width: 0; display: flex; flex-direction: column; gap: 0.25em; }
.item-head { margin: 0; }
h2 { font-size: calc(var(--u) * 1.3); }
h2.base { font-size: calc(var(--u) * 1.13); font-weight: 700; }
.facts { display: flex; flex-direction: column; gap: 0.2em; padding-block: 0.35em; }
.facts p, .facts .current { margin: 0; }
.meta { color: var(--text); font-size: calc(var(--u) * 0.87); }
.grades { display: flex; flex-wrap: wrap; gap: 0.6em; font-size: calc(var(--u) * 0.9); font-weight: 700; }
.gear-score { font-size: calc(var(--u) * 0.93); }
.warn { color: var(--warn); }
ul { list-style: none; padding: 0; margin: 0; }
.hint { cursor: help; }
.hint:hover { text-decoration: underline dotted var(--line2); text-underline-offset: 2px; }

.my-gear { display: flex; flex-wrap: wrap; align-items: center; gap: 0.3em; }
.my-gear button { font-size: calc(var(--u) * 0.87); padding: 0.15em 0.6em; }
.my-gear .no-gear { flex-basis: 100%; color: var(--warn); font-size: 0.87em; }
.my-gear .manual, .compare .manual { flex-basis: 100%; color: var(--muted); font-size: calc(var(--u) * 0.8); line-height: 1.25; }
.my-gear .saved-here { color: var(--good); font-weight: 600; }
.my-gear .slot-pick { flex-basis: 100%; display: flex; flex-wrap: wrap; gap: 0.3em; align-items: center; }
.my-gear .slot-pick .label { color: var(--text2); font-size: 0.93em; }
.my-gear .slot-pick .replaces { font-weight: 400; }

.compare { display: flex; flex-direction: column; gap: 0.45em; font-size: calc(var(--u) * 0.9); }
.compare-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.45em; }
.compare-card { display: flex; flex-direction: column; gap: 0.25em; padding: 0.48em 0.58em; border-radius: 7px; background: var(--raised); border: 1px solid var(--line); min-width: 0; }
.compare-card.candidate { border-color: color-mix(in srgb, var(--accent) 45%, var(--line)); }
.compare-kicker { margin: 0; font-size: calc(var(--u) * 0.7); font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; color: var(--accent); }
.compare-name { margin: 0; font-size: calc(var(--u) * 0.95); font-weight: 700; color: var(--text); overflow-wrap: anywhere; }
.compare-sub { margin: 0; font-size: calc(var(--u) * 0.78); color: var(--muted); }
.metric-tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(6.2em, 1fr)); gap: 0.28em; margin-top: 0.2em; }
.metric-tile { display: flex; flex-direction: column; gap: 0.05em; padding: 0.26em 0.42em; border-radius: 5px; background: var(--field); border: 1px solid var(--line); }
.tile-label { font-size: calc(var(--u) * 0.68); text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); }
.tile-val { font-size: calc(var(--u) * 1.02); font-weight: 700; color: var(--text); font-variant-numeric: tabular-nums; }
.upgrade-box { display: flex; flex-direction: column; gap: 0.3em; padding: 0.44em 0.58em; border-radius: 7px; background: var(--raised); border: 1px solid var(--line2); }
.upgrade-head { display: flex; justify-content: space-between; align-items: baseline; gap: 0.5em; font-size: calc(var(--u) * 0.74); font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: var(--accent); }
.upgrade-vs { font-weight: 400; text-transform: none; letter-spacing: 0; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.upgrade-pills { display: flex; flex-wrap: wrap; gap: 0.3em; }
.upgrade-pill { padding: 0.16em 0.52em; border-radius: 5px; font-size: calc(var(--u) * 0.84); font-weight: 700; font-variant-numeric: tabular-nums; border: 1px solid var(--line); background: var(--field); color: var(--text2); }
.upgrade-pill.up { border-color: var(--good); background: color-mix(in srgb, var(--good) 16%, var(--field)); color: var(--good); }
.upgrade-pill.down { border-color: var(--bad); background: color-mix(in srgb, var(--bad) 14%, var(--field)); color: var(--bad); }
.mod-diff-wrap { display: flex; flex-direction: column; gap: 0.2em; }
.mod-diff-toggle { align-self: flex-start; padding: 0.14em 0.45em; font-size: calc(var(--u) * 0.8); color: var(--text2); background: var(--field); border: 1px solid var(--line); border-radius: 5px; }
.effect-group.added { color: var(--good); }
.effect-group.removed { color: var(--bad); }
.effect-group { margin-top: 0.25em; border-top: 1px solid var(--line); padding-top: 0.25em; }
.effect-group h4 { color: inherit; font-size: 0.92em; margin: 0 0 0.12em; }
.effect-group.changed { color: var(--text2); }
.compare .effect-line { white-space: pre-line; overflow-wrap: break-word; margin: 0.14em 0; }
.effect-change { color: var(--accent); }

.dps { color: var(--text2); }
.dps-total { color: var(--text); font-weight: 800; }
.dps .phys { color: var(--text); }
.dps .ele { color: var(--accent); }
.dps .chaos { color: var(--chaos); }
.dps .q20 { color: var(--muted); }

.groups { display: grid; gap: 0.25em; align-items: start; }
.group, .groups > .group { min-width: 0; }
.free { color: var(--good); }
.free, .muted { font-size: 0.93em; font-weight: 600; margin-left: 0.3em; }
.muted { color: inherit; }
.tab-label { display: block; }
.current li { display: flex; align-items: center; gap: 0.5em; margin-top: 0.15em; padding: 0.08em 0.7em 0.08em 0.4em; line-height: 1.2; }
.mod-lines { display: flex; flex-direction: column; }
.current .mod-lines { color: var(--current-mods); }
.unique-mods .mod-lines { padding: 0.15em 0.3em; }
.of { font-weight: 400; font-size: 0.86em; }
.current .tier { min-width: 3.3em; height: 1.75em; }
.current .tier.t1 { min-width: 3em; height: 1.45em; }
.pts { margin-left: auto; padding-left: 0.8em; flex: none; color: var(--text2); font-size: calc(var(--u) * 0.82); font-weight: 600; white-space: nowrap; }
.pts::before { content: "◆ "; color: var(--muted); }
.g-good, .current li.g-good .mod-lines { color: var(--good); }
.g-fair, .current li.g-fair .mod-lines { color: var(--warn); }
.g-low, .current li.g-low .mod-lines { color: var(--bad); }
.current li:is(.g-good, .g-fair, .g-low) { box-shadow: inset 3px 0 0 currentColor; }
.current li.g-good { color: var(--good); }
.current li.g-fair { color: var(--warn); }
.current li.g-low { color: var(--bad); }
.current li:is(.g-good, .g-fair, .g-low) .mod-lines > span:first-child::before { font-size: 0.86em; }
.current li.g-good .mod-lines > span:first-child::before { content: "★ "; }
.current li.g-fair .mod-lines > span:first-child::before { content: "⚠ "; }
.current li.g-low .mod-lines > span:first-child::before { content: "⛔ "; }
.current li.rule-click { cursor: pointer; }
.current li.rule-click:hover, .current li.rule-click.open { background: var(--lit); }
.current li.rule-click:is(:hover, .open) .mod-lines > * { color: var(--current-mods-lit); }
.current li:focus-visible { outline-offset: -2px; }
.current li.rule-edit { flex-wrap: wrap; padding: 0.35em 0.6em; background: var(--pane); border-radius: 5px; font-size: calc(var(--u) * 0.9); }
.current li.fractured .mod-lines { color: var(--fractured); }
.fractured-badge { margin-left: 0.4em; padding: 0 0.35em; font-size: 0.8em; font-weight: 700; color: var(--main-ink); border-radius: 0.4em; background: var(--fractured); white-space: nowrap; vertical-align: middle; }
</style>
