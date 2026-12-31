<script setup lang="ts">
import AppIcon from "./AppIcon.vue";
import GameTerms from "./GameTerms.vue";
import GearPaperDoll from "./GearPaperDoll.vue";
import CoreModeSwitch, { type CoreMode } from "./CoreModeSwitch.vue";
import { tierClass } from "../glass";
import { readable } from "../readable-color";
import { computed, onUnmounted, ref, watch } from "vue";
import { modData, readItem } from "../mod-data";
import { compareEffects, compareVerdict, formatPercentDelta, groupEffects, parsedItemMetrics, percentDelta, upgradeDiffs } from "../item/compare-effects";
import { gameName, t } from "../i18n";
import type { ItemSection, MapProfile, ScoreLevel } from "../settings";
import { affixSlots, isFractured, isSimpleCopy, type ParsedItem } from "../item/parser";
import { weaponDps } from "../item/weapon";
import { TOOLTIP_HIGHLIGHT } from "../tooltip";
import { gearSlotsFor, slotTitle } from "../item/gear-slots";
import { tiersTooltip as sharedTiersTooltip } from "../item/tiers-tooltip";
import { isDefaultMarketProfile } from "../profiles";
import {
  baseTiers,
  currentModTiers,
  findBaseName,
  isRelic,
  possibleMods,
  type BaseProps,
  type ModTier,
} from "../item/possible-mods";
import { defaultScope, hasScores, itemScore, modTypes, ruleFor, scoreSkipped, verdict, withRule, type ItemRules, type RuleMode } from "../item/item-rules";
import { STAT_RANKS, rankInfo, rankOfRule, ruleFromRank, type StatRank } from "../item/stat-ranking";

const props = withDefaults(
  defineProps<{
    item: ParsedItem;
    columns?: number;
    /** Parts left out (overlay settings). */
    hidden?: ItemSection[];
    /** Item check: the build profile's stat ranking rules (undefined: the item check is off). */
    rules?: ItemRules;
    /** Gear score verdicts (undefined: the score isn't shown). */
    scoreLevels?: ScoreLevel[];
    /** Item types excluded from gear score (for paper-doll slot badges and compare guard). */
    scoreSkip?: string[];
    /** Whether gear score is enabled in settings. */
    showScore?: boolean;
    /** Available build profiles for quick switching in comparison mode. */
    profiles?: MapProfile[];
    /** Index of the active build profile. */
    activeProfileIndex?: number;
    /** The user's own gear, saved by hand (slot → item text), to compare with. */
    myGear?: Record<string, string>;
    /** This item's copied text, to save it as the user's gear. */
    itemText?: string;
    /** "This is my gear" and "Compare" buttons shown. */
    compare?: boolean;
    /** Opened by the compare shortcut: the comparison is shown at once. */
    compareNow?: boolean;
    /** Requested initial sub-mode when switching from the 3-way Trade | Comparison | Gear bar. */
    initialMode?: "comparison" | "gear";
    /** Show the 3-way Trade | Comparison | Gear switch in the item header. */
    showModeSwitch?: boolean;
    /** Number of saved gear items, shown as a badge on the Gear tab. */
    gearCount?: number;
    /** Number of scanned stash tabs, shown as a badge on the Stash tab. */
    stashCount?: number;
  }>(),
  { columns: 1, hidden: () => [] },
);

