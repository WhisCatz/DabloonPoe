<script setup lang="ts">
// Build profile: manage profiles, apply archetype/ascendancy presets, and share or import codes / PoB2.
import { computed, onMounted, onUnmounted, ref } from "vue";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { applyChanges, getSettings, saveSettings, type Changes, type MapProfile, type Settings } from "../settings";
import { activeProfile, isDefaultMarketProfile, resolveProfileRules, withProfile } from "../profiles";
import { NO_RULES, type ItemRules } from "../item/item-rules";
import {
  ASCENDANCY_PICKS,
  META_PRESET_DATA,
  STAT_PRESETS,
  applyPreset,
  decodeProfileCode,
  encodeProfileCode,
  importPob2Code,
} from "../item/stat-ranking";
import { t } from "../i18n";

const settings = ref<Settings | null>(null);
const selectedPreset = ref("market");
const selectedAscendancy = ref("");
const importPanel = ref<"none" | "code" | "pob2">("none");
const importInput = ref("");
const importStatus = ref<{ ok: boolean; text: string } | null>(null);
const copyDone = ref(false);
const deleteArmed = ref(false);
let disarmTimer: number | undefined;

const check = computed(() => settings.value!.mapCheck);
const profile = computed(() => activeProfile(check.value));
const usingDefaultMarket = computed(() => isDefaultMarketProfile(profile.value));
const rules = computed<ItemRules>(() => resolveProfileRules(profile.value));

async function save(changes: Changes<Settings>) {
  if (settings.value) settings.value = applyChanges(settings.value, changes);
  await saveSettings(changes);
}

async function saveRules(next: ItemRules) {
  if (!settings.value) return;
  await save({ mapCheck: { profiles: withProfile(check.value, { ...profile.value, items: next }).profiles } });
}

const pick = async (index: number) => {
  deleteArmed.value = false;
  await save({ mapCheck: { active: index } });
};

async function addProfile(copy: boolean) {
  if (!settings.value) return;
  const name = t("Profile {n}", { n: check.value.profiles.length + 1 });
  const p = profile.value;
  const fresh: MapProfile = copy
    ? { name, brick: [...(p.brick ?? [])], danger: [...p.danger], wanted: [...p.wanted], items: { ...(p.items ?? NO_RULES), rules: [...(p.items?.rules ?? [])] } }
    : { name, brick: [], danger: [], wanted: [], items: { ...NO_RULES, rules: [] } };
  await save({ mapCheck: { profiles: [...check.value.profiles, fresh], active: check.value.profiles.length } });
}

async function renameProfile(name: string) {
  const trimmed = name.trim();
  if (trimmed && settings.value) {
    await save({ mapCheck: { profiles: withProfile(check.value, { ...profile.value, name: trimmed }).profiles } });
  }
}

async function removeProfile() {
  if (!settings.value || check.value.profiles.length < 2) return;
  window.clearTimeout(disarmTimer);
  if (!deleteArmed.value) {
    deleteArmed.value = true;
    disarmTimer = window.setTimeout(() => (deleteArmed.value = false), 4000);
    return;
  }
  deleteArmed.value = false;
  const index = Math.min(check.value.active, check.value.profiles.length - 1);
  await save({ mapCheck: { profiles: check.value.profiles.filter((_, i) => i !== index), active: 0 } });
}

async function resetToMarket() {
  await saveRules({ mode: "exceptions", preset: "market", rules: [] });
}

async function applySelectedPreset(mode: "replace" | "merge") {
  const id = selectedAscendancy.value || selectedPreset.value;
  if (!id) return;
  if (mode === "replace" && id === "market") {
    await resetToMarket();
    return;
  }
  await saveRules(applyPreset(rules.value, id, mode));
}

async function copyShareCode() {
  try {
    const code = encodeProfileCode(profile.value.name, rules.value);
    await navigator.clipboard.writeText(code);
    copyDone.value = true;
    window.setTimeout(() => (copyDone.value = false), 2200);
  } catch {
    importPanel.value = "code";
    importInput.value = encodeProfileCode(profile.value.name, rules.value);
    importStatus.value = { ok: true, text: "Clipboard unavailable — copy the share code above." };
  }
}

