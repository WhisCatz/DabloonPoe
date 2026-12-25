<script setup lang="ts">
import AppIcon from "./AppIcon.vue";
import { onMounted, onUnmounted, ref } from "vue";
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
  { id: "modCheck", name: "Mod check", help: "Copies the hovered item and shows the overlay.", hold: false },
  {
    id: "modCheckSticky",
    name: "Mod check (stays open)",
    help: "Same, but the overlay stays open when the mouse moves away: no key to hold.",
    hold: false,
    optional: true,
  },
  {
    id: "screenRead",
    name: "Read the screen (experimental)",
    help: "For what can't be copied: the tiers of the Well of Souls' options, the prices of the Runeshape tome's runes. Nothing is sent to the game. Turn it on or off in Options → Experimental.",
    hold: false,
    optional: true,
  },
  {
    id: "tradeSearch",
    name: "Price check",
    help: "Copies the hovered item and shows the price check in the overlay: tick what to search, then open it on the trade site.",
    hold: false,
    optional: true,
  },
  {
    id: "tradeSite",
    name: "Search on the trade site",
    help: "Copies the hovered item and opens its search straight on the official trade site, in your browser, with the price check's usual ticks.",
    hold: false,
    optional: true,
  },
  {
    id: "compare",
    name: "Compare with my gear",
    help: "Copies the hovered item and compares it with the one you saved as yours (\"This is my gear\" on an item). Not set by default: the Compare button on the item does the same.",
    hold: false,
    optional: true,
  },
  {
    id: "advancedTrading",
    name: "Advanced Trading",
    help: "Copies the hovered item and opens every filter of the trade site, filled from it; with no item under the cursor, an empty search. Nothing is searched until you press Search. Not set by default: the button in the price check does the same.",
    hold: false,
    optional: true,
  },
  {
    id: "expeditionCheatsheet",
    name: "Expedition cheatsheet",
    help: "Toggles the Expedition cheatsheet (Rumors, Unique Maps, Bosses, Sagas, and quick notes) in the overlay. Not set by default.",
    hold: false,
    optional: true,
  },
  { id: "keepOpen", name: "Keep overlay open (hold)", help: "Hold it, or the mod check key, while moving the mouse away.", hold: true },
  { id: "closeOverlay", name: "Close overlay", help: "Only active while the overlay is shown.", hold: false },
  {
    id: "showWindow",
    name: "Open the DabloonPoe window",
    help: "Works anywhere, even outside the game, and the key keeps working in other apps and in the game. Not set by default.",
    hold: false,
    optional: true,
  },
];

const settings = ref<Settings | null>(null);
/** Each shortcut has a main key and an alternate one (none by default): both do the same. */
type Slot = "main" | "alt";
const SLOTS: Slot[] = ["main", "alt"];
const recording = ref<{ id: ShortcutId; slot: Slot } | null>(null);
const message = ref<string | null>(null);
const isRecording = (id: ShortcutId, slot: Slot) => recording.value?.id === id && recording.value.slot === slot;

function bindingOf(id: ShortcutId, slot: Slot): Binding {
  const s = settings.value;
  if (!s) return NO_BINDING;
  return slot === "main" ? s.shortcuts[id] : (s.altShortcuts?.[id] ?? NO_BINDING);
}

