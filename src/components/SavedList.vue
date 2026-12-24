<script lang="ts">
import type { SavedKind as Kind } from "../item/saved-work";
/** The work last saved or opened in this window, by kind: the same work isn't "unsaved". */
const KEPT: Partial<Record<Kind, { work: string; id: string }>> = {};
</script>

<script setup lang="ts">
// The crafts or trades saved by the user: save what is shown under a name, open, replace, rename,
// delete. One list for each kind, the same for Advanced Crafting and Advanced Trading. They stay in
// a file of this computer. Nothing is replaced, left or deleted without asking first.
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import AppIcon from "./AppIcon.vue";
import ConfirmStrip from "./ConfirmStrip.vue";
import { t } from "../i18n";
import { readEntry, SAVED_VERSION, type Problem, type SavedAbout, type SavedEntry } from "../item/saved-work";

const props = defineProps<{
  kind: Kind;
  /** The name suggested for what is shown. */
  suggested: string;
  /** What is shown, in the list's words; null when there is nothing to save yet. */
  about: SavedAbout | null;
  /** What is shown, for the file. */
  pack: () => unknown;
  /** What would be lost by opening something else, as a text to compare; "" for nothing. */
  work: () => string;
  /** Opens an entry; null when nothing can be read from it. */
  open: (entry: SavedEntry) => Promise<Problem[] | null>;
  /** The list shown from the start. */
  unfolded?: boolean;
  /** A saved entry is shown over the copied item: the button that goes back to it. */
  leave?: string;
}>();
const emit = defineEmits<{ layout: []; leave: [] }>();

/** Marks a text shown through t(). */
const say = (text: string) => text;
const TITLES = { trade: say("Saved trades") };
const SHOWN_WITHOUT_FILTER = 8;
const unfolded = ref(!!props.unfolded);
const entries = ref<SavedEntry[]>([]);
const unreadable = ref(0);
const source = ref("saved");
const error = ref("");
const done = ref("");
const problems = ref<Problem[]>([]);
const current = ref(KEPT[props.kind]?.id ?? "");
const filter = ref("");
/** The name typed; null: the suggested one. */
const typedName = ref<string | null>(null);
const name = computed(() => typedName.value ?? props.suggested);
const typed = (event: Event) => (event.target as HTMLInputElement).value;

async function refresh() {
  try {
    const list = await invoke<{ entries: unknown[]; unreadable: number; source: string }>("saved_list", { kind: props.kind });
    const read = (list?.entries ?? []).map(readEntry);
    entries.value = read.filter((e): e is SavedEntry => !!e).sort((a, b) => b.saved - a.saved);
    unreadable.value = (list?.unreadable ?? 0) + read.filter((e) => !e).length;
    source.value = list?.source ?? "saved";
  } catch (e) {
    error.value = t(String(e));
  }
}
let stop: (() => void) | undefined;
let gone = false;
async function follow() {
  try {
    // Another window, or an import, changed the list.
    const unlisten = await listen("saved-changed", refresh);
    if (gone) unlisten();
    else stop = unlisten;
  } catch {
    // The list still follows this window's own changes.
  }
}
onMounted(() => { refresh(); follow(); });
onUnmounted(() => { gone = true; stop?.(); });

const found = computed(() => {
  const words = filter.value.toLowerCase().split(/\s+/).filter(Boolean);
  return entries.value.filter((e) => words.every((w) => `${e.name} ${e.about.label}`.toLowerCase().includes(w)));
});
const lineOf = (e: SavedEntry) =>
  [
    e.about.label,
    e.saved ? new Date(e.saved).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "",
  ].filter(Boolean).join(" · ");

// --- Changes ------------------------------------------------------------------------------------
const busy = ref(false);
/** One action at a time; what it says stays until the next. */
async function run(action: () => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  error.value = done.value = "";
  asked.value = null;
  try {
    await action();
  } catch (e) {
    error.value = t(String(e));
  } finally {
    busy.value = false;
  }
}
const keep = (id: string) => { KEPT[props.kind] = { work: props.work(), id }; current.value = id; };
async function write(id: string, title: string) {
  // As it is now: it may change while the file is written.
  const work = props.work();
  const entry: SavedEntry = { id, kind: props.kind, name: title, saved: Date.now(), version: SAVED_VERSION, about: props.about!, data: props.pack() };
  await invoke("saved_put", { entry });
  KEPT[props.kind] = { work, id };
  current.value = id;
  await refresh();
}
const save = () =>
  run(async () => {
    const title = name.value.trim() || props.suggested;
    await write(crypto.randomUUID(), title);
    typedName.value = null;
    done.value = t("Saved: {name}", { name: title });
  });