const emit = defineEmits<{
  layout: [];
  openOption: [search: string];
  rules: [rules: ItemRules];
  saveGear: [slot: string, text: string | null];
  resetGear: [];
  findUpgrade: [itemText: string];
  selectProfile: [index: number];
  switchMode: [mode: CoreMode];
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
const showPaperDoll = ref(false);
watch(() => props.item, () => {
  picking.value = false;
  showPaperDoll.value = false;
});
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
const isComparing = computed(() => Boolean(comparing.value && mine.value));

const allocated = computed(() => [...(props.item.allocations ?? []), ...props.item.enchants.filter((l) => l.startsWith("Allocates "))]);
const effectRows = computed(() => (mine.value ? compareEffects(props.item, mine.value, modData) : []));
const effectGroups = computed(() => groupEffects(effectRows.value));
const mineScore = computed(() => {
  if (!mine.value || !score.value || !props.rules || scoreSkipped(mine.value, props.scoreSkip)) return undefined;
  const res = itemScore(mine.value, modData, props.rules);
  return res.parts.some((p) => p !== undefined) ? res : undefined;
});
const candidateMetrics = computed(() => (mine.value ? parsedItemMetrics(props.item, modData) : null));
const baselineMetrics = computed(() => (mine.value ? parsedItemMetrics(mine.value, modData) : null));
const compareDiffs = computed(() => (candidateMetrics.value && baselineMetrics.value ? upgradeDiffs(candidateMetrics.value, baselineMetrics.value) : []));
const activeProfileObj = computed(() => {
  if (!props.profiles?.length) return undefined;
  return props.profiles[props.activeProfileIndex ?? 0] ?? props.profiles[0];
});
const activeProfileName = computed(() => {
  const p = activeProfileObj.value;
  if (!p) return undefined;
  return p.name === "Default" && isDefaultMarketProfile(p) ? "Market Value" : p.name;
});
const verdictResult = computed(() => {
  if (!candidateMetrics.value || !baselineMetrics.value) return null;
  return compareVerdict(candidateMetrics.value, baselineMetrics.value, {
    candidateScore: score.value?.total,
    baselineScore: mineScore.value?.total,
    isUnique: props.item.rarity === "Unique" || mine.value?.rarity === "Unique",
    profileName: activeProfileName.value,
    candidateClass: props.item.itemClass,
    baselineClass: mine.value?.itemClass,
  });
});
const scorePctText = computed(() =>
  score.value && mineScore.value ? formatPercentDelta(percentDelta(score.value.total, mineScore.value.total)) : "",
);

// Collapsible sections: open by default (including Prefixes/Suffixes in compare mode), clickable to fold.
const showModDiff = ref(true);
const collapsedGroups = ref<Record<string, boolean>>({});
const isGroupCollapsed = (key: string) => Boolean(collapsedGroups.value[key]);
function toggleGroup(key: string) {
  collapsedGroups.value = { ...collapsedGroups.value, [key]: !isGroupCollapsed(key) };
  emit("layout");
}
function toggleModDiff() {
  showModDiff.value = !showModDiff.value;
  emit("layout");
}
function togglePaperDoll() {
  showPaperDoll.value = !showPaperDoll.value;
  emit("layout");
}

const noGearSaved = ref(false);
watch(
  () => [props.item, props.compareNow, props.initialMode] as const,
  ([, now, mode]) => {
    comparing.value = null;
    showPaperDoll.value = mode === "gear";
    showModDiff.value = true;
    collapsedGroups.value = {};
    noGearSaved.value = false;
    if (mode === "gear") return;
    if ((!now && mode !== "comparison") || !gearSlots.value.length) return;
    const saved = gearSlots.value.find((s) => props.myGear?.[s] && s !== savedHere.value);
    if (saved) comparing.value = saved;
    else noGearSaved.value = true;
  },
  { immediate: true },
);
function onCoreMode(mode: CoreMode) {
  if (mode === "trade" || mode === "stash" || mode === "flips") {
    emit("switchMode", mode);
    return;
  }
  if (mode === "gear") {
    comparing.value = null;
    showPaperDoll.value = true;
    emit("layout");
    return;
  }
  showPaperDoll.value = false;
  const saved = gearSlots.value.find((s) => props.myGear?.[s] && s !== savedHere.value);
  if (saved) {
    comparing.value = saved;
    noGearSaved.value = false;
  } else {
    comparing.value = null;
    noGearSaved.value = true;
  }
  emit("layout");
}
const comparableSlots = computed(() =>
  gearSlots.value.filter((s) => s !== savedHere.value && props.myGear?.[s]),
);
const totalSavedGear = computed(() =>
  Object.entries(props.myGear ?? {}).filter(([slot, text]) => Boolean(text) && slot !== "Weapon 2" && slot !== "Offhand 2").length,
);
const slotLabel = (slot: string) => {
  const title = slotTitle(slot);
  if (title.key !== slot || title.params || /^Ring \d$/.test(slot)) return t(title.key, title.params);
  return props.item.itemClassLabel ?? slot;
};
const anySaved = computed(() => gearSlots.value.some((s) => props.myGear?.[s]));
function toggleCompare(slot: string) {
  comparing.value = comparing.value === slot ? null : slot;
  showPaperDoll.value = false;
  collapsedGroups.value = {};
  showModDiff.value = true;
  emit("layout");
}
function onPaperDollSelect(slot: string) {
  const isCompat = gearSlots.value.includes(slot);
  if (props.myGear?.[slot] && isCompat && slot !== savedHere.value) {
    comparing.value = slot;
    collapsedGroups.value = {};
    showModDiff.value = true;
    showPaperDoll.value = false;
    emit("layout");
  } else if (!props.myGear?.[slot] && isCompat && props.itemText) {
    saveIn(slot);
    emit("layout");
  }
}
const MANUAL =
  "Your gear is saved by hand: copy your own item in game, then click \"This is my gear\". DabloonPoe never reads what your character wears: doing it automatically would break GGG's rules.";
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `${n}` : "=");