async function setBinding(id: ShortcutId, slot: Slot, binding: Binding) {
  if (!settings.value) return;
  const row = ROWS.find((r) => r.id === id)!;
  // The same key twice: another shortcut's, or this one's other slot.
  let clash: ShortcutRow | undefined;
  if (!row.hold && binding.code !== "") {
    for (const r of ROWS) {
      for (const s of SLOTS) {
        if (!clash && !r.hold && !(r.id === id && s === slot) && bindingOf(r.id, s).label === binding.label) clash = r;
      }
    }
  }
  if (clash) {
    message.value = t('"{key}" is already used by "{name}".', { key: binding.label, name: t(clash.name) });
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
  // The record button's own click starts recording; ignore clicks on buttons.
  if ((e.target as HTMLElement).closest("button")) return;
  e.preventDefault();
  const { id, slot } = recording.value;
  const row = ROWS.find((r) => r.id === id)!;
  const binding = bindingFromMouse(e, row.hold);
  if (binding) setBinding(row.id, slot, binding);
  else message.value = t("Plain left/right clicks need a modifier (Ctrl, Alt or Shift).");
}

/** Mouse back/forward would otherwise navigate the page. */
const blockMouseNav = (e: MouseEvent) => (e.button === 3 || e.button === 4) && e.preventDefault();

function startRecording(id: ShortcutId, slot: Slot) {
  recording.value = { id, slot };
  message.value = t("Press a key or mouse button… (click the key again to cancel)");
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

/** Windows' own editing shortcuts: the game chat and other tools (Exiled Exchange pastes its chat commands with Ctrl + V) use them. */
const WINDOWS_KEYS: Record<string, string> = {
  KeyC: "copy",
  KeyV: "paste",
  KeyX: "cut",
  KeyA: "select all",
  KeyZ: "undo",
  KeyY: "redo",
};

/**
 * Warns under a shortcut that will get in the way: one of Windows' own shortcuts (Ctrl + V…),
 * the game's item copy, or (crafting shortcuts) a key without Ctrl, Alt or Shift, which the game
 * and other tools stop getting while the game is in front.
 */
function keyWarning(id: ShortcutId): string {
  return [...new Set(SLOTS.map((slot) => slotWarning(id, bindingOf(id, slot))).filter(Boolean))].join(" ");
}

function slotWarning(id: ShortcutId, b: Binding): string {
  const row = ROWS.find((r) => r.id === id);
  if (!row || row.hold || !b?.code || b.code.startsWith("Mouse")) return "";
  const mods = [...b.modifiers].sort().join("+");
  if (mods === "Ctrl" && WINDOWS_KEYS[b.code]) {
    return t(
      "{key} is Windows' own \"{action}\" shortcut: while the game is in front, DabloonPoe would take it from the game chat and from other tools (Exiled Exchange pastes its chat commands, like /hideout, with Ctrl + V). Pick another key.",
      { key: b.label, action: t(WINDOWS_KEYS[b.code]) },
    );
  }
  if (mods === "Alt+Ctrl" && b.code === "KeyC") {
    return t("{key} is the game's own item copy, which DabloonPoe sends itself. Pick another key.", { key: b.label });
  }
  if (!["modCheck", "modCheckSticky", "tradeSearch", "tradeSite", "compare"].includes(id)) return "";
  if (b.modifiers.length) return "";
  const known = b.code === "F5" ? t(" Exiled Exchange uses F5 to go to your hideout.") : "";
  return t(
    "While the game is in front, {key} is kept for this shortcut: the game and other tools (Exiled Exchange…) no longer receive it. GGG's rules allow one action in the game per key press, and this one already copies the item. Add Ctrl, Alt or Shift to avoid that.{known}",
    { key: b.label, known },
  );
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
    <p class="tip">
      {{ t("Tip: use keys that no other overlay or tool already uses (Exiled Exchange, Path of Building…). Two programs listening to the same key can get in each other's way.") }}
    </p>
    <table>
      <thead>
        <tr>
          <th></th>
          <th>{{ t("Main") }}</th>
          <th>{{ t("Alternate") }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in ROWS" :key="row.id">
          <td>
            <div class="name">{{ t(row.name) }}</div>
            <div class="help">{{ t(row.help) }}</div>
            <div v-if="keyWarning(row.id)" class="warning">⚠ {{ keyWarning(row.id) }}</div>
          </td>
          <td v-for="slot in SLOTS" :key="slot" class="binding">
            <div class="slot">
              <button
                class="key"
                :class="{ recording: isRecording(row.id, slot), unset: !bindingOf(row.id, slot).code }"
                :title="t(isRecording(row.id, slot) ? 'Click to cancel' : 'Click, then press the new key or mouse button')"
                @click="isRecording(row.id, slot) ? ((recording = null), (message = null)) : startRecording(row.id, slot)"
              >
                {{ isRecording(row.id, slot) ? t("Press a key…") : bindingOf(row.id, slot).code ? bindingOf(row.id, slot).label : t("None") }}
              </button>
              <button
                v-if="(slot === 'alt' || row.optional) && bindingOf(row.id, slot).code && !isRecording(row.id, slot)"
                class="clear"
                :title="t('Clear')"
                :aria-label="t('Clear')"
                @click="setBinding(row.id, slot, NO_BINDING)"
              >
                <AppIcon name="x" />
              </button>
            </div>
          </td>
        </tr>
      </tbody>
    </table>
    <p v-if="message" class="message">{{ message }}</p>
    <button class="reset" @click="resetDefaults">{{ t("Reset shortcuts") }}</button>
    <button class="reset" @click="resetOverlayLayout">{{ t("Reset overlay size and position") }}</button>
  </section>
</template>

<style scoped>
table { border-collapse: collapse; width: 100%; }
td { padding: 0.45em 0.6em 0.45em 0; border-bottom: 1px solid var(--line); vertical-align: middle; }
th { text-align: left; color: var(--muted); font-weight: 600; font-size: 0.88em; padding: 0 0.6em 0.2em 0; }
.warning { color: var(--warn); font-size: calc(var(--u) * 0.88); margin-top: 0.2em; }
.binding { width: 10.5em; }
.slot { display: flex; align-items: center; gap: 0.25em; }
.key { min-width: 8.4em; white-space: nowrap; }
.key.recording, .key.recording:hover:not(:disabled) { background: var(--sel); color: var(--sel-ink); }
.key.unset:not(.recording) { font-style: italic; font-weight: 400; background: var(--btn-off); box-shadow: inset 0 0 0 1px var(--line); }
.clear { padding: 0.32em 0.5em; }
.reset { margin: 0.6em 0.5em 0 0; }
</style>
