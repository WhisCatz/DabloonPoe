<script setup lang="ts">
import AppIcon from "./AppIcon.vue";
// Main window's help: what DabloonPoe does, each feature with its shortcut (as set in the options).
import type { IconName } from "../icons";
import { computed } from "vue";
import { t } from "../i18n";
import type { Binding, Settings } from "../settings";

const props = defineProps<{ settings: Settings | null }>();
const emit = defineEmits<{ openOptions: []; openHelp: [] }>();

interface Feature {
  icon: IconName;
  name: string;
  text: string;
  key?: Binding;
  /** Feature without a shortcut of its own: no key shown. */
  noKey?: boolean;
}

const features = computed<Feature[]>(() => {
  const s = props.settings;
  const keys = s?.shortcuts;
  const list: (Feature | false)[] = [
    { icon: "palette", name: "Theme", noKey: true, text: "Choose Slate & Gold (default), Midnight Copper, or Minimal in Options → General." },
    {
      icon: "search",
      name: "Mod check",
      key: keys?.modCheck,
      text: "Hover an item in game and press it: its modifiers' tiers, weapon DPS, gear comparison, and your stat rankings in colour.",
    },
    {
      icon: "coins",
      name: "Price check",
      key: keys?.tradeSearch,
      text: "The item's price on the trade site, with its search editable in the overlay.",
    },
    {
      icon: "sliders-horizontal",
      name: "Advanced Trading",
      key: keys?.advancedTrading,
      text: "Full trade site filters in the overlay. Open it via the sliders button in Price check or assign a shortcut.",
    },
    {
      icon: "globe",
      name: "Trade site",
      key: keys?.tradeSite,
      text: "Opens the item's search on the trade site, in your browser.",
    },
    {
      icon: "eye",
      name: "Expedition cheatsheet",
      key: keys?.expeditionCheatsheet,
      text: "Searchable Island Rumours, Unique Maps, Bosses, Sagas, and quick notes in the overlay.",
    },
    !!s?.screenRead && {
      icon: "eye",
      name: "Screen read",
      key: keys?.screenRead,
      text: "Expedition Rumour ratings, Runeshape tome rune prices, and Well of Souls (Desecration) tiers and stat ranks.",
    },
  ];
  return list.filter((f): f is Feature => !!f);
});
const isSet = (b?: Binding) => !!b?.code;
</script>

<template>
  <section class="guide">
    <ul>
      <li v-for="f in features" :key="f.name">
        <AppIcon class="icon" :name="f.icon" />
        <span class="name">{{ t(f.name) }}</span>
        <span class="key">
          <kbd v-if="!f.noKey && isSet(f.key)">{{ f.key!.label }}</kbd>
          <button v-else-if="!f.noKey" class="unset" :title="t('Set a key in the Options')" @click="emit('openOptions')">
            {{ t("no key") }}
          </button>
        </span>
        <span class="text">{{ t(f.text) }}</span>
      </li>
      <li>
        <AppIcon class="icon" name="settings" />
        <button class="name link" @click="emit('openOptions')">{{ t("Options") }}</button>
        <span class="key"></span>
        <span class="text">{{ t("General, shortcuts, price check, compare item, build profiles, stat ranking, and screen read.") }}</span>
      </li>
    </ul>
    <p class="detailed"><button class="link" @click="emit('openHelp')">{{ t("Detailed help: how to use each feature") }} →</button></p>
    <details class="closing">
      <summary>{{ t("How the overlay closes") }}</summary>
      <p>
        {{
          t(
            "Hover an item in Path of Exile 2 and press a check shortcut. The overlay closes when you click outside it, click its ×, press Escape, or leave the game. Pin it to keep it open, move it, and resize it.",
          )
        }}
      </p>
    </details>
  </section>
</template>

<style scoped>
.guide { color: var(--text2); }
ul { list-style: none; padding: 0; margin: 0 0 0.6em; display: grid; grid-template-columns: auto auto auto 1fr; row-gap: 0.15em; }
li { display: grid; grid-template-columns: subgrid; grid-column: 1 / -1; column-gap: 0.7em; align-items: center; padding: 0.35em 0.8em; background: var(--pane-solid); border-radius: 5px; }
.icon { text-align: center; }
.name { color: var(--text); font-weight: 700; white-space: nowrap; }
.unset { padding: 0.05em 0.5em; background: none; color: var(--warn); outline: 1px dashed var(--line2); outline-offset: -1px; font-size: 0.88em; white-space: nowrap; }
.detailed { margin: 0 0 0.5em; }
.closing p { margin: 0.4em 0 0 1em; }
</style>
