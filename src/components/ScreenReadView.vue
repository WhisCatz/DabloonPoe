<script setup lang="ts">
// Screen read: the modifiers read on screen (Well of Souls' options…), with the tier each one
// would be on the item on screen.
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { modData } from "../mod-data";
import { tierClass } from "../glass";
import { t } from "../i18n";
import type { ParsedItem } from "../item/parser";
import { readTiers } from "../item/screen-families";
import type { ScreenLine } from "../item/screen-read";
import { screenMessage } from "../screen-message";
import type { Settings } from "../settings";

const props = defineProps<{ lines: ScreenLine[]; error?: string | null; /** The last item checked. */ item: ParsedItem | null; settings?: Settings | null }>();
const emit = defineEmits<{ back: []; layout: [] }>();

const read = computed(() => readTiers(props.item, props.lines, modData));
const matches = computed(() => read.value.matches);
/** The item checked, when the tiers are its own. */
const checked = computed(() => read.value.target.item);
const message = computed(() => screenMessage(read.value.target, matches.value, props.settings));
const showLines = ref(false);

const pct = (roll?: number) => (roll === undefined ? "" : `${Math.round(roll * 100)}%`);

watch([matches, showLines], () => nextTick(() => emit("layout")));
onMounted(() => nextTick(() => emit("layout")));
</script>

<template>
  <section class="screen-read">
    <header class="item-head">
      <h2>{{ t("Read on screen") }}</h2>
      <p class="experimental">{{ t("Experimental OCR: a line may be missed or misread") }}</p>
    </header>
    <p v-if="message" :class="message.kind === 'unknown' ? 'note-warn' : 'pane'">
      <strong>{{ message.text }}</strong
      ><template v-if="message.kind === 'item' && checked?.name"> · {{ checked.name }}</template
      ><template v-if="message.kind === 'item' && checked?.itemLevel"> · ilvl {{ checked.itemLevel }}</template>
    </p>
    <p v-if="error" class="error note-bad">{{ error }}</p>

    <ul v-if="matches.length" class="found">
      <li v-for="(m, i) in matches" :key="i">
        <span class="tier" :class="[tierClass(m.rank), { unknown: !m.tier }]"
          >{{ m.rank ? `T${m.rank}` : "T?" }}<span v-if="m.of" class="of">/{{ m.of }}</span></span
        >
        <span class="body">
          <span class="text" :class="{ abyssal: m.family.abyssal }"
            ><span v-if="m.family.abyssal" class="mark">◆ </span>{{ m.text.replace("\n", " · ") }}</span
          >
          <span class="detail">
            <template v-if="m.tier">{{ m.tier.text.replace("\n", " · ") }}<template v-if="m.roll !== undefined"> · {{ t("roll {pct}", { pct: pct(m.roll) }) }}</template></template>
            <template v-else-if="m.unsure">{{ t("The tier depends on the item.") }}</template>
            <template v-else>{{ t("The value read fits no tier: it may be misread.") }}</template>
            <template v-if="m.family.lord"> · {{ m.family.lord }}</template>
            <template v-if="m.tier && !m.family.abyssal && checked?.itemLevel && m.tier.level > checked.itemLevel">
              · {{ t("needs item level {n}", { n: m.tier.level }) }}</template
            >
          </span>
        </span>
      </li>
    </ul>
    <p v-else-if="read.target.base && !error" class="pane none">
      {{ t("No modifier of this item recognised on screen ({n} lines read).", { n: lines.length }) }}
    </p>

    <footer class="actions">
      <button @click="emit('back')">{{ t("Back to the item") }}</button>
      <button v-if="lines.length" class="quiet" @click="showLines = !showLines">
        {{ t(showLines ? "Hide the text read" : "Show the text read") }}
      </button>
    </footer>
    <pre v-if="showLines" class="pane raw">{{ lines.map((l) => l.text).join("\n") }}</pre>
  </section>
</template>

<style scoped>
.screen-read { display: flex; flex-direction: column; gap: 0.25em; }
.item-head { margin: 0; }
h2 { font-size: calc(var(--u) * 1.3); }
p { margin: 0; }
.experimental { font-size: calc(var(--u) * 0.87); }
.none { color: var(--text2); }
.found { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.15em; }
.found li { display: flex; gap: 0.6em; align-items: center; padding: 0.3em 0.7em; background: var(--pane); border-radius: 5px; }
.tier { min-width: 3.2em; }
.tier .of { font-weight: 400; font-size: 0.86em; }
.tier.unknown { border-style: dashed; color: var(--warn); }
.body { display: flex; flex-direction: column; }
.text { color: var(--current-mods); }
.text.abyssal, .mark { color: var(--abyssal); }
.detail { color: var(--muted); font-size: calc(var(--u) * 0.87); }
.actions { display: flex; gap: 0.25em; }
.actions button { padding: 0.5em 0.9em; }
.raw { margin: 0; max-height: 14em; overflow: auto; color: var(--text2); font: 400 calc(var(--u) * 0.84)/1.3 var(--font); white-space: pre-wrap; }
</style>
