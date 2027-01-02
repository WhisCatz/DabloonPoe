<script setup lang="ts">
import AppIcon from "./AppIcon.vue";
import { computed, onMounted, onUnmounted, ref } from "vue";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { t } from "../i18n";
import {
  bindingFromKey,
  bindingFromMouse,
  DEFAULT_SHORTCUTS,
  getSettings,
  type KeyboardLayout,
  NO_BINDING,
  saveSettings,
  type Binding,
  type Settings,
  type ShortcutId,
} from "../settings";
import { findShortcutConflict } from "../regex-presets";

interface ShortcutRow {
  id: ShortcutId;
  name: string;
  help: string;
  /** Hold-type shortcut: a single key or button, modifiers alone allowed. */
  hold: boolean;
  /** Can be left without a key. */
  optional?: boolean;
}

const ROWS: ShortcutRow[] = [
  { id: "modCheck", name: "Mod check", help: "Show item modifiers in the overlay.", hold: false, optional: true },
  { id: "modCheckSticky", name: "Mod check (stays open)", help: "Show item modifiers and keep the overlay open.", hold: false, optional: true },
  { id: "tradeSearch", name: "Price check", help: "Price check the hovered item in the overlay.", hold: false, optional: true },
  { id: "tradeSite", name: "Search on trade site", help: "Open the hovered item's search in your browser.", hold: false, optional: true },
  { id: "compare", name: "Compare with my gear", help: "Compare the hovered item against your saved gear.", hold: false, optional: true },
  { id: "screenRead", name: "Screen read", help: "Read Rumours, Runeshape runes, or Well of Souls tiers.", hold: false, optional: true },
  { id: "expeditionCheatsheet", name: "Expedition cheatsheet", help: "Toggle the Expedition cheatsheet overlay.", hold: false, optional: true },
  { id: "pricingGuide", name: "Pricing quick guide", help: "Toggle the Pricing Quick Guide reminder overlay.", hold: false, optional: true },
  { id: "stashScan", name: "Scan stash tab", help: "Scan the open specialty stash tab for Stash Value.", hold: false, optional: true },
  { id: "closeOverlay", name: "Close overlay", help: "Close the active overlay.", hold: false },
  { id: "showWindow", name: "Open DabloonPoe window", help: "Show or focus the main window from anywhere.", hold: false, optional: true },
];

const settings = ref<Settings | null>(null);
/** Each shortcut has a main key and an alternate one (none by default): both do the same. */
type Slot = "main" | "alt";
const SLOTS: Slot[] = ["main", "alt"];
const recording = ref<{ id: ShortcutId; slot: Slot } | null>(null);
const message = ref<string | null>(null);
const filterQuery = ref("");
const filterMode = ref<"all" | "assigned" | "unassigned">("all");
const isRecording = (id: ShortcutId, slot: Slot) => recording.value?.id === id && recording.value.slot === slot;

function bindingOf(id: ShortcutId, slot: Slot): Binding {
  const s = settings.value;
  if (!s) return NO_BINDING;
  return slot === "main" ? s.shortcuts[id] : (s.altShortcuts?.[id] ?? NO_BINDING);
}

const hasAnyBinding = (id: ShortcutId) => !!(bindingOf(id, "main").code || bindingOf(id, "alt").code);

const visibleRows = computed(() => {
  const q = filterQuery.value.trim().toLowerCase();
  return ROWS.filter((row) => {
    if (filterMode.value === "assigned" && !hasAnyBinding(row.id)) return false;
    if (filterMode.value === "unassigned" && hasAnyBinding(row.id)) return false;
    if (!q) return true;
    return t(row.name).toLowerCase().includes(q) || t(row.help).toLowerCase().includes(q) || bindingOf(row.id, "main").label.toLowerCase().includes(q) || bindingOf(row.id, "alt").label.toLowerCase().includes(q);
  });
});

async function setBinding(id: ShortcutId, slot: Slot, binding: Binding) {
  if (!settings.value) return;
  const row = ROWS.find((r) => r.id === id)!;
  const clash = !row.hold ? findShortcutConflict(settings.value, binding, { kind: "builtin", id, slot }) : null;
  if (clash) {
    message.value = t('"{key}" is already used by "{name}".', { key: binding.label, name: t(clash) });
    return;
  }
  settings.value = await saveSettings(slot === "main" ? { shortcuts: { [id]: binding } } : { altShortcuts: { [id]: binding } });
  message.value = binding.code
    ? t("Saved: {name} = {key}", { name: t(row.name), key: binding.label })
    : t("{name}: no shortcut.", { name: t(row.name) });
  recording.value = null;
}