const replace = (e: SavedEntry) =>
  run(async () => {
    await write(e.id, e.name);
    done.value = t("Replaced: {name}", { name: e.name });
  });
const remove = (e: SavedEntry) =>
  run(async () => {
    await invoke("saved_delete", { id: e.id });
    // What is shown is no longer saved anywhere.
    if (KEPT[props.kind]?.id === e.id) { delete KEPT[props.kind]; current.value = ""; }
    await refresh();
    done.value = t("Deleted: {name}", { name: e.name });
  });
const load = (e: SavedEntry) =>
  run(async () => {
    problems.value = [];
    const whole = readEntry(await invoke("saved_get", { id: e.id }));
    const said = whole && (await props.open(whole));
    if (!said) {
      error.value = t("{name} can't be opened: what it holds can't be read. It stays in the list, and nothing else changed.", { name: e.name });
      return;
    }
    keep(e.id);
    problems.value = said;
    done.value = t("Opened: {name}", { name: e.name });
  });
const leaveNow = () => {
  asked.value = null;
  problems.value = [];
  done.value = error.value = "";
  current.value = "";
  emit("leave");
};

// --- Asked first ----------------------------------------------------------------------------------
const asked = ref<{ what: "load" | "replace" | "delete" | "leave"; id: string } | null>(null);
const unsaved = () => { const work = props.work(); return !!work && work !== KEPT[props.kind]?.work; };
const askLoad = (e: SavedEntry) => { if (unsaved()) asked.value = { what: "load", id: e.id }; else load(e); };
const askLeave = () => { if (unsaved()) asked.value = { what: "leave", id: "" }; else leaveNow(); };
const question = (e: SavedEntry) =>
  asked.value?.what === "load" ? t("Open {name}? What is shown now isn't saved and will be lost.", { name: e.name })
  : asked.value?.what === "replace" ? t("Replace what {name} holds with what is shown now?", { name: e.name })
  : t("Delete {name}?", { name: e.name });
const action = () => (asked.value?.what === "load" ? t("Open without saving") : asked.value?.what === "replace" ? t("Replace") : t("Delete"));
function yes(e: SavedEntry) {
  const what = asked.value?.what;
  if (what === "load") load(e);
  else if (what === "replace") replace(e);
  else if (what === "delete") remove(e);
}

// --- Renaming -------------------------------------------------------------------------------------
const renaming = ref("");
const newName = ref("");
function askRename(e: SavedEntry) {
  asked.value = null;
  renaming.value = e.id;
  newName.value = e.name;
}
const rename = (e: SavedEntry) =>
  run(async () => {
    const title = newName.value.trim();
    if (title && title !== e.name) await invoke("saved_rename", { id: e.id, name: title });
    renaming.value = "";
    await refresh();
  });

watch([unfolded, entries, asked, renaming, error, done, problems, filter, unreadable], () => emit("layout"), { flush: "post" });
</script>

