<script setup lang="ts">
// Regex presets settings under Core features in OptionsPanel.
import { onMounted, onUnmounted, ref } from "vue";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import AppIcon from "./AppIcon.vue";
import { t } from "../i18n";
import {
  bindingFromKey,
  bindingFromMouse,
  getSettings,
  NO_BINDING,
  saveSettings,
  type Binding,
  type KeyboardLayout,
  type RegexPreset,
  type Settings,
} from "../settings";
import {
  emptyRegexPreset,
  findShortcutConflict,
  REGEX_MAX_CHARS,
  regexLengthState,
  regexPresetDisplayName,
  regexShortcutWarning,
} from "../regex-presets";

const settings = ref<Settings | null>(null);
const presets = ref<RegexPreset[]>([]);
const recordingIndex = ref<number | null>(null);
const message = ref<string | null>(null);
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let layout: KeyboardLayout | undefined;

function syncFromSettings(s: Settings) {
  settings.value = s;
  const incoming = s.regexPresets?.length ? s.regexPresets : [emptyRegexPreset()];
  presets.value = incoming.map((p) => ({
    name: p.name ?? "",
    pattern: p.pattern ?? "",
    shortcut: p.shortcut ? { ...p.shortcut, modifiers: [...p.shortcut.modifiers] } : { ...NO_BINDING, modifiers: [] },
  }));
}

async function persistNow() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (!settings.value) return;
  const payload = presets.value.map((p) => ({
    name: p.name,
    pattern: p.pattern,
    shortcut: p.shortcut,
  }));
  settings.value = await saveSettings({ regexPresets: payload });
}

function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    void persistNow();
  }, 220);
}

function onNameInput(index: number, e: Event) {
  presets.value[index].name = (e.target as HTMLInputElement).value;
  scheduleSave();
}

function onPatternInput(index: number, e: Event) {
  presets.value[index].pattern = (e.target as HTMLInputElement).value;
  scheduleSave();
}

async function addPreset() {
  presets.value.push(emptyRegexPreset());
  message.value = null;
  await persistNow();
}

async function removeOrClearPreset(index: number) {
  if (recordingIndex.value === index) recordingIndex.value = null;
  else if (recordingIndex.value !== null && recordingIndex.value > index) recordingIndex.value -= 1;

  if (presets.value.length <= 1) {
    presets.value[0] = emptyRegexPreset();
    message.value = t("Regex cleared.");
  } else {
    presets.value.splice(index, 1);
    message.value = t("Regex removed.");
  }
  await persistNow();
}

function startRecording(index: number) {
  recordingIndex.value = index;
  message.value = t("Press a key or mouse button… (click again to cancel)");
}

async function setPresetBinding(index: number, binding: Binding) {
  if (!settings.value) return;
  const currentState: Settings = { ...settings.value, regexPresets: presets.value };
  const conflict = findShortcutConflict(currentState, binding, { kind: "regex", index });
  if (conflict) {
    message.value = t('"{key}" is already used by "{name}".', { key: binding.label, name: t(conflict) });
    return;
  }
  presets.value[index].shortcut = binding;
  recordingIndex.value = null;
  await persistNow();
  const label = regexPresetDisplayName(presets.value[index], index);
  message.value = binding.code
    ? t("Saved: {name} = {key}", { name: label, key: binding.label })
    : t("{name}: no shortcut.", { name: label });
}

function onKeyDown(e: KeyboardEvent) {
  if (recordingIndex.value === null) return;
  e.preventDefault();
  const binding = bindingFromKey(e, false, layout);
  if (binding) void setPresetBinding(recordingIndex.value, binding);
}

function onMouseDown(e: MouseEvent) {
  if (recordingIndex.value === null) return;
  if ((e.target as HTMLElement).closest("button")) return;
  e.preventDefault();
  const binding = bindingFromMouse(e, false);
  if (binding) void setPresetBinding(recordingIndex.value, binding);
  else message.value = t("Plain left/right clicks need a modifier (Ctrl, Alt or Shift).");
}

const blockMouseNav = (e: MouseEvent) => (e.button === 3 || e.button === 4) && e.preventDefault();

let unlisten: UnlistenFn | undefined;
onMounted(async () => {
  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("mousedown", onMouseDown, true);
  window.addEventListener("mouseup", blockMouseNav, true);
  (navigator as { keyboard?: { getLayoutMap?: () => Promise<KeyboardLayout> } }).keyboard?.getLayoutMap?.().then(
    (map) => (layout = map),
    () => {},
  );
  syncFromSettings(await getSettings());
  unlisten = await listen<Settings>("settings-changed", ({ payload }) => {
    if (!saveTimer) syncFromSettings(payload);
  });
});

onUnmounted(() => {
  if (saveTimer) void persistNow();
  unlisten?.();
  window.removeEventListener("keydown", onKeyDown, true);
  window.removeEventListener("mousedown", onMouseDown, true);
  window.removeEventListener("mouseup", blockMouseNav, true);
});
</script>