/** Names the accent keys, which type nothing by themselves. */
let layout: KeyboardLayout | undefined;
function onKeyDown(e: KeyboardEvent) {
  if (!recording.value) return;
  e.preventDefault();
  const { id, slot } = recording.value;
  const row = ROWS.find((r) => r.id === id)!;
  const binding = bindingFromKey(e, row.hold, layout);
  if (binding) setBinding(row.id, slot, binding);
}

function onMouseDown(e: MouseEvent) {
  if (!recording.value) return;
  if ((e.target as HTMLElement).closest("button")) return;
  e.preventDefault();
  const { id, slot } = recording.value;
  const row = ROWS.find((r) => r.id === id)!;
  const binding = bindingFromMouse(e, row.hold);
  if (binding) setBinding(row.id, slot, binding);
  else message.value = t("Plain left/right clicks need a modifier (Ctrl, Alt or Shift).");
}

const blockMouseNav = (e: MouseEvent) => (e.button === 3 || e.button === 4) && e.preventDefault();

function startRecording(id: ShortcutId, slot: Slot) {
  recording.value = { id, slot };
  message.value = t("Press a key or mouse button… (click again to cancel)");
}

function addSlotFor(id: ShortcutId): Slot {
  return bindingOf(id, "main").code ? "alt" : "main";
}

async function resetOverlayLayout() {
  if (!settings.value) return;
  settings.value = await saveSettings({ overlay: { scale: 1, position: null } });
  message.value = t("Overlay size and position reset.");
}

async function resetDefaults() {
  if (!settings.value) return;
  settings.value = await saveSettings({
    shortcuts: DEFAULT_SHORTCUTS,
    altShortcuts: Object.fromEntries(Object.keys(DEFAULT_SHORTCUTS).map((id) => [id, NO_BINDING])) as Settings["shortcuts"],
  });
  message.value = t("Shortcuts reset to defaults.");
}

const WINDOWS_KEYS: Record<string, string> = {
  KeyC: "copy",
  KeyV: "paste",
  KeyX: "cut",
  KeyA: "select all",
  KeyZ: "undo",
  KeyY: "redo",
};

function keyWarning(id: ShortcutId): string {
  return [...new Set(SLOTS.map((slot) => slotWarning(id, bindingOf(id, slot))).filter(Boolean))].join(" ");
}

function slotWarning(id: ShortcutId, b: Binding): string {
  const row = ROWS.find((r) => r.id === id);
  if (!row || row.hold || !b?.code || b.code.startsWith("Mouse")) return "";
  const mods = [...b.modifiers].sort().join("+");
  if (mods === "Ctrl" && WINDOWS_KEYS[b.code]) {
    return t('{key} is Windows\' "{action}" shortcut. Pick another key.', { key: b.label, action: t(WINDOWS_KEYS[b.code]) });
  }
  if (mods === "Alt+Ctrl" && b.code === "KeyC") {
    return t("{key} is the game's own item copy. Pick another key.", { key: b.label });
  }
  if (!["modCheck", "modCheckSticky", "tradeSearch", "tradeSite", "compare"].includes(id)) return "";
  if (b.modifiers.length) return "";
  return t("Add Ctrl, Alt, or Shift so {key} doesn't block the game.", { key: b.label });
}

let unlisten: UnlistenFn | undefined;
onMounted(async () => {
  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("mousedown", onMouseDown, true);
  window.addEventListener("mouseup", blockMouseNav, true);
  (navigator as { keyboard?: { getLayoutMap?: () => Promise<KeyboardLayout> } }).keyboard?.getLayoutMap?.().then((map) => (layout = map), () => {});
  settings.value = await getSettings();
  unlisten = await listen<Settings>("settings-changed", ({ payload }) => (settings.value = payload));
});
onUnmounted(() => {
  unlisten?.();
  window.removeEventListener("keydown", onKeyDown, true);
  window.removeEventListener("mousedown", onMouseDown, true);
  window.removeEventListener("mouseup", blockMouseNav, true);
});
</script>