// Item check: S+ / S / A / B / C stat rank chips from the active build profile.
const types = computed(() => (props.rules ? modTypes(props.item, data) : []));
const modRanks = computed<(StatRank | undefined)[]>(() =>
  types.value.map((type) => (props.rules && type ? rankOfRule(ruleFor(props.rules, type, props.item.itemClass)) : undefined)),
);
const rankClass = (rk: StatRank) => `rk-${rk.replace("+", "p")}`;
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
const editedRank = computed<StatRank | undefined>(() => {
  if (editing.value === null || !props.rules) return undefined;
  const type = types.value[editing.value]!;
  return rankOfRule(props.rules.rules.find((r) => r.type === type && r.itemClass === editScope.value));
});
function setModRank(rank: StatRank) {
  if (editing.value === null || !props.rules) return;
  const type = types.value[editing.value]!;
  const next = editedRank.value === rank ? withRule(props.rules, type, editScope.value, null) : withRule(props.rules, type, editScope.value, ruleFromRank(rank));
  emit("rules", { ...next, preset: "custom", mode: modeFor(props.rules.mode, editScope.value) });
}
const modeFor = (mode: RuleMode, scope: string): RuleMode =>
  (mode === "global" && scope) || (mode === "perType" && !scope) ? "exceptions" : mode;
