<script setup lang="ts">
import { computed, ref } from "vue";
import AppIcon from "./AppIcon.vue";
import ConfirmStrip from "./ConfirmStrip.vue";
import { modData, readItem } from "../mod-data";
import { itemVerdict, scoreSkipped, type ItemRules } from "../item/item-rules";
import { readable } from "../readable-color";
import { slotTitle, WEAPON_SLOTS } from "../item/gear-slots";
import type { ScoreLevel } from "../settings";
import { t } from "../i18n";

const props = withDefaults(
  defineProps<{
    myGear?: Record<string, string>;
    activeSet?: 1 | 2;
    weaponSets?: "swap" | "both";
    rules?: ItemRules;
    scoreLevels?: ScoreLevel[];
    scoreSkip?: string[];
    showScore?: boolean;
    /** Currently compared slot, highlighted in the grid. */
    activeSlot?: string | null;
    /** Slots compatible with the currently viewed item (clickable to compare or save). */
    compatibleSlots?: string[];
    /** Tighter sizing when embedded in the overlay. */
    compact?: boolean;
    /** Optional Back button label when shown as a dedicated overlay view. */
    backLabel?: string;
  }>(),
  { activeSet: 1, weaponSets: "swap", compact: false },
);

const emit = defineEmits<{
  select: [slot: string];
  remove: [slot: string];
  resetAll: [];
  setActiveSet: [set: 1 | 2];
  back: [];
}>();

const confirmReset = ref(false);
const viewedSet = computed<1 | 2>(() => props.activeSet ?? 1);

interface SlotMeta {
  slot: string;
  area: string;
  shortLabel: string;
  icon: "weapon" | "offhand" | "helmet" | "body" | "amulet" | "ring" | "gloves" | "belt" | "boots";
}

const showRing3 = computed(() => Boolean(props.myGear?.["Ring 3"] || props.compatibleSlots?.includes("Ring 3")));

const gridSlots = computed<SlotMeta[]>(() => {
  const s = viewedSet.value;
  const list: SlotMeta[] = [
    { slot: `Weapon ${s}`, area: "mh", shortLabel: `Main ${s === 1 ? "I" : "II"}`, icon: "weapon" },
    { slot: "Helmets", area: "helm", shortLabel: "Helm", icon: "helmet" },
    { slot: `Offhand ${s}`, area: "oh", shortLabel: `Off ${s === 1 ? "I" : "II"}`, icon: "offhand" },
    { slot: "Body Armours", area: "body", shortLabel: "Body", icon: "body" },
    { slot: "Amulets", area: "amul", shortLabel: "Amulet", icon: "amulet" },
    { slot: "Ring 1", area: "r1", shortLabel: "Ring 1", icon: "ring" },
    { slot: "Ring 2", area: "r2", shortLabel: "Ring 2", icon: "ring" },
    { slot: "Gloves", area: "glv", shortLabel: "Gloves", icon: "gloves" },
    { slot: "Belts", area: "belt", shortLabel: "Belt", icon: "belt" },
    { slot: "Boots", area: "bts", shortLabel: "Boots", icon: "boots" },
  ];
  if (showRing3.value) {
    list.push({ slot: "Ring 3", area: "r3", shortLabel: "Ring 3", icon: "ring" });
  }
  return list;
});

function readSlot(slot: string) {
  const text = props.myGear?.[slot];
  if (!text) return null;
  const item = readItem(text);
  if (!item) return { name: t("Unknown item"), base: "", rarity: "normal", ilvl: undefined as number | undefined, scored: undefined };
  const scored =
    props.showScore && props.rules && props.scoreLevels && !scoreSkipped(item, props.scoreSkip)
      ? itemVerdict(item, modData, props.rules, props.scoreLevels)
      : undefined;
  return {
    name: item.name || item.baseType,
    base: item.name ? item.baseType : "",
    rarity: item.rarity.toLowerCase(),
    ilvl: item.itemLevel,
    scored,
  };
}