<template>
  <section v-if="settings" class="shortcuts">
    <h2>{{ t("Shortcuts") }}</h2>

    <div class="settings-capsule">
      <div class="hotkey-toolbar">
        <input
          v-model="filterQuery"
          type="search"
          class="hotkey-filter"
          :placeholder="t('Filter shortcuts…')"
          :aria-label="t('Filter shortcuts')"
        />
        <div class="filter-pills">
          <button type="button" class="filter-pill" :class="{ active: filterMode === 'all' }" @click="filterMode = 'all'">{{ t("All") }}</button>
          <button type="button" class="filter-pill" :class="{ active: filterMode === 'assigned' }" @click="filterMode = 'assigned'">{{ t("Assigned") }}</button>
          <button type="button" class="filter-pill" :class="{ active: filterMode === 'unassigned' }" @click="filterMode = 'unassigned'">{{ t("Unassigned") }}</button>
        </div>
      </div>

      <div v-for="row in visibleRows" :key="row.id" class="setting-row hotkey-row">
        <div class="setting-info">
          <span class="setting-name">{{ t(row.name) }}</span>
          <span class="setting-desc">{{ t(row.help) }}</span>
          <span v-if="keyWarning(row.id)" class="warning">⚠ {{ keyWarning(row.id) }}</span>
        </div>

        <div class="setting-control hotkey-chips">
          <template v-for="slot in SLOTS" :key="slot">
            <span
              v-if="slot === 'main' || bindingOf(row.id, 'alt').code || isRecording(row.id, 'alt')"
              class="chip-wrap"
            >
              <button
                type="button"
                class="hotkey-chip"
                :class="{ recording: isRecording(row.id, slot), blank: !bindingOf(row.id, slot).code }"
                :title="t(isRecording(row.id, slot) ? 'Click to cancel' : 'Click, then press a key or mouse button')"
                @click="isRecording(row.id, slot) ? ((recording = null), (message = null)) : startRecording(row.id, slot)"
              >
                <span>{{ isRecording(row.id, slot) ? t("Press key…") : bindingOf(row.id, slot).code ? bindingOf(row.id, slot).label : t("Blank") }}</span>
                <span
                  v-if="(slot === 'alt' || row.optional) && bindingOf(row.id, slot).code && !isRecording(row.id, slot)"
                  class="chip-x"
                  role="button"
                  :title="t('Clear')"
                  :aria-label="t('Clear')"
                  @click.stop="setBinding(row.id, slot, NO_BINDING)"
                >
                  <AppIcon name="x" />
                </span>
              </button>
            </span>
          </template>

          <button
            v-if="!bindingOf(row.id, 'alt').code"
            type="button"
            class="hotkey-add"
            :title="t(bindingOf(row.id, 'main').code ? 'Add alternate shortcut' : 'Assign shortcut')"
            :aria-label="t(bindingOf(row.id, 'main').code ? 'Add alternate shortcut' : 'Assign shortcut')"
            @click="startRecording(row.id, addSlotFor(row.id))"
          >
            <AppIcon name="plus" />
          </button>
        </div>
      </div>

      <div v-if="!visibleRows.length" class="setting-row">
        <span class="setting-desc">{{ t("No shortcuts match this filter.") }}</span>
      </div>
    </div>

    <p v-if="message" class="message">{{ message }}</p>

    <div class="hotkey-footer">
      <button type="button" @click="resetDefaults">{{ t("Reset shortcuts") }}</button>
      <button type="button" @click="resetOverlayLayout">{{ t("Reset overlay size and position") }}</button>
    </div>
  </section>
</template>

<style scoped>
.hotkey-toolbar {
  display: flex;
  flex-direction: column;
  gap: 0.55em;
  padding: 0.8em 0.95em 0.7em;
  border-bottom: 1px solid var(--line);
}
.hotkey-filter { width: 100%; padding: 0.38em 0.7em; }
.filter-pills { display: flex; flex-wrap: wrap; gap: 0.35em; }
.filter-pill {
  padding: 0.2em 0.75em;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: transparent;
  color: var(--text2);
  font-size: calc(var(--u) * 0.84);
  font-weight: 600;
}
.filter-pill:hover { border-color: var(--line2); color: var(--text); }
.filter-pill.active {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--sel-ink);
}
.hotkey-chips { display: flex; align-items: center; gap: 0.4em; flex-wrap: wrap; justify-content: flex-end; }
.chip-wrap { display: inline-flex; }
.hotkey-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.35em;
  padding: 0.22em 0.7em;
  border-radius: 999px;
  border: 1px solid var(--line2);
  background: var(--field);
  color: var(--text);
  font-size: calc(var(--u) * 0.84);
  font-weight: 600;
  white-space: nowrap;
}
.hotkey-chip.blank {
  border-color: var(--line);
  background: var(--btn-off);
  color: var(--muted);
  font-weight: 500;
}
.hotkey-chip.recording {
  background: var(--sel);
  border-color: var(--sel);
  color: var(--sel-ink);
}
.chip-x {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  opacity: 0.72;
  margin-right: -0.2em;
}
.chip-x:hover { opacity: 1; }
.chip-x :deep(svg) { width: 0.85em; height: 0.85em; }
.hotkey-add {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.65em;
  height: 1.65em;
  padding: 0;
  border-radius: 50%;
  border: 1px solid var(--line2);
  background: transparent;
  color: var(--muted);
}
.hotkey-add:hover { color: var(--text); border-color: var(--text2); background: var(--btn-off); }
.hotkey-add :deep(svg) { width: 0.9em; height: 0.9em; }
.warning { color: var(--warn); font-size: calc(var(--u) * 0.82); margin-top: 0.15em; }
.hotkey-footer { display: flex; flex-wrap: wrap; gap: 0.5em; margin-top: 0.8em; }
</style>
