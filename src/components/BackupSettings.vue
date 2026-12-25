<script setup lang="ts">
// Backup: export the settings to a file and import them back (another computer, a reinstall), or
// share only the build profiles. Personal data is left out unless the user unticks the box.
import { ref } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { t } from "../i18n";

interface ImportSummary {
  kind: "all" | "profiles";
  version: string;
  profiles: string[];
  account: boolean;
  /** Saved crafts and trades. */
  saved: number;
}

const profilesOnly = ref(false);
const leaveOutPersonal = ref(true);
const message = ref("");
const error = ref("");
const pending = ref<ImportSummary | null>(null);
const busy = ref(false);

async function run(action: () => Promise<void>) {
  message.value = "";
  error.value = "";
  busy.value = true;
  try {
    await action();
  } catch (e) {
    error.value = t(String(e));
  } finally {
    busy.value = false;
  }
}

const exportFile = () =>
  run(async () => {
    const saved = await invoke<boolean>("export_settings", { profilesOnly: profilesOnly.value, personal: !profilesOnly.value && !leaveOutPersonal.value });
    if (saved) message.value = t(profilesOnly.value ? "Build profiles exported." : "Settings exported.");
  });

const pick = () =>
  run(async () => {
    if (pending.value) await invoke("import_apply", { apply: false });
    pending.value = await invoke<ImportSummary | null>("import_pick");
  });

const apply = (yes: boolean) =>
  run(async () => {
    const kind = pending.value?.kind;
    pending.value = null;
    await invoke("import_apply", { apply: yes });
    if (yes) message.value = t(kind === "profiles" ? "Build profiles added." : "Settings imported.");
  });
</script>

<template>
  <section class="backup">
    <h2>{{ t("Backup") }}</h2>
    <p class="help">{{ t("Export your settings to a file to back them up or move to another PC, or share your build profiles with a friend.") }}</p>

    <label class="check">
      <input v-model="profilesOnly" type="checkbox" />
      <span>
        <span class="name">{{ t("Only the build profiles") }}</span>
        <span class="help">{{ t("Exports stat rankings only. Imported profiles are added alongside your existing ones.") }}</span>
      </span>
    </label>
    <label v-if="!profilesOnly" class="check">
      <input v-model="leaveOutPersonal" type="checkbox" />
      <span>
        <span class="name">{{ t("Leave out personal data") }}</span>
        <span class="help">{{ t("Excludes your PoE Account Name from the exported file.") }}</span>
      </span>
    </label>

    <div class="row">
      <button :disabled="busy" @click="exportFile">{{ t("Export…") }}</button>
      <button :disabled="busy" @click="pick">{{ t("Import…") }}</button>
      <span v-if="message" class="ok">{{ message }}</span>
      <span v-if="error" class="error note-bad">{{ error }}</span>
    </div>

    <div v-if="pending" class="note-warn pending">
      <p v-if="pending.kind === 'profiles'">
        {{ t("Build profiles from DabloonPoe {version}: {names}. They will be added next to yours.", { version: pending.version, names: pending.profiles.join(", ") || "—" }) }}
      </p>
      <template v-else>
        <p>{{ t("Settings from DabloonPoe {version}, with the profiles {names}.", { version: pending.version, names: pending.profiles.join(", ") || "—" }) }}</p>
        <p class="warning">{{ t("This replaces your current settings (shortcuts, overlay, profiles…).") }}</p>
        <p v-if="pending.account" class="help">
          {{ t("The file also includes a PoE Account Name.") }}
        </p>
        <p v-else class="help">{{ t("Your PoE Account Name stays as it is.") }}</p>
      </template>
      <div class="row">
        <button :disabled="busy" class="primary" @click="apply(true)">{{ pending.kind === "profiles" ? t("Add them") : t("Replace my settings") }}</button>
        <button :disabled="busy" @click="apply(false)">{{ t("Cancel") }}</button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.ok { color: var(--good); font-weight: 600; }
.pending { margin-top: 0.5em; }
.pending p { margin: 0.2em 0; }
.pending .help { color: inherit; }
.warning { color: var(--text); font-weight: 700; }
.warning::before { content: "⚠ "; }
</style>