const slotEntries = computed(() =>
  gridSlots.value.map((meta) => {
    const entry = readSlot(meta.slot);
    const compatible = Boolean(props.compatibleSlots?.includes(meta.slot));
    const active = props.activeSlot === meta.slot;
    const titleInfo = slotTitle(meta.slot);
    const fullTitle = titleInfo.params || /^Ring \d$/.test(meta.slot) ? t(titleInfo.key, titleInfo.params) : meta.slot;
    const tooltip = entry
      ? [
          `${fullTitle}: ${entry.name}${entry.base ? ` (${entry.base})` : ""}`,
          entry.ilvl ? `ilvl ${entry.ilvl}` : "",
          entry.scored ? `${t("Gear score")}: ${entry.scored.total}${entry.scored.verdict ? ` · ${t(entry.scored.verdict.label)}` : ""}` : "",
          compatible ? t("Click to compare with this slot") : "",
        ].filter(Boolean).join("\n")
      : compatible
        ? t("{slot} (empty) — click to save current item here", { slot: fullTitle })
        : t("{slot} (empty)", { slot: fullTitle });
    return { ...meta, entry, compatible, active, tooltip };
  }),
);

const totalEquipped = computed(() => Object.values(props.myGear ?? {}).filter(Boolean).length);
const hasOtherSetWeapons = computed(() => {
  const other = viewedSet.value === 1 ? 2 : 1;
  return Boolean(props.myGear?.[`Weapon ${other}`] || props.myGear?.[`Offhand ${other}`]);
});
const hasAnyWeapons = computed(() => WEAPON_SLOTS.some((s) => Boolean(props.myGear?.[s])));

const gearTotal = computed(() => {
  if (!props.showScore || !props.rules || !props.scoreLevels) return { total: 0, count: 0 };
  let total = 0;
  let count = 0;
  for (const [slot, text] of Object.entries(props.myGear ?? {})) {
    if (!text) continue;
    const setMatch = /^(?:Weapon|Offhand) ([12])$/.exec(slot);
    if (setMatch && props.weaponSets === "swap" && Number(setMatch[1]) !== viewedSet.value) continue;
    const entry = readSlot(slot);
    if (entry?.scored) {
      total += entry.scored.total;
      count++;
    }
  }
  return { total: Math.round(total), count };
});

function onSlotClick(slot: string, hasEntry: boolean, compatible: boolean) {
  if (hasEntry || compatible) emit("select", slot);
}

function onConfirmReset() {
  confirmReset.value = false;
  emit("resetAll");
}
</script>