const scopeTitle = computed(() =>
  props.rules && modeFor(props.rules.mode, editScope.value) !== props.rules.mode
    ? t("Setting a rank here switches the item check to \"Global, with exceptions by item type\" (Options → Item check).")
    : t("Where this rank applies: every item, or only this item type."),
);
const ruleTitle = (index: number) => {
  const rk = modRanks.value[index];
  const pts = score.value?.parts[index];
  const info = rk ? rankInfo(rk) : undefined;
  const base = info ? `${info.label}${pts != null ? ` · ${pts} pts` : ""}` : pts != null ? `${pts} pts` : "";
  return base
    ? t("{info}. Click to change this stat's rank.", { info: base })
    : t("Click to set this modifier's stat rank (S+ / S / A / B / C) for your build.");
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
  () => ({ score: score.value ? scoreVerdict.value?.color : undefined }),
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
      <div class="head-bar">
        <div class="head-row">
          <h2>{{ item.name ?? item.baseLabel ?? (item.rarity === "Magic" ? item.baseType : baseLabel(baseName)) }}</h2>
          <span v-if="item.name" class="base-sub" :class="{ hint: baseTooltip }" :title="baseTooltip">
            {{ item.baseLabel ?? (item.rarity === "Magic" ? item.baseType : baseLabel(baseName)) }}
          </span>
          <span v-if="item.corrupted" class="corrupted-tag">{{ t(item.twiceCorrupted ? "Twice Corrupted" : "Corrupted") }}</span>
        </div>
        <CoreModeSwitch
          v-if="showModeSwitch"
          :mode="showPaperDoll ? 'gear' : 'comparison'"
          :gear-count="gearCount ?? totalSavedGear"
          :stash-count="stashCount"
          @select="onCoreMode"
        />
      </div>
    </header>
  <section class="item" :class="{ 'gear-tab': showPaperDoll }">
    <div class="pane facts">
    <p class="meta">
      <span v-if="item.rarity === 'Magic' && baseName !== item.baseType">{{ t("Base: {base} · ", { base: baseLabel(baseName) }) }}</span>
      <span v-else-if="item.baseLabel && item.rarity === 'Magic'">{{ t("Base: {base} · ", { base: baseLabel(baseName) }) }}</span>
      {{ item.itemClass }}<span v-if="defenceType"> ({{ defenceType }})</span> · {{ t(item.rarity) }}
      <span v-if="item.itemLevel"> · ilvl {{ item.itemLevel }}</span>
      <span v-if="score" class="meta-score" :style="{ color: readable(scoreVerdict?.color ?? 'var(--muted)') }" :title="score.fit?.reason">
        · <b>{{ t("Gear score") }} {{ score.total }}</b><template v-if="scoreVerdict"> · {{ t(scoreVerdict.label) }}</template>
      </span>
      <span v-if="score?.fit?.status === 'aligned' && score.fit.archetype" class="meta-fit" :title="score.fit.reason">
        · {{ t("Fits {name}", { name: score.fit.archetype.name }) }}
      </span>
      <span v-else-if="score?.fit?.status === 'mixed'" class="meta-fit" :title="score.fit.reason">
        · {{ t("Mixed stats") }}
      </span>
      <span v-if="item.corrupted" class="warn"> · {{ t(item.twiceCorrupted ? "Twice Corrupted" : "Corrupted") }}</span>
      <span v-if="item.unidentified" class="warn">
        · {{ item.unidentifiedTier ? t("Unidentified (Tier {tier})", { tier: item.unidentifiedTier }) : t("Unidentified") }}</span
      >
    </p>
    <div v-if="allocated.length" class="current">
      <p v-for="allocation in allocated" :key="allocation" class="mod-lines">{{ allocation }}</p>
    </div>
    <div v-if="gearSlots.length && itemText" class="my-gear">
      <span v-if="savedHere" class="saved-here">✓ {{ t("Saved as my gear ({slot})", { slot: slotLabel(savedHere) }) }}</span>
      <button
        v-if="comparableSlots.length === 1"
        :class="{ on: comparing === comparableSlots[0] && !showPaperDoll }"
        :title="t('Compare this item with the one you saved as yours.')"
        @click="toggleCompare(comparableSlots[0])"
      >
        ⇄ {{ t("Compare with my gear ({slot})", { slot: slotLabel(comparableSlots[0]) }) }}
      </button>
      <button
        v-else-if="comparableSlots.length > 1"
        :class="{ on: isComparing && !showPaperDoll }"
        :title="t('Compare this item with your saved gear.')"
        @click="toggleCompare(comparing ?? comparableSlots[0])"
      >
        ⇄ {{ t("Compare with my gear") }}
      </button>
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
      <button
        v-if="(isComparing && comparing && myGear?.[comparing]) || (savedHere && itemText)"
        type="button"
        class="upgrade-btn"
        :title="t('Open an upgrade search for your equipped {slot} on the trade site.', { slot: slotLabel(isComparing && comparing ? comparing : savedHere!) })"
        @click="emit('findUpgrade', isComparing && comparing ? myGear![comparing] : itemText!)"
      >
        <AppIcon name="external-link" /> {{ t("Find upgrade") }}
      </button>
      <button
        v-if="!showModeSwitch"
        type="button"
        class="gear-drawer-btn"
        :class="{ on: showPaperDoll }"
        :title="t('View and manage all saved gear slots')"
        @click="togglePaperDoll"
      >
        {{ t("My Gear ({n})", { n: totalSavedGear }) }}
      </button>
      <div v-if="picking && !savedHere" class="slot-pick">
        <span class="label">{{ t("Where do you wear it?") }}</span>
        <button v-for="slot in gearSlots" :key="slot" @click="saveIn(slot)">
          {{ slotLabel(slot) }}<span v-if="myGear?.[slot]" class="replaces"> · {{ t("replaces {name}", { name: savedName(slot) }) }}</span>
        </button>
      </div>
      <span v-if="noGearSaved && savedHere" class="same-gear">{{ t("This is your currently saved {slot} — check another item to compare against it.", { slot: slotLabel(savedHere) }) }}</span>
      <span v-else-if="noGearSaved" class="no-gear">{{ t("No gear saved for this slot yet: copy your own item in game, then click \"This is my gear\".") }}</span>
      <span v-if="!anySaved && !noGearSaved" class="manual">{{ t(MANUAL) }}</span>
    </div>
    </div>

    <GearPaperDoll
      v-if="showPaperDoll"
      compact
      :back-label="showModeSwitch ? undefined : (isComparing ? t('Comparison') : t('Item'))"
      :my-gear="myGear"
      :rules="rules"
      :score-levels="scoreLevels"
      :score-skip="scoreSkip"
      :show-score="showScore"
      :active-slot="comparing"
      :compatible-slots="gearSlots"
      @back="togglePaperDoll"
      @select="onPaperDollSelect"
      @remove="(slot) => emit('saveGear', slot, null)"
      @find-upgrade="(slot) => myGear?.[slot] && emit('findUpgrade', myGear[slot])"
      @reset-all="emit('resetGear')"
    />

    <template v-else>
      <p v-if="dps && !hidden.includes('dps') && !isComparing" class="pane dps" :title="dpsTitle">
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

      <div class="compare-body" :class="{ split: isComparing }">
        <div v-if="comparing && mine" class="pane compare compare-left">
          <div class="compare-bar">
            <div v-if="comparableSlots.length > 1" class="slot-tabs" role="tablist">
              <button
                v-for="slot in comparableSlots"
                :key="slot"
                type="button"
                class="slot-tab"
                :class="{ on: comparing === slot }"
                @click="comparing = slot"
              >{{ slotLabel(slot) }}</button>
            </div>
            <span
              v-if="verdictResult"
              class="verdict-pill hint"
              :class="`v-${verdictResult.winner}`"
              :title="verdictResult.tooltip"
            >
              {{ verdictResult.winner === 'candidate' || verdictResult.winner === 'baseline' ? '✓ ' : verdictResult.winner === 'tradeoff' ? '⇄ ' : verdictResult.winner === 'mismatch' ? '⚠ ' : '' }}{{ t(verdictResult.label) }} ⓘ
            </span>
            <div v-if="profiles && profiles.length > 1" class="profile-pick" :title="t('Switch build profile used for Gear Score and comparison verdict')">
              <select
                class="profile-select"
                :value="activeProfileIndex ?? 0"
                :aria-label="t('Build profile')"
                @change="emit('selectProfile', Number(($event.target as HTMLSelectElement).value))"
              >
                <option v-for="(p, idx) in profiles" :key="idx" :value="idx">{{ p.name === 'Default' && isDefaultMarketProfile(p) ? 'Market Value' : p.name }}</option>
              </select>
            </div>
            <button
              v-else-if="activeProfileName"
              type="button"
              class="profile-chip"
              :title="t('Active build profile: {name}. Click to customize in Options → Item check.', { name: activeProfileName })"
              @click="emit('openOption', 'Item check')"
            >{{ activeProfileName }}</button>
          </div>

          <div class="compare-grid">
            <div class="compare-card" :class="{ winner: verdictResult?.winner === 'baseline' }">
              <div class="kicker-row">
                <p class="compare-kicker">{{ t("Current Equipped") }}</p>
                <span v-if="verdictResult?.winner === 'baseline'" class="winner-tag hint" :title="verdictResult.tooltip">{{ t("Better") }} ⓘ</span>
              </div>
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

            <div class="compare-card candidate" :class="{ winner: verdictResult?.winner === 'candidate' }">
              <div class="kicker-row">
                <p class="compare-kicker">{{ t("This Item (Candidate)") }}</p>
                <span v-if="verdictResult?.winner === 'candidate'" class="winner-tag hint" :title="verdictResult.tooltip">{{ t("Better") }} ⓘ</span>
              </div>
              <p class="compare-name">{{ item.name ? `${item.name} — ${item.baseType}` : item.baseType }}</p>
              <p class="compare-sub">
                {{ item.itemClass }}<template v-if="item.itemLevel"> · ilvl {{ item.itemLevel }}</template><template v-if="item.quality"> · +{{ item.quality }}% Q</template>
              </p>
              <div class="metric-tiles">
                <div
                  v-for="d in compareDiffs"
                  :key="'c-' + d.id"
                  class="metric-tile"
                  :title="d.id === 'pdps' && dps?.physicalAtQ20 && dps.physicalAtQ20 - dps.physical >= 0.5 ? t('Physical at 20% quality: {dps}', { dps: formatDps(dps.physicalAtQ20) }) : undefined"
                >
                  <span class="tile-label">{{ t(d.label) }}</span>
                  <strong class="tile-val">{{ d.candidate }}{{ d.unit ?? "" }}</strong>
                </div>
                <div v-if="score && mineScore" class="metric-tile">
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
              >
                {{ t(d.label) }}: {{ signed(d.diff) }}{{ d.unit ?? "" }}<span v-if="formatPercentDelta(d.pct)" class="pill-pct"> ({{ formatPercentDelta(d.pct) }})</span>
              </span>
              <span
                v-if="score && mineScore && score.total !== mineScore.total"
                class="upgrade-pill"
                :class="{ up: score.total > mineScore.total, down: score.total < mineScore.total }"
              >
                {{ t("Gear score") }}: {{ signed(Math.round((score.total - mineScore.total) * 10) / 10) }}<span v-if="scorePctText" class="pill-pct"> ({{ scorePctText }})</span>
              </span>
            </div>
          </div>

          <div v-if="effectGroups.length" class="mod-diff-wrap">
            <button type="button" class="mod-diff-toggle" :aria-expanded="showModDiff" @click="toggleModDiff">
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

        <div class="compare-right">
          <div v-if="uniqueMods.length" class="group unique-mods" data-role="defence">
            <button
              type="button"
              class="tab-label tab-toggle"
              :aria-expanded="!isGroupCollapsed('unique')"
              @click="toggleGroup('unique')"
            >
              <AppIcon :name="isGroupCollapsed('unique') ? 'chevron-right' : 'chevron-down'" />
              <span>{{ t("Unique modifiers") }}</span>
              <span class="muted">({{ uniqueMods.length }})</span>
            </button>
            <ul v-if="!isGroupCollapsed('unique')" class="current">
              <li v-for="(mod, i) in uniqueMods" :key="i" class="glass-row" :data-role="mod.kind === 'implicit' ? 'implicit' : 'defence'" :class="{ implicit: mod.kind === 'implicit' }">
                <span class="mod-lines"><span v-for="line in mod.lines" :key="line"><GameTerms :text="line.replace(/\s+[—-]\s+(Unscalable Value|Valeur non modifiable)$/i, '')" /></span></span>
              </li>
            </ul>
          </div>
          <div v-else class="groups" :style="{ gridTemplateColumns: isComparing ? 'minmax(0, 1fr)' : `repeat(${columns}, 1fr)` }">
            <div v-for="group in groups" :key="group.label" class="group" :data-role="SIDE[group.key]">
              <button
                type="button"
                class="tab-label tab-toggle"
                :aria-expanded="!isGroupCollapsed(group.key)"
                @click="toggleGroup(group.key)"
              >
                <AppIcon :name="isGroupCollapsed(group.key) ? 'chevron-right' : 'chevron-down'" />
                <span>{{ t(group.label) }} {{ group.slot.used }}/{{ group.slot.max }}</span>
                <span v-if="group.slot.used < group.slot.max" class="free">{{ t("{n} free", { n: group.slot.max - group.slot.used }) }}</span>
                <span v-else class="muted">{{ t("full") }}</span>
              </button>
              <ul v-if="!isGroupCollapsed(group.key)" class="current">
                <template v-for="({ mod, index, tiers }, i) in group.mods" :key="i">
                <li
                  tabindex="0"
                  class="glass-row"
                  :class="{ hint: tiers, fractured: isFractured(mod), 'rule-click': rules && types[index], open: editing === index }"
                  :title="
                    tiersTooltip(tiers, mod.tier) +
                    (isFractured(mod) ? `\n\n${t('Fractured')}` : '') +
                    (rules && types[index] ? `\n\n${ruleTitle(index)}` : '')
                  "
                  @click="rules && types[index] && toggleEdit(index)"
                >
                  <span class="tier" :class="tierClass(mod.tier)">T{{ mod.tier }}</span>
                  <span
                    v-if="modRanks[index]"
                    class="rank-pill"
                    :class="rankClass(modRanks[index]!)"
                    :title="rankInfo(modRanks[index]!).label"
                  >{{ rankInfo(modRanks[index]!).short }}</span>
                  <span class="mod-lines"
                    ><span v-for="(line, j) in mod.lines" :key="line"
                      ><GameTerms :text="line" /><span v-if="j === 0 && isFractured(mod)" class="fractured-badge">◈ {{ t("Fractured") }}</span></span
                    ></span
                  >
                </li>
                <li v-if="rules && editing === index" class="rule-edit">
                  <select v-model="editScope" :title="scopeTitle">
                    <option value="">{{ t("Every item") }}</option>
                    <option :value="item.itemClass">{{ t("Only {type}", { type: item.itemClassLabel ?? item.itemClass }) }}</option>
                  </select>
                  <div class="rank-btns">
                    <button
                      v-for="rk in STAT_RANKS"
                      :key="rk.id"
                      type="button"
                      class="rank-btn"
                      :class="[rankClass(rk.id), { on: editedRank === rk.id }]"
                      :title="`${rk.label} (${rk.score} pts) — ${rk.description}`"
                      @click.stop="setModRank(rk.id)"
                    >{{ rk.short }}</button>
                  </div>
                </li>
                </template>
              </ul>
            </div>
          </div>
        </div>
      </div>
    </template>
  </section>
  </div>
</template>

<style scoped>
.layout { display: flex; flex-direction: column; gap: 0.3em; height: 100%; min-height: 0; }
.item { flex: 1; min-height: 0; overflow-y: auto; min-width: 0; display: flex; flex-direction: column; gap: 0.3em; padding-right: 0.15em; }
.item.gear-tab { overflow-y: auto; }
.item-head { margin: 0; flex: none; }
.head-bar { display: flex; align-items: center; justify-content: space-between; gap: 0.6em; }
.head-row { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0.45em; min-width: 0; }
h2 { font-size: calc(var(--u) * 1.18); font-weight: 600; line-height: 1.15; letter-spacing: 0.01em; }
.base-sub { font-size: calc(var(--u) * 0.84); color: var(--muted); }
.corrupted-tag { padding: 0.08em 0.45em; border-radius: 3px; border: 1px solid var(--bad-line); background: var(--bad-pane); color: var(--bad-text); font-size: calc(var(--u) * 0.74); font-weight: 600; white-space: nowrap; }
.facts { flex: none; display: flex; flex-direction: column; gap: 0.25em; padding-block: 0.35em; }
.facts p, .facts .current { margin: 0; }
.meta { color: var(--text); font-size: calc(var(--u) * 0.88); line-height: 1.35; }
.meta-score { white-space: nowrap; }
.meta-fit { white-space: nowrap; color: var(--muted); cursor: help; }
.warn { color: var(--warn); }
ul { list-style: none; padding: 0; margin: 0; }
.hint { cursor: help; }
.hint:hover { text-decoration: underline dotted var(--line2); text-underline-offset: 2px; }

.my-gear { display: flex; flex-wrap: wrap; align-items: center; gap: 0.3em; }
.my-gear button { font-size: calc(var(--u) * 0.87); padding: 0.15em 0.6em; }
.my-gear .upgrade-btn { display: inline-flex; align-items: center; gap: 0.3em; }
.my-gear .upgrade-btn :deep(svg) { width: 0.9em; height: 0.9em; flex: none; }
.my-gear .gear-drawer-btn { margin-left: auto; }
.my-gear .same-gear { flex-basis: 100%; color: var(--muted); font-size: 0.85em; }
.my-gear .no-gear { flex-basis: 100%; color: var(--warn); font-size: 0.87em; }
.my-gear .manual, .compare .manual { flex-basis: 100%; color: var(--muted); font-size: calc(var(--u) * 0.8); line-height: 1.25; }
.my-gear .saved-here { color: var(--good); font-weight: 600; }
.my-gear .slot-pick { flex-basis: 100%; display: flex; flex-wrap: wrap; gap: 0.3em; align-items: center; }
.my-gear .slot-pick .label { color: var(--text2); font-size: 0.93em; }
.my-gear .slot-pick .replaces { font-weight: 400; }

.compare-body { display: flex; flex-direction: column; gap: 0.25em; min-width: 0; }
.compare-body.split { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); gap: 0.45em; align-items: start; }
.compare-right { display: flex; flex-direction: column; gap: 0.3em; min-width: 0; }

