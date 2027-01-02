<script setup lang="ts">
import AppIcon from "./AppIcon.vue";
// Options → Price check → PoE Account Name: highlights the user's own listings with a YOU badge.
import { onMounted, onUnmounted, ref } from "vue";
import { openUrl } from "@tauri-apps/plugin-opener";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getSettings, saveSettings, type Settings } from "../settings";
import { DEFAULT_TRADE_OPTIONS } from "../item/trade";
import { t } from "../i18n";

const settings = ref<Settings | null>(null);
/** The account name is shown as ****** once saved; Change shows the field again. */
const editingAccount = ref(false);
const accountInput = ref("");
/** The session cookie is shown as ****** once saved; Change shows the field again. */
const editingSession = ref(false);
const sessionInput = ref("");
/** The site's account page: the account name is at the top left. */
const openSite = () => openUrl("https://www.pathofexile.com/my-account");

const trade = () => ({ ...DEFAULT_TRADE_OPTIONS, ...settings.value?.trade });

async function setAccount(account: string) {
  settings.value = await saveSettings({ trade: { account: account.trim() } });
}

function changeAccount() {
  accountInput.value = trade().account;
  editingAccount.value = true;
}

async function saveAccount() {
  await setAccount(accountInput.value);
  accountInput.value = "";
  editingAccount.value = false;
}

async function removeAccount() {
  await setAccount("");
  editingAccount.value = false;
}

function cleanSession(raw: string): string {
  return raw.trim().replace(/^poesessid=/i, "").trim();
}

async function setSession(value: string) {
  settings.value = await saveSettings({ trade: { poesessid: cleanSession(value) } });
}

function changeSession() {
  sessionInput.value = "";
  editingSession.value = true;
}

async function saveSession() {
  const cleaned = cleanSession(sessionInput.value);
  if (!cleaned) return;
  await setSession(cleaned);
  sessionInput.value = "";
  editingSession.value = false;
}

async function removeSession() {
  await setSession("");
  sessionInput.value = "";
  editingSession.value = false;
}

let unlisten: UnlistenFn | undefined;
onMounted(async () => {
  settings.value = await getSettings();
  unlisten = await listen<Settings>("settings-changed", ({ payload }) => (settings.value = payload));
});
onUnmounted(() => unlisten?.());
</script>

<template>
  <template v-if="settings">
    <div class="setting-row stack own-account">
      <div class="setting-info">
        <span class="setting-name">{{ t("PoE Account Name") }}</span>
        <span class="setting-desc">{{ t("Stored locally to highlight your own listings with a YOU badge.") }}</span>
      </div>
      <div class="setting-control account-controls">
        <template v-if="trade().account && !editingAccount">
          <input class="account" type="text" value="******" readonly />
          <button type="button" @click="changeAccount">{{ t("Change") }}</button>
          <button type="button" @click="removeAccount">{{ t("Remove") }}</button>
        </template>
        <template v-else>
          <input
            v-model="accountInput"
            class="account"
            type="text"
            placeholder="Name#1234"
            autocomplete="off"
            spellcheck="false"
            @keydown.enter="saveAccount"
          />
          <button type="button" :disabled="!accountInput.trim()" @click="saveAccount">{{ t("Save") }}</button>
          <button v-if="editingAccount" type="button" @click="editingAccount = false">{{ t("Cancel") }}</button>
        </template>
        <button type="button" class="link" @click="openSite">{{ t("pathofexile.com") }} <AppIcon name="external-link" /></button>
      </div>
    </div>

    <div class="setting-row stack own-session">
      <div class="setting-info">
        <span class="setting-name">{{ t("POESESSID") }}</span>
        <span class="setting-desc">{{ t("Recommended for accurate multi-element & weighted PoE2 trade searches (GGG requires a session for weighted sums). Stored locally and never included in backups.") }}</span>
      </div>
      <div class="setting-control account-controls">
        <template v-if="trade().poesessid && !editingSession">
          <input class="account" type="text" value="******" readonly />
          <button type="button" @click="changeSession">{{ t("Change") }}</button>
          <button type="button" @click="removeSession">{{ t("Remove") }}</button>
        </template>
        <template v-else>
          <input
            v-model="sessionInput"
            class="account"
            type="password"
            :placeholder="t('Paste POESESSID')"
            autocomplete="off"
            spellcheck="false"
            @keydown.enter="saveSession"
          />
          <button type="button" :disabled="!cleanSession(sessionInput)" @click="saveSession">{{ t("Save") }}</button>
          <button v-if="editingSession" type="button" @click="editingSession = false">{{ t("Cancel") }}</button>
        </template>
      </div>
      <span class="setting-desc session-note">{{ t("Log in on pathofexile.com → F12 → Application (Edge: + → Application; Firefox: Storage) → Cookies → copy POESESSID. Never share it or show it in screenshots.") }}</span>
    </div>
  </template>
</template>

<style scoped>
.account { width: 13em; }
.account-controls { gap: 0.45em; flex-wrap: wrap; }
.session-note { color: var(--muted); }
</style>