function toggleImport(panel: "code" | "pob2") {
  importPanel.value = importPanel.value === panel ? "none" : panel;
  importInput.value = "";
  importStatus.value = null;
}

async function runImport(mode: "replace" | "merge") {
  importStatus.value = null;
  try {
    if (importPanel.value === "code") {
      const decoded = decodeProfileCode(importInput.value);
      const next: ItemRules = mode === "replace"
        ? decoded.rules
        : {
            mode: rules.value.mode === "perType" ? "perType" : "exceptions",
            preset: "custom",
            rules: [...rules.value.rules, ...decoded.rules.rules.filter((r) => !rules.value.rules.some((e) => e.type === r.type && e.itemClass === r.itemClass))],
          };
      await saveRules(next);
      importStatus.value = { ok: true, text: `Imported "${decoded.name}" (${decoded.rules.rules.length} rules).` };
      importInput.value = "";
    } else if (importPanel.value === "pob2") {
      const res = await importPob2Code(importInput.value);
      await saveRules(res.rules);
      importStatus.value = { ok: true, text: res.summary };
      importInput.value = "";
    }
  } catch (e) {
    importStatus.value = { ok: false, text: e instanceof Error ? e.message : String(e) };
  }
}

let unlisten: UnlistenFn | undefined;
onMounted(async () => {
  settings.value = await getSettings();
  unlisten = await listen<Settings>("settings-changed", ({ payload }) => (settings.value = payload));
});
onUnmounted(() => {
  unlisten?.();
  window.clearTimeout(disarmTimer);
});
</script>

