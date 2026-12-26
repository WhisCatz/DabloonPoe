<script setup lang="ts">
import AppIcon from "./AppIcon.vue";
// Help page of the main window ("?" in the title bar): each feature, its shortcut (as set in the
// options) and how to use it, in a few steps.
import type { IconName } from "../icons";
import { computed } from "vue";
import { t } from "../i18n";
import type { Binding, Settings } from "../settings";

const props = defineProps<{ settings: Settings | null }>();
const emit = defineEmits<{ openOptions: [] }>();

interface Section {
  icon: IconName;
  title: string;
  /** The feature's shortcut, if it has one. */
  key?: Binding;
  steps: string[];
}

/** "Alt + V", or a placeholder when the shortcut isn't set. */
const keyLabel = (b?: Binding) => (b?.code ? b.label : t("(no key set)"));

const sections = computed<Section[]>(() => {
  const s = props.settings;
  const k = s?.shortcuts;
  const mod = keyLabel(k?.modCheck);
  const list: (Section | false)[] = [
    { icon: "palette", title: "Theme", steps: [t("Choose Slate & Gold (default), Midnight Copper, or Minimal in Options → General. The theme is saved for all windows.")] },
    {
      icon: "search",
      title: "Mod check",
      key: k?.modCheck,
      steps: [
        "In game, hover an item and press {key}: the overlay shows its prefixes and suffixes with their tiers.",
        "Your stat rankings colour the modifiers and power Gear Score verdicts.",
      ].map((step) => t(step, { key: mod })),
    },
    {
      icon: "sliders-horizontal",
      title: "Advanced Trading",
      key: k?.advancedTrading,
      steps: [
        "Open it with the sliders icon beside the trade site button in Price check, or assign a shortcut in Options → Shortcuts.",
        "Fill the sections as on the trade site, or type in Find a filter or a modifier. The item's own value is beside a filter: click it to search at least that.",
        "Modifiers go in groups: And, Not, If, Count or a weighted sum. Press Search to fetch 10 listings at a time.",
        "Trade site opens the same search in your browser.",
      ].map((step) => t(step)),
    },
    {
      icon: "coins",
      title: "Price check",
      key: k?.tradeSearch,
      steps: [
        "Hover an item and press {key}: its modifiers show as rows, the best ones already ticked.",
        "Untick a row, adjust values, then search: the cheapest offers show in the overlay.",
        "Currency, runes, essences, fragments…: their poe.ninja price with the last 7 days.",
      ].map((step) => t(step, { key: keyLabel(k?.tradeSearch) })),
    },
    {
      icon: "globe",
      title: "Trade site",
      key: k?.tradeSite,
      steps: [t("Hover an item and press {key}: the same search opens on the official trade site, in your browser.", { key: keyLabel(k?.tradeSite) })],
    },
    {
      icon: "user",
      title: "Build profiles & Stat ranking",
      steps: [
        "Options → Build profile: manage one profile per character, apply starter/ascendancy presets, or share codes.",
        "Options → Stat ranking: customize S+ to C modifier tiers and Gear Score verdict thresholds.",
      ].map((step) => t(step)),
    },
    !!s?.screenRead && {
      icon: "eye",
      title: "Screen read",
      key: k?.screenRead,
      steps: [
        "Expedition Rumour check: open Uncharted Waters and press {key} to see map names and tier ratings beside each line.",
        "Expedition runes & rewards: open the Runeshape tome (or Currency tab) and press {key} to show live poe.ninja prices.",
        "Well of Souls (Desecration): hover the item so its name shows, then press {key} to see each option's tier and stat rank.",
        "Reads the screen on-demand with Windows OCR. Nothing is sent to the game.",
      ].map((step) => t(step, { key: keyLabel(k?.screenRead), mod })),
    },
    {
      icon: "panels-top-left",
      title: "The overlay",
      steps: [
        "It closes when you click outside it, press {close}, or leave the game.",
        "The pin keeps it open so you can move and resize it from its edges.",
        "Every shortcut can be changed in Options → Shortcuts, with a key or mouse button.",
        "To have DabloonPoe quit with the game, enable it under Options → General → Startup.",
      ].map((step) => t(step, { close: keyLabel(k?.closeOverlay) })),
    },
  ];
  return list.filter((x): x is Section => !!x);
});
</script>

<template>
  <section class="help-page">
    <h1>{{ t("Help") }}</h1>
    <article class="pane" v-for="sec in sections" :key="sec.title">
      <h2>
        <AppIcon class="icon" :name="sec.icon" /> {{ t(sec.title) }}
        <kbd v-if="sec.key?.code">{{ sec.key.label }}</kbd>
      </h2>
      <ol>
        <li v-for="(step, i) in sec.steps" :key="i">{{ step }}</li>
      </ol>
    </article>
    <p class="more">
      <button class="link" @click="emit('openOptions')">{{ t("Open the options") }}</button>
    </p>
  </section>
</template>

<style scoped>
.help-page { color: var(--text2); }
h1 { margin: 0 0 0.5em; }
article.pane { margin-bottom: 0.25em; padding: 0.7em 1em; background: var(--pane-solid); }
h2 { display: flex; flex-wrap: wrap; align-items: center; gap: 0.45em; margin: 0 0 0.35em; }
.icon { width: 1.4em; text-align: center; color: var(--accent); }
ol { margin: 0; padding-left: 2.6em; }
li { margin: 0.2em 0; line-height: 1.4; }
.more { margin-top: 0.8em; }
</style>