<template>
  <div class="paperdoll" :class="{ compact }">
    <div class="pd-head">
      <div class="pd-title-wrap">
        <button v-if="backLabel" type="button" class="back-btn" @click="emit('back')">← {{ backLabel }}</button>
        <span class="pd-title">{{ t("My Gear") }}</span>
        <span class="pd-count">{{ totalEquipped }}</span>
        <span v-if="gearTotal.count" class="pd-score" :title="t('Total gear score across active equipped slots')">
          {{ t("Score {n}", { n: gearTotal.total }) }}
        </span>
      </div>
      <div class="pd-controls">
        <div class="set-toggle" role="group" :aria-label="t('Weapon sets')">
          <button
            type="button"
            class="set-btn"
            :class="{ on: viewedSet === 1 }"
            :title="t('Weapon Set I')"
            @click="emit('setActiveSet', 1)"
          >I</button>
          <button
            type="button"
            class="set-btn"
            :class="{ on: viewedSet === 2, hintDot: viewedSet === 1 && hasOtherSetWeapons }"
            :title="t('Weapon Set II')"
            @click="emit('setActiveSet', 2)"
          >II</button>
        </div>
        <button
          v-if="totalEquipped > 0"
          type="button"
          class="reset-btn"
          :title="t('Remove all saved gear')"
          @click="confirmReset = !confirmReset"
        >{{ t("Reset all") }}</button>
      </div>
    </div>

    <ConfirmStrip
      v-if="confirmReset"
      :question="t('Remove all {n} saved gear items?', { n: totalEquipped })"
      :action="t('Reset all')"
      @yes="onConfirmReset"
      @no="confirmReset = false"
    />

    <div class="pd-grid">
      <div
        v-for="s in slotEntries"
        :key="s.slot"
        class="pd-slot"
        :class="[
          s.entry ? `filled r-${s.entry.rarity}` : 'empty',
          { active: s.active, compatible: s.compatible, clickable: Boolean(s.entry || s.compatible) },
        ]"
        :style="{ gridArea: s.area }"
        :title="s.tooltip"
        :tabindex="s.entry || s.compatible ? 0 : -1"
        role="button"
        @click="onSlotClick(s.slot, Boolean(s.entry), s.compatible)"
        @keydown.enter.prevent="onSlotClick(s.slot, Boolean(s.entry), s.compatible)"
      >
        <button
          v-if="s.entry"
          type="button"
          class="slot-remove"
          :title="t('Forget this item')"
          :aria-label="t('Forget this item')"
          @click.stop="emit('remove', s.slot)"
        >
          <AppIcon name="x" />
        </button>

        <template v-if="s.entry">
          <span class="slot-tag">{{ s.shortLabel }}</span>
          <span class="slot-name">{{ s.entry.name }}</span>
          <span v-if="s.entry.base && !compact" class="slot-base">{{ s.entry.base }}</span>
          <span
            v-if="s.entry.scored"
            class="slot-pts"
            :style="s.entry.scored.verdict && { color: readable(s.entry.scored.verdict.color) }"
          >{{ s.entry.scored.total }}</span>
        </template>
        <template v-else>
          <svg class="slot-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <template v-if="s.icon === 'weapon'">
              <path d="M14.5 17.5 3 6V3h3l11.5 11.5" />
              <path d="M13 19l6-6" />
              <path d="M16 16l4 4" />
              <path d="M19 21l2-2" />
            </template>
            <template v-else-if="s.icon === 'offhand'">
              <path d="M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6l-7-3z" />
            </template>
            <template v-else-if="s.icon === 'helmet'">
              <path d="M5 14a7 7 0 0 1 14 0v4H5v-4z" />
              <path d="M9 14v4M15 14v4M5 14h14" />
            </template>
            <template v-else-if="s.icon === 'body'">
              <path d="M7 4h10l3 4-3 2v10H7V10L4 8l3-4z" />
              <path d="M10 4a2 2 0 0 0 4 0" />
            </template>
            <template v-else-if="s.icon === 'amulet'">
              <path d="M7 4c0 4 2.5 7 5 7s5-3 5-7" />
              <polygon points="12,11 15,15.5 12,20 9,15.5" />
            </template>
            <template v-else-if="s.icon === 'ring'">
              <circle cx="12" cy="13.5" r="6" />
              <polygon points="12,4 14.5,7 12,8.5 9.5,7" />
            </template>
            <template v-else-if="s.icon === 'gloves'">
              <path d="M7 11V6a1.5 1.5 0 0 1 3 0v4" />
              <path d="M10 10V5a1.5 1.5 0 0 1 3 0v5" />
              <path d="M13 10V6a1.5 1.5 0 0 1 3 0v6" />
              <path d="M7 11c-1.5 0-2 1-2 2.5C5 17 7.5 20 11.5 20h1c3.5 0 5.5-2.5 5.5-6v-2a1.5 1.5 0 0 0-2-1.4" />
            </template>
            <template v-else-if="s.icon === 'belt'">
              <rect x="3" y="9" width="18" height="6" rx="1.5" />
              <rect x="9.5" y="8" width="5" height="8" rx="1" />
            </template>
            <template v-else-if="s.icon === 'boots'">
              <path d="M7 4h6v9l5 2v4H6V4h1z" />
            </template>
          </svg>
          <span class="slot-empty-label">{{ s.shortLabel }}</span>
        </template>
      </div>
    </div>

    <p v-if="!totalEquipped" class="pd-hint">
      {{ t("Copy an equipped item in game, then click \"This is my gear\" to fill its slot.") }}
    </p>
    <p v-else-if="hasAnyWeapons && weaponSets === 'swap'" class="pd-hint">
      {{ t("Set {n} active — switch I / II to view or compare your alternate weapons.", { n: viewedSet }) }}
    </p>
  </div>
</template>