<template>
  <section v-if="settings" class="build-profile-settings">
    <h2>{{ t("Build profile") }}</h2>

    <h3 class="settings-group-title">{{ t("Profile") }}</h3>
    <div class="settings-capsule">
      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-name">{{ t("Active profile") }}</span>
          <span class="setting-desc">{{ t("Used for stat rankings, Gear Score, and auto-ticked mods.") }}</span>
        </div>
        <div class="setting-control">
          <select :value="Math.min(check.active, check.profiles.length - 1)" :aria-label="t('Active profile')" @change="pick(Number(($event.target as HTMLSelectElement).value))">
            <option v-for="(p, i) in check.profiles" :key="i" :value="i">{{ p.name }}</option>
          </select>
        </div>
      </div>

      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-name">{{ t("Profile name") }}</span>
          <span class="setting-desc">{{ t("Rename, duplicate, or delete the selected profile.") }}</span>
        </div>
        <div class="setting-control profile-actions">
          <input class="rename" :value="profile.name" :aria-label="t('Profile name')" @change="renameProfile(($event.target as HTMLInputElement).value)" />
          <button type="button" class="small" @click="addProfile(false)">{{ t("New") }}</button>
          <button type="button" class="small" @click="addProfile(true)">{{ t("Copy") }}</button>
          <button type="button" class="small" :disabled="check.profiles.length < 2" :class="{ armed: deleteArmed }" @click="removeProfile">
            {{ deleteArmed ? t("Confirm") : t("Delete") }}
          </button>
        </div>
      </div>
    </div>

    <h3 class="settings-group-title">{{ t("Presets") }}</h3>
    <div class="settings-capsule">
      <div class="setting-row stack">
        <div class="setting-info">
          <div class="preset-head">
            <span class="setting-name">{{ t("Starter presets") }}</span>
            <span v-if="usingDefaultMarket" class="preset-tag">{{ t("Market Value ({league})", { league: META_PRESET_DATA.league }) }}</span>
            <span v-else-if="rules.preset && rules.preset !== 'none' && rules.preset !== 'custom'" class="preset-tag">{{ t("Preset: {id}", { id: rules.preset }) }}</span>
          </div>
          <span class="setting-desc">{{ STAT_PRESETS.find((p) => p.id === selectedPreset)?.shortDesc }}</span>
        </div>
        <div class="setting-control preset-controls">
          <select v-model="selectedPreset" :aria-label="t('Archetype preset')" @change="selectedAscendancy = ''">
            <option v-for="p in STAT_PRESETS" :key="p.id" :value="p.id">{{ p.name }}</option>
          </select>
          <select v-model="selectedAscendancy" :aria-label="t('Ascendancy preset')">
            <option value="">{{ t("Ascendancy (optional)…") }}</option>
            <option v-for="a in ASCENDANCY_PICKS" :key="a.id" :value="a.id">{{ a.name }}</option>
          </select>
          <button type="button" class="small" :title="t('Replace this profile with the chosen preset')" @click="applySelectedPreset('replace')">{{ t("Apply") }}</button>
          <button type="button" class="small" :title="t('Stack onto current rules, keeping higher tiers')" @click="applySelectedPreset('merge')">{{ t("Merge") }}</button>
        </div>
      </div>
    </div>

    <h3 class="settings-group-title">{{ t("Share & import") }}</h3>
    <div class="settings-capsule">
      <div class="setting-row stack">
        <div class="setting-info">
          <span class="setting-name">{{ t("Share codes & PoB2") }}</span>
          <span class="setting-desc">{{ t("Copy a DabloonPoe share code or import rankings from a code or Path of Building 2.") }}</span>
        </div>
        <div class="setting-control share-controls">
          <button type="button" class="small" @click="copyShareCode">{{ copyDone ? t("Copied!") : t("Copy share code") }}</button>
          <button type="button" class="small" :class="{ active: importPanel === 'code' }" @click="toggleImport('code')">{{ t("Import code") }}</button>
          <button type="button" class="small" :class="{ active: importPanel === 'pob2' }" @click="toggleImport('pob2')">{{ t("Import PoB2") }}</button>
        </div>

        <div v-if="importPanel !== 'none'" class="import-box">
          <textarea
            v-model="importInput"
            rows="2"
            :placeholder="importPanel === 'code' ? t('Paste a DBP1:… DabloonPoe share code') : t('Paste a Path of Building 2 export string or XML')"
          />
          <div class="import-actions">
            <button type="button" class="small" :disabled="!importInput.trim()" @click="runImport('replace')">{{ t("Import (replace)") }}</button>
            <button v-if="importPanel === 'code'" type="button" class="small" :disabled="!importInput.trim()" @click="runImport('merge')">{{ t("Import (merge)") }}</button>
            <button type="button" class="small" @click="importPanel = 'none'">{{ t("Close") }}</button>
          </div>
          <p v-if="importStatus" class="setting-desc" :class="{ err: !importStatus.ok, ok: importStatus.ok }">{{ importStatus.text }}</p>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.build-profile-settings { display: flex; flex-direction: column; }
.profile-actions { flex-wrap: wrap; gap: 0.35em; }
.rename { width: 10.5em; }
.preset-head { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5em; }
.preset-tag { font-size: calc(var(--u) * 0.8); padding: 0.08em 0.5em; border-radius: 999px; background: color-mix(in srgb, var(--accent) 16%, var(--pane)); color: var(--accent); border: 1px solid color-mix(in srgb, var(--accent) 45%, transparent); }
.preset-controls, .share-controls { flex-wrap: wrap; gap: 0.4em; }
.import-box { display: flex; flex-direction: column; gap: 0.4em; margin-top: 0.25em; }
.import-box textarea { width: 100%; box-sizing: border-box; resize: vertical; background: var(--field); color: var(--text); border: 1px solid var(--line); border-radius: 6px; padding: 0.4em 0.55em; font-family: inherit; font-size: calc(var(--u) * 0.88); }
.import-actions { display: flex; flex-wrap: wrap; gap: 0.35em; }
.ok { color: var(--good); }
.err { color: var(--bad); }
</style>