<template>
  <section class="saved">
    <div class="head">
      <button type="button" class="saved-toggle" :aria-expanded="unfolded" @click="unfolded = !unfolded">
        <AppIcon :name="unfolded ? 'chevron-down' : 'chevron-right'" /> {{ t(TITLES[kind]) }} ({{ entries.length }})
      </button>
      <button v-if="leave" type="button" class="leave" @click="askLeave">{{ leave }}</button>
    </div>
    <ConfirmStrip v-if="asked?.what === 'leave'" :question="t('Leave this craft? What is shown now isn\'t saved and will be lost.')" :action="t('Leave without saving')" @yes="leaveNow" @no="asked = null" />

    <p v-if="error" class="error note-bad" role="alert">{{ error }}</p>
    <p v-if="done" class="done" role="status">{{ done }}</p>
    <ul v-if="problems.length" class="problems"><li v-for="(p, i) in problems" :key="i">{{ t(p.text, p.vars) }}</li></ul>

    <div v-if="unfolded" class="pane body">
      <p v-if="source === 'backup'" class="problems">{{ t("The saved file was damaged: this is the copy made before its last change. The damaged file is kept as saved.broken.json.") }}</p>
      <p v-else-if="source === 'lost'" class="problems">{{ t("The saved file is damaged and has no copy: it is kept as saved.broken.json, and the list starts again.") }}</p>
      <form v-if="props.about" class="save" @submit.prevent="save">
        <input class="name" type="text" maxlength="120" :value="name" :aria-label="t('Name')" :placeholder="suggested" @input="typedName = typed($event)" />
        <button type="button" class="primary" :disabled="busy" @click="save">{{ t("Save") }}</button>
      </form>
      <input v-if="entries.length > SHOWN_WITHOUT_FILTER" class="search" type="search" :value="filter" :placeholder="t('Find a saved entry')" :aria-label="t('Find a saved entry')" @input="filter = typed($event)" />
      <p v-if="!entries.length" class="hint">{{ t("Nothing saved yet. What you save stays on this computer, in DabloonPoe's own file.") }}</p>
      <p v-else-if="!found.length" class="hint">{{ t("Nothing matches this search.") }}</p>
      <ul class="entries">
        <li v-for="e in found" :key="e.id" class="entry" :class="{ current: e.id === current }">
          <form v-if="renaming === e.id" class="save" @submit.prevent="rename(e)">
            <input class="new-name" type="text" maxlength="120" :value="newName" :aria-label="t('New name')" @input="newName = typed($event)" @keydown.esc.stop.prevent="renaming = ''" />
            <button type="button" class="rename-ok" :disabled="busy || !newName.trim()" @click="rename(e)">{{ t("Rename") }}</button>
            <button type="button" @click="renaming = ''">{{ t("Cancel") }}</button>
          </form>
          <template v-else>
            <span class="what"><strong>{{ e.name }}</strong><span class="hint">{{ lineOf(e) }}</span></span>
            <span class="buttons">
              <button type="button" class="open" :disabled="busy" @click="askLoad(e)">{{ t("Open") }}</button>
              <button v-if="props.about" type="button" class="replace" :disabled="busy" :title="t('Replace what it holds with what is shown now')" @click="asked = { what: 'replace', id: e.id }">{{ t("Replace") }}</button>
              <button type="button" class="rename" :disabled="busy" @click="askRename(e)">{{ t("Rename") }}</button>
              <button type="button" class="delete" :disabled="busy" @click="asked = { what: 'delete', id: e.id }">{{ t("Delete") }}</button>
            </span>
          </template>
          <ConfirmStrip v-if="asked?.id === e.id" :key="asked.what" class="ask" :question="question(e)" :action="action()" @yes="yes(e)" @no="asked = null" />
        </li>
      </ul>
      <p v-if="unreadable" class="hint">{{ t("{n} damaged entries of the file can't be shown. They are kept in it.", { n: unreadable }) }}</p>
    </div>
  </section>
</template>

<style scoped>
.saved { display: flex; flex-direction: column; gap: 0.15em; }
.head { display: flex; flex-wrap: wrap; align-items: center; gap: 0.25em; }
.saved-toggle { flex: 1; padding: 0.4em 0.95em; background: var(--pane); border-radius: 5px; }
.save { display: flex; flex: 1; gap: 0.35em; margin: 0.2em 0; }
.save input { flex: 1; min-width: 0; }
.search { width: 100%; margin: 0.2em 0; }
p { margin: 0.25em 0; font-size: calc(var(--u) * 0.93); line-height: 1.32; }
ul { list-style: none; margin: 0; padding: 0; }
.entries { max-height: 18em; overflow-y: auto; }
.entry { display: flex; flex-wrap: wrap; align-items: center; gap: 0.2em 0.5em; margin-top: 0.2em; padding: 0.35em 0.6em; border-radius: 5px; background: var(--raised); }
.entry.current { box-shadow: inset 0 0 0 1.5px var(--sel); }
.what { flex: 1 1 14em; min-width: 0; overflow-wrap: anywhere; }
.what strong { display: block; }
.hint { color: var(--muted); font-size: calc(var(--u) * 0.87); }
.buttons { display: flex; flex-wrap: wrap; gap: 0.25em; }
.buttons button { font-size: calc(var(--u) * 0.87); }
.entry .ask { flex: 1 1 100%; }
.done { padding: 0 0.95em; color: var(--good); font-weight: 600; }
.problems { padding: 0 0.95em; color: var(--warn); font-size: calc(var(--u) * 0.9); line-height: 1.3; }
.problems li::before { content: "⚠ "; }
</style>