.compare { display: flex; flex-direction: column; gap: 0.42em; font-size: calc(var(--u) * 0.9); min-width: 0; }
.compare-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 0.35em; }
.slot-tabs { display: inline-flex; border-radius: 5px; overflow: hidden; border: 1px solid var(--line); background: var(--field); }
.slot-tab { border: 0; border-radius: 0; padding: 0.14em 0.5em; font-size: calc(var(--u) * 0.78); font-weight: 600; background: transparent; color: var(--muted); }
.slot-tab:hover { background: var(--btn-hover); color: var(--text); }
.slot-tab.on { background: var(--sel); color: var(--sel-ink); }
.verdict-pill { padding: 0.14em 0.52em; border-radius: 99px; font-size: calc(var(--u) * 0.78); font-weight: 700; border: 1px solid var(--line); background: var(--field); color: var(--text2); }
.verdict-pill.v-candidate, .verdict-pill.v-baseline { border-color: var(--good); background: color-mix(in srgb, var(--good) 18%, var(--field)); color: var(--good); }
.verdict-pill.v-tradeoff, .verdict-pill.v-mismatch { border-color: var(--warn); background: color-mix(in srgb, var(--warn) 16%, var(--field)); color: var(--warn); }
.profile-pick { margin-left: auto; }
.profile-select { padding: 0.12em 0.4em; font-size: calc(var(--u) * 0.78); border-radius: 5px; background: var(--field); color: var(--text2); border: 1px solid var(--line); }
.profile-chip { margin-left: auto; padding: 0.12em 0.48em; font-size: calc(var(--u) * 0.76); border-radius: 5px; background: var(--field); color: var(--muted); border: 1px solid var(--line); }
.profile-chip:hover { color: var(--text); border-color: var(--line2); }