<style scoped>
.paperdoll { display: flex; flex-direction: column; gap: 0.4em; padding: 0.5em 0.6em; border-radius: 7px; background: var(--raised); border: 1px solid var(--line); }
.paperdoll.compact { padding: 0.42em 0.5em; gap: 0.35em; }
.pd-head { display: flex; align-items: center; justify-content: space-between; gap: 0.5em; flex-wrap: wrap; }
.pd-title-wrap { display: flex; align-items: center; gap: 0.4em; }
.back-btn { padding: 0.14em 0.52em; font-size: calc(var(--u) * 0.78); font-weight: 600; color: var(--text); background: var(--field); border: 1px solid var(--line2); border-radius: 5px; }
.back-btn:hover { background: var(--btn-hover); border-color: var(--accent); }
.pd-title { font-size: calc(var(--u) * 0.8); font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--accent); }
.pd-count { font-size: calc(var(--u) * 0.76); padding: 0.05em 0.42em; border-radius: 99px; background: var(--field); border: 1px solid var(--line); color: var(--text2); font-variant-numeric: tabular-nums; }
.pd-score { font-size: calc(var(--u) * 0.8); font-weight: 700; color: var(--text); font-variant-numeric: tabular-nums; }
.pd-controls { display: flex; align-items: center; gap: 0.4em; }
.set-toggle { display: inline-flex; border-radius: 5px; overflow: hidden; border: 1px solid var(--line); background: var(--field); }
.set-btn { position: relative; border: 0; border-radius: 0; padding: 0.14em 0.55em; font-size: calc(var(--u) * 0.78); font-weight: 700; background: transparent; color: var(--muted); }
.set-btn:hover { background: var(--btn-hover); color: var(--text); }
.set-btn.on { background: var(--sel); color: var(--sel-ink); }
.set-btn.hintDot::after { content: ""; position: absolute; top: 3px; right: 3px; width: 4px; height: 4px; border-radius: 50%; background: var(--accent); }
.reset-btn { padding: 0.14em 0.52em; font-size: calc(var(--u) * 0.78); color: var(--bad); background: var(--field); border: 1px solid color-mix(in srgb, var(--bad) 45%, var(--line)); border-radius: 5px; }
.reset-btn:hover { background: color-mix(in srgb, var(--bad) 16%, var(--field)); }

.pd-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr) minmax(0, 1.25fr) minmax(0, 0.85fr) minmax(0, 1.15fr);
  grid-template-rows: 3.5em 3.1em 3.1em 3.1em;
  grid-template-areas:
    "mh   .    helm .    oh"
    "mh   r3   body amul oh"
    "mh   r1   body r2   oh"
    "glv  glv  belt bts  bts";
  gap: 0.3em;
}
.paperdoll.compact .pd-grid {
  grid-template-rows: 3.15em 2.85em 2.85em 2.85em;
  gap: 0.25em;
}

.pd-slot {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.08em;
  padding: 0.25em 0.32em;
  border-radius: 6px;
  background: var(--field);
  border: 1px solid var(--line);
  text-align: center;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  transition: border-color 0.12s ease, background-color 0.12s ease;
}
.pd-slot.clickable { cursor: pointer; }
.pd-slot.clickable:hover { border-color: var(--line2); background: color-mix(in srgb, var(--btn-hover) 28%, var(--field)); }
.pd-slot.empty.compatible { border-style: dashed; border-color: color-mix(in srgb, var(--accent) 65%, var(--line)); }
.pd-slot.filled.r-rare { border-color: color-mix(in srgb, var(--accent) 60%, var(--line)); background: color-mix(in srgb, var(--accent) 9%, var(--field)); }
.pd-slot.filled.r-unique { border-color: color-mix(in srgb, var(--warn) 65%, var(--line)); background: color-mix(in srgb, var(--warn) 11%, var(--field)); }
.pd-slot.filled.r-magic { border-color: color-mix(in srgb, var(--info) 55%, var(--line)); background: color-mix(in srgb, var(--info) 9%, var(--field)); }
.pd-slot.filled.r-normal { border-color: var(--line2); }
.pd-slot.active { border-color: var(--good); box-shadow: inset 0 0 0 1px var(--good); }

.slot-icon { width: 1.35em; height: 1.35em; color: var(--muted); opacity: 0.55; flex: none; }
.slot-empty-label { font-size: calc(var(--u) * 0.68); color: var(--muted); line-height: 1.1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
.slot-tag { font-size: calc(var(--u) * 0.62); text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); line-height: 1; }
.slot-name { font-size: calc(var(--u) * 0.76); font-weight: 700; color: var(--text); line-height: 1.15; max-width: 100%; overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.slot-base { font-size: calc(var(--u) * 0.66); color: var(--text2); line-height: 1.1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
.slot-pts { font-size: calc(var(--u) * 0.7); font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1; }

.slot-remove {
  position: absolute;
  top: 2px;
  right: 2px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.25em;
  height: 1.25em;
  padding: 0;
  border: 0;
  border-radius: 3px;
  background: transparent;
  color: var(--muted);
  opacity: 0;
}
.pd-slot:hover .slot-remove, .slot-remove:focus-visible { opacity: 1; }
.slot-remove:hover { background: var(--btn-hover); color: var(--bad); }
.slot-remove :deep(svg) { width: 0.8em; height: 0.8em; }

.pd-hint { margin: 0; font-size: calc(var(--u) * 0.78); color: var(--muted); line-height: 1.25; }
</style>
