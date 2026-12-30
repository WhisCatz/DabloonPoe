<script setup lang="ts">
// Stash value settings under Core features in OptionsPanel.
import { onMounted, onUnmounted, ref } from "vue";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getSettings, saveSettings, type Changes, type Settings, type StashBadgeMode } from "../settings";
import { clearAllSnapshots, clearLearnedSlots } from "../stash-value";
import { t } from "../i18n";

const settings = ref<Settings | null>(null);
const status = ref<string | null>(null);

async function patch(changes: Changes<Settings["stashValue"]>) {
  if (!settings.value) return;
  settings.value = await saveSettings({ stashValue: changes });
}

function onMinChaos(e: Event) {
  const v = Number((e.target as HTMLInputElement).value);
  if (!Number.isFinite(v) || v < 0) return;
  void patch({ minChaos: Math.min(10000, Math.round(v * 10) / 10) });
}

async function onClearSnapshots() {
  await clearAllSnapshots();
  status.value = t("Saved stash snapshots cleared.");
}

async function onClearLearned() {
  await clearLearnedSlots();
  status.value = t("Learned slot names reset.");
}

let unlisten: UnlistenFn | undefined;
onMounted(async () => {
  settings.value = await getSettings();
  unlisten = await listen<Settings>("settings-changed", ({ payload }) => (settings.value = payload));
});
onUnmounted(() => unlisten?.());
</script>

<template>
  <section v-if="settings" class="stash-settings">
    <h2>{{ t("Stash value") }}</h2>

    <h3 class="settings-group-title">{{ t("Stash value") }}</h3>
    <div class="settings-capsule">
      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-name">
            {{ t("Enable Stash value ({key})", { key: settings.shortcuts.stashScan?.label || t("Not set") }) }}
          </span>
          <span class="setting-desc">
            {{ t("Reads stack counts from open specialty stash tabs on demand and prices them with poe.ninja. No account login; nothing is sent to the game.") }}
          </span>
        </div>
        <div class="setting-control">
          <input
            type="checkbox"
            class="pill-toggle"
            :aria-label="t('Enable Stash value')"
            :checked="settings.stashValue.enabled"
            @change="patch({ enabled: !settings.stashValue.enabled })"
          />
        </div>
      </div>

      <div class="setting-row" :class="{ off: !settings.stashValue.enabled }">
        <div class="setting-info">
          <span class="setting-name">{{ t("Open & pin Stash panel on scan") }}</span>
          <span class="setting-desc">
            {{ t("Opens the overlay on the Stash tab beside your stash after scanning, pinned so you can click through tabs without it closing.") }}
          </span>
        </div>
        <div class="setting-control">
          <input
            type="checkbox"
            class="pill-toggle"
            :aria-label="t('Open and pin Stash panel on scan')"
            :disabled="!settings.stashValue.enabled"
            :checked="settings.stashValue.openAndPin"
            @change="patch({ openAndPin: !settings.stashValue.openAndPin })"
          />
        </div>
      </div>

      <div class="setting-row" :class="{ off: !settings.stashValue.enabled }">
        <div class="setting-info">
          <span class="setting-name">{{ t("On-tab price badges") }}</span>
          <span class="setting-desc">
            {{ t("Draws compact price labels over the open stash tab until you click or press a key. Also switchable directly from the Stash tab.") }}
          </span>
        </div>
        <div class="setting-control">
          <select
            :aria-label="t('On-tab price badges')"
            :disabled="!settings.stashValue.enabled"
            :value="settings.stashValue.badges"
            @change="patch({ badges: ($event.target as HTMLSelectElement).value as StashBadgeMode })"
          >
            <option value="unit">{{ t("Unit price") }}</option>
            <option value="total">{{ t("Stack total") }}</option>
            <option value="off">{{ t("Off") }}</option>
          </select>
        </div>
      </div>
    </div>

    <h3 class="settings-group-title">{{ t("Display") }}</h3>
    <div class="settings-capsule">
      <div class="setting-row" :class="{ off: !settings.stashValue.enabled }">
        <div class="setting-info">
          <span class="setting-name">{{ t("Minimum item value (Chaos)") }}</span>
          <span class="setting-desc">
            {{ t("Hides low-value items below this threshold from the Stash list and on-tab badges. Hidden items still count toward your total. Set to 0 to show all.") }}
          </span>
        </div>
        <div class="setting-control">
          <input
            type="number"
            min="0"
            max="10000"
            step="0.5"
            class="chaos-input"
            :aria-label="t('Minimum item value in Chaos')"
            :disabled="!settings.stashValue.enabled"
            :value="settings.stashValue.minChaos"
            @change="onMinChaos"
          />
        </div>
      </div>
    </div>

    <h3 class="settings-group-title">{{ t("Data") }}</h3>
    <div class="settings-capsule">
      <div class="setting-row">
        <div class="setting-info">
          <span class="setting-name">{{ t("Saved snapshots & slot names") }}</span>
          <span class="setting-desc">
            {{ t("Snapshots are saved locally per league. Learned slot names let you identify items added in new game patches.") }}
          </span>
        </div>
        <div class="setting-control data-actions">
          <button type="button" @click="onClearSnapshots">{{ t("Clear snapshots") }}</button>
          <button type="button" @click="onClearLearned">{{ t("Reset learned slots") }}</button>
        </div>
      </div>
    </div>

    <p v-if="status" class="status-note">{{ status }}</p>
  </section>
</template>

<style scoped>
.stash-settings {
  display: flex;
  flex-direction: column;
  gap: 0.45em;
}
.setting-row.off .setting-info {
  opacity: 0.55;
}
.chaos-input {
  width: 5.5em;
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.data-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4em;
}
.status-note {
  margin: 0.25em 0 0;
  font-size: calc(var(--u) * 0.84);
  color: var(--good);
}
</style>
