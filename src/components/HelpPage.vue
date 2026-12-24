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
    { icon: "palette", title: "Theme", steps: [t("Choose Stained glass (default), Slate and gold (sober: dark stone, thin gold lines), Amethyst and gold, or Minimal in Options > Window. The theme is saved for all windows; the colours you chose are preserved.")] },
    {
      icon: "search",
      title: "Mod check",
      key: k?.modCheck,
      steps: [
        "In game, hover an item and press {key}: the overlay shows its prefixes and suffixes with their tiers.",
        "Your tier rules colour the modifiers: click a modifier to mark its tiers ★ good, ⚠ fair or ⛔ low, for every item or only this item type.",
      ].map((step) => t(step, { key: mod })),
    },
    {
      icon: "search",
      title: "Advanced Trading",
      key: k?.advancedTrading,
      steps: [
        "Open it with the Advanced Trading button of a price check, or with its own shortcut: it has none until you choose one in Options → Shortcuts. With no item under the cursor, the shortcut opens an empty search.",
        "Fill the sections as on the trade site, or type in Find a filter or a modifier. The item's own value is beside a filter: click it to search at least that. Active filters are listed at the top: click one to remove it.",
        "Modifiers go in groups: And, Not, If, Count or a weighted sum. Untick a modifier, a group or a section to keep it without applying it.",
        "Press Search: 10 listings come, then 10 more on each click, up to the 100 the trade site gives.",
        "Saved trades, at the top: Save keeps the whole form under a name. Open one to fill the form again; nothing is searched until you press Search. The league is the one of your options, unless you had chosen another one in the form.",
        "Trade site opens the same search in your browser. Live search and weighted sums only work there, with your login.",
      ].map((step) => t(step)),
    },
    {
      icon: "coins",
      title: "Price check",
      key: k?.tradeSearch,
      steps: [
        "Hover an item and press {key}: its modifiers show as rows, the best ones already ticked.",
        "Untick a row, move a slider or type a value, then search: the cheapest offers show in the overlay.",
        "Corrupted, Mirrored, Sanctified, Fractured: the search leaves none out at first, whatever the state of your item. To keep only these items, or leave them out, choose Yes or No in the lists.",
        "Enchantments and instilled passive skills have their own rows, unticked at first: tick one to search for it.",
        "The item's sockets have their own rows too, unticked at first. The copy doesn't say if one holds a Socket-Bound augment: the total counts those, Augmentable Sockets doesn't.",
        "Currency, runes, essences, fragments…: their poe.ninja price with the last 7 days.",
        "When a poe.ninja category doesn't answer, the others still show. Options → Prices names the missing ones, asked for again later: an item without a price isn't worth zero.",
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
      title: "Build profiles and backup",
      steps: [
        "Options → Build profiles: one profile per character, each with its own tier rules.",
        "Options → Backup: export your settings, or only your profiles to share them with a friend. Your account name is left out unless you choose otherwise.",
        "Your saved trades are exported with the settings. Imported, they are added to the ones already there.",
      ].map((step) => t(step)),
    },
    !!s?.screenRead && {
      icon: "eye",
      title: "Screen read (experimental)",
      key: k?.screenRead,
      steps: [
        "Runeshape tome: open it and press {key}: each reward's price shows beside its line. The prices go as soon as you press a key, click or scroll, and after 10 seconds at most. Press {key} again to read the page again.",
        "Currency tab: open it and press {key}: the price of each stack shows in its cell, the tab's total above, for the tab's own slots (not the free ones at the bottom). “?” is an amount that can't be read for certain, “–” a currency without a price: neither is in the total.",
        "Well of Souls: hover the item so that its name shows, then press {key}: each option's tier shows. If the item isn't recognised, hover it and press {mod}, then press {key} again.",
        "It reads the screen with Windows OCR, only when you press the key: a line may now and then be missed or misread.",
      ].map((step) => t(step, { key: keyLabel(k?.screenRead), mod })),
    },
    {
      icon: "panels-top-left",
      title: "The overlay",
      steps: [
        "It closes when you click next to it, move the mouse away (hold {keep} to keep it), press {close} or leave the game.",
        "The pin keeps it open: then move it and resize it from its edges.",
        "The × at the top right closes it, pinned or not. Other pinned overlays stay open.",
        "Every shortcut can be changed in Options → Shortcuts, with a key or a mouse button.",
        "To have DabloonPoe quit with the game, tick Quit DabloonPoe when Path of Exile 2 closes in Options (off by default; it waits 10 seconds after the game closes).",
      ].map((step) => t(step, { keep: keyLabel(k?.keepOpen), close: keyLabel(k?.closeOverlay) })),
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
