<script setup lang="ts">
// The theme of every window: one card per theme, with a small drawing of it in its own colours.
import { saveSettings } from "../settings";
import { t } from "../i18n";
import { THEMES, type Theme } from "../theme";

defineProps<{ theme: Theme }>();

const names: Record<Theme, string> = { midnight: "Midnight copper", glass: "Stained glass", slate: "Slate and gold", amethyst: "Amethyst and gold", minimal: "Minimal" };
/** The drawings: always the theme's own colours, whichever theme is showing. */
const looks: Record<Theme, { lead: string; head: string; panes: string[]; lit: string; text: string; accent: string; art: string[]; rule?: string }> = {
  midnight: { lead: "#050914", head: "#060b18", panes: ["#0a1124", "#0a1124"], lit: "#1b2c57", text: "#c6d2e8", accent: "#efe7d6", art: [], rule: "#a66b44" },
  glass: { lead: "#050509", head: "#0b1026", panes: ["#172444", "#3a162b"], lit: "#2c56b8", text: "#c6d6ff", accent: "#ffc93f", art: ["#c23a2e", "#e8a12c", "#2f8f5b", "#2c56b8"] },
  slate: { lead: "#303336", head: "#141517", panes: ["#111314", "#111314"], lit: "#5a5d60", text: "#dcdddd", accent: "#e2d3a6", art: ["#c23a2e", "#e8a12c", "#2f8f5b", "#2c56b8"], rule: "#c2b487" },
  amethyst: { lead: "#08060c", head: "#100d14", panes: ["#20214a", "#38183a"], lit: "#474bb0", text: "#dccbff", accent: "#e6c679", art: ["#3a2a55", "#2a1f40", "#4a3570", "#35264f"] },
  minimal: { lead: "#0b0c0f", head: "#1d1f25", panes: ["#1d1f25", "#1d1f25"], lit: "#454a57", text: "#c9ccd4", accent: "#d8dbe2", art: [] },
};
</script>

<template>
  <div class="themes" role="radiogroup" :aria-label="t('Theme')">
    <label v-for="id in THEMES" :key="id" class="theme" :class="{ chosen: theme === id }">
      <svg aria-hidden="true" viewBox="0 0 120 68">
        <rect width="120" height="68" rx="6" :fill="looks[id].lead" />
        <path v-if="looks[id].rule" d="M0 21 26 13 44 24 70 16 96 26 120 18M12 68 24 54 52 60 74 50 120 58" fill="none" stroke="#45494c" stroke-width="1.2" />
        <rect x="4" y="4" width="112" height="15" rx="4" :fill="looks[id].head" />
        <g v-if="looks[id].art.length">
          <path v-for="(colour, i) in looks[id].art" :key="i" :fill="colour" :stroke="looks[id].lead" stroke-width="0.9" :d="['M78 19 82 4H92L90 19z', 'M90 19 92 4H101L100 19z', 'M100 19 101 4H109L108 19z', 'M108 19 109 4H113Q116 4 116 7V19z'][i]" />
          <path v-if="looks[id].rule" d="M78 19 82 4H113Q116 4 116 7V19z" fill="none" :stroke="looks[id].rule" />
        </g>
        <rect x="9" y="9.500" width="38" height="4" rx="2" :fill="looks[id].text" />
        <rect x="4" y="23" width="112" height="11" rx="3" :fill="looks[id].lit" :stroke="looks[id].rule ?? 'none'" />
        <path d="m8 28.500 2 2 4-4" fill="none" stroke="#fff" stroke-width="1.600" />
        <rect x="4" y="37" width="112" height="11" rx="3" :fill="looks[id].panes[0]" />
        <rect x="4" y="51" width="74" height="13" rx="3" :fill="looks[id].panes[1]" />
        <rect x="19" y="26.500" width="58" height="4" rx="2" fill="#fff" />
        <rect x="19" y="40.500" width="70" height="4" rx="2" :fill="looks[id].text" />
        <rect x="19" y="55.500" width="44" height="4" rx="2" :fill="looks[id].text" />
        <rect x="83" y="51" width="33" height="13" rx="4" :fill="looks[id].accent" />
      </svg>
      <span class="name"><input type="radio" name="theme" :value="id" :checked="theme === id" @change="saveSettings({ theme: id })" /> {{ t(names[id]) }}</span>
    </label>
  </div>
</template>

<style scoped>
.themes { display: grid; grid-template-columns: repeat(auto-fit, minmax(calc(var(--u) * 9.5), 1fr)); gap: 0.6em; max-width: calc(var(--u) * 48); margin: 0.4em 0; }
.theme { display: flex; flex-direction: column; gap: 0.35em; padding: 0.45em; border: 2px solid transparent; border-radius: 9px; background: var(--raised); cursor: pointer; }
.theme:hover { border-color: var(--line2); }
.theme.chosen { border-color: var(--sel); }
.theme svg { display: block; width: 100%; height: auto; }
.name { display: flex; align-items: center; gap: 0.4em; }
.chosen .name { font-weight: 700; }
</style>