.compare-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.42em; }
.compare-card { display: flex; flex-direction: column; gap: 0.24em; padding: 0.46em 0.54em; border-radius: 7px; background: var(--raised); border: 1px solid var(--line); min-width: 0; }
.compare-card.candidate { border-color: color-mix(in srgb, var(--accent) 45%, var(--line)); }
.compare-card.winner { border: 2px solid var(--good); background: color-mix(in srgb, var(--good) 18%, var(--raised)); }
.kicker-row { display: flex; align-items: center; justify-content: space-between; gap: 0.3em; flex-wrap: wrap; }
.compare-kicker { margin: 0; font-size: calc(var(--u) * 0.68); font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; color: var(--accent); }
.compare-card.winner .compare-kicker { color: var(--good); }
.winner-tag { padding: 0.08em 0.48em; border-radius: 4px; font-size: calc(var(--u) * 0.68); font-weight: 800; text-transform: uppercase; letter-spacing: 0.04em; background: var(--good); color: var(--sel-ink); }
.compare-name { margin: 0; font-size: calc(var(--u) * 0.93); font-weight: 700; color: var(--text); overflow-wrap: anywhere; }
.compare-sub { margin: 0; font-size: calc(var(--u) * 0.76); color: var(--muted); }
.metric-tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(5.6em, 1fr)); gap: 0.25em; margin-top: 0.18em; }
.metric-tile { display: flex; flex-direction: column; gap: 0.04em; padding: 0.24em 0.38em; border-radius: 5px; background: var(--field); border: 1px solid var(--line); }
.tile-label { font-size: calc(var(--u) * 0.66); text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); }
.tile-val { font-size: calc(var(--u) * 1); font-weight: 700; color: var(--text); font-variant-numeric: tabular-nums; }
.upgrade-box { display: flex; flex-direction: column; gap: 0.28em; padding: 0.42em 0.54em; border-radius: 7px; background: var(--raised); border: 1px solid var(--line2); }
.upgrade-head { display: flex; justify-content: space-between; align-items: baseline; gap: 0.5em; font-size: calc(var(--u) * 0.72); font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: var(--accent); }
.upgrade-vs { font-weight: 400; text-transform: none; letter-spacing: 0; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.upgrade-pills { display: flex; flex-wrap: wrap; gap: 0.28em; }
.upgrade-pill { padding: 0.15em 0.48em; border-radius: 5px; font-size: calc(var(--u) * 0.82); font-weight: 700; font-variant-numeric: tabular-nums; border: 1px solid var(--line); background: var(--field); color: var(--text2); }
.upgrade-pill.up { border-color: var(--good); background: color-mix(in srgb, var(--good) 16%, var(--field)); color: var(--good); }
.upgrade-pill.down { border-color: var(--bad); background: color-mix(in srgb, var(--bad) 14%, var(--field)); color: var(--bad); }
.pill-pct { font-weight: 600; opacity: 0.9; }

.mod-diff-wrap { display: flex; flex-direction: column; gap: 0.2em; padding-top: 0.15em; }
.mod-diff-toggle { align-self: flex-start; padding: 0.14em 0.48em; font-size: calc(var(--u) * 0.8); color: var(--text2); background: var(--field); border: 1px solid var(--line); border-radius: 5px; }
.effect-group.added { color: var(--good); }
.effect-group.removed { color: var(--bad); }
.effect-group { margin-top: 0.2em; border-top: 1px solid var(--line); padding-top: 0.22em; }
.effect-group h4 { color: inherit; font-size: 0.9em; margin: 0 0 0.1em; }
.effect-group.changed { color: var(--text2); }
.effect-line { white-space: pre-line; overflow-wrap: break-word; margin: 0.12em 0; }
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
.tab-toggle { display: inline-flex; align-items: center; gap: 0.3em; cursor: pointer; text-align: left; border-bottom: 0; padding: 0.14em 0.45em; }
.current li { display: flex; align-items: center; gap: 0.4em; margin-top: 0.15em; padding: 0.1em 0.65em 0.1em 0.38em; line-height: 1.22; }
.mod-lines { display: flex; flex-direction: column; min-width: 0; }
.current .mod-lines { color: var(--current-mods); }
.unique-mods .mod-lines { padding: 0.15em 0.3em; }
.current .tier { min-width: 2.1em; height: 1.55em; font-size: calc(var(--u) * 0.82); }
.rank-pill { flex: none; display: inline-flex; align-items: center; justify-content: center; min-width: 1.75em; padding: 0.04em 0.32em; border-radius: 4px; border: 1px solid var(--line); font-size: calc(var(--u) * 0.72); font-weight: 800; line-height: 1.2; letter-spacing: 0.02em; }
.current li.rule-click { cursor: pointer; }
.current li.rule-click:hover, .current li.rule-click.open { background: var(--lit); }
.current li.rule-click:is(:hover, .open) .mod-lines > * { color: var(--current-mods-lit); }
.current li:focus-visible { outline-offset: -2px; }
.current li.rule-edit { flex-wrap: wrap; gap: 0.35em; padding: 0.35em 0.6em; background: var(--pane); border-radius: 5px; font-size: calc(var(--u) * 0.88); }
.rank-btns { display: inline-flex; gap: 0.22em; flex-wrap: wrap; }
.rank-btn { min-width: 2.1em; padding: 0.12em 0.42em; font-size: calc(var(--u) * 0.78); font-weight: 700; border-radius: 4px; border: 1px solid var(--line); background: var(--field); color: var(--muted); }
.rank-btn:hover { border-color: var(--line2); color: var(--text); }
.current li.fractured .mod-lines { color: var(--fractured); }
.fractured-badge { margin-left: 0.4em; padding: 0 0.35em; font-size: 0.8em; font-weight: 700; color: var(--main-ink); border-radius: 0.4em; background: var(--fractured); white-space: nowrap; vertical-align: middle; }
</style>