<template>
  <section v-if="settings" class="regex-settings">
    <h2>{{ t("Regex") }}</h2>
    <p class="regex-intro">
      {{ t("Save PoE2 vendor or stash highlight regexes with custom shortcuts. Pressing a shortcut in-game focuses the search box (Ctrl+F), pastes the regex, and restores your clipboard.") }}
    </p>

    <div class="settings-capsule">
      <div v-for="(preset, index) in presets" :key="index" class="regex-row">
        <div class="regex-head">
          <input
            type="text"
            class="regex-name"
            :value="preset.name"
            :placeholder="t('Name (optional, e.g. Vendor, Waystones)')"
            :aria-label="t('Regex name')"
            @input="onNameInput(index, $event)"
            @blur="persistNow"
          />

          <div class="regex-actions">
            <button
              type="button"
              class="hotkey-chip"
              :class="{ recording: recordingIndex === index, blank: !preset.shortcut.code }"
              :title="t(recordingIndex === index ? 'Click to cancel' : 'Click, then press a key or mouse button')"
              @click="recordingIndex === index ? ((recordingIndex = null), (message = null)) : startRecording(index)"
            >
              <span>{{ recordingIndex === index ? t("Press key…") : preset.shortcut.code ? preset.shortcut.label : t("Set shortcut") }}</span>
              <span
                v-if="preset.shortcut.code && recordingIndex !== index"
                class="chip-x"
                role="button"
                :title="t('Clear shortcut')"
                :aria-label="t('Clear shortcut')"
                @click.stop="setPresetBinding(index, { ...NO_BINDING, modifiers: [] })"
              >
                <AppIcon name="x" />
              </span>
            </button>

            <button
              type="button"
              class="icon-btn"
              :title="presets.length <= 1 ? t('Clear regex') : t('Remove regex')"
              :aria-label="presets.length <= 1 ? t('Clear regex') : t('Remove regex')"
              @click="removeOrClearPreset(index)"
            >
              <AppIcon name="trash-2" />
            </button>
          </div>
        </div>

        <div class="regex-body">
          <input
            type="text"
            class="regex-pattern"
            spellcheck="false"
            autocomplete="off"
            :value="preset.pattern"
            :placeholder="t('Paste regex here…')"
            :aria-label="t('Regex pattern')"
            @input="onPatternInput(index, $event)"
            @blur="persistNow"
          />
          <span
            class="regex-count"
            :class="regexLengthState(preset.pattern)"
            :title="t('PoE2 vendor and stash search boxes accept up to 250 characters.')"
          >
            {{ preset.pattern.length }} / {{ REGEX_MAX_CHARS }}
          </span>
        </div>

        <p v-if="regexLengthState(preset.pattern) === 'over'" class="regex-warn over">
          {{ t("Over PoE2's 250-character limit — the end of this regex will be cut off in-game.") }}
        </p>
        <p v-else-if="regexLengthState(preset.pattern) === 'near'" class="regex-warn near">
          {{ t("Near PoE2's 250-character limit.") }}
        </p>
        <p v-if="regexShortcutWarning(preset.shortcut)" class="regex-warn near">
          ⚠ {{ regexShortcutWarning(preset.shortcut) }}
        </p>
      </div>
    </div>

    <p v-if="message" class="message">{{ message }}</p>

    <div class="regex-footer">
      <button type="button" class="add-btn" @click="addPreset">
        <AppIcon name="plus" />
        <span>{{ t("Add regex") }}</span>
      </button>
    </div>
  </section>
</template>

<style scoped>
.regex-settings {
  display: flex;
  flex-direction: column;
  gap: 0.55em;
}
.regex-intro {
  margin: 0;
  color: var(--muted);
  font-size: calc(var(--u) * 0.86);
  line-height: 1.4;
}
.regex-row {
  display: flex;
  flex-direction: column;
  gap: 0.45em;
  padding: 0.8em 0.95em;
  border-bottom: 1px solid var(--line);
}
.regex-row:last-child {
  border-bottom: none;
}
.regex-head {
  display: flex;
  align-items: center;
  gap: 0.55em;
  flex-wrap: wrap;
}
.regex-name {
  flex: 1 1 12em;
  min-width: 0;
  padding: 0.3em 0.6em;
  font-size: calc(var(--u) * 0.88);
}
.regex-actions {
  display: inline-flex;
  align-items: center;
  gap: 0.4em;
  flex-shrink: 0;
}
.regex-body {
  display: flex;
  align-items: center;
  gap: 0.5em;
}
.regex-pattern {
  flex: 1 1 auto;
  min-width: 0;
  padding: 0.38em 0.65em;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: calc(var(--u) * 0.84);
}
.regex-count {
  flex-shrink: 0;
  font-size: calc(var(--u) * 0.78);
  font-variant-numeric: tabular-nums;
  color: var(--muted);
  min-width: 4.8em;
  text-align: right;
}
.regex-count.near {
  color: var(--warn);
}
.regex-count.over {
  color: var(--bad);
  font-weight: 600;
}
.regex-warn {
  margin: 0;
  font-size: calc(var(--u) * 0.8);
  line-height: 1.35;
}
.regex-warn.near {
  color: var(--warn);
}
.regex-warn.over {
  color: var(--bad);
}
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
.chip-x:hover {
  opacity: 1;
}
.chip-x :deep(svg) {
  width: 0.85em;
  height: 0.85em;
}
.icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.85em;
  height: 1.85em;
  padding: 0;
  border-radius: 4px;
  border: 1px solid var(--line);
  background: transparent;
  color: var(--muted);
}
.icon-btn:hover {
  color: var(--bad);
  border-color: var(--bad);
  background: var(--btn-off);
}
.icon-btn :deep(svg) {
  width: 0.95em;
  height: 0.95em;
}
.message {
  margin: 0.1em 0 0;
  font-size: calc(var(--u) * 0.84);
  color: var(--text2);
}
.regex-footer {
  display: flex;
  align-items: center;
  gap: 0.5em;
  margin-top: 0.25em;
}
.add-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.35em;
}
.add-btn :deep(svg) {
  width: 0.95em;
  height: 0.95em;
}
</style>
