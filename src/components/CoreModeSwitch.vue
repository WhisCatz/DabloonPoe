<script setup lang="ts">
import { t } from "../i18n";

export type CoreMode = "trade" | "comparison" | "gear" | "stash" | "flips";

defineProps<{
  mode: CoreMode;
  disableComparison?: boolean;
  gearCount?: number;
  stashCount?: number;
}>();
const emit = defineEmits<{ select: [mode: CoreMode] }>();
</script>

<template>
  <div class="mode-switch" role="tablist" :aria-label="t('Workspace mode')">
    <button
      type="button"
      role="tab"
      :aria-selected="mode === 'trade'"
      :class="{ active: mode === 'trade' }"
      @click="emit('select', 'trade')"
    >
      {{ t("Trade") }}
    </button>
    <button
      type="button"
      role="tab"
      :disabled="disableComparison"
      :aria-selected="mode === 'comparison'"
      :class="{ active: mode === 'comparison' }"
      @click="emit('select', 'comparison')"
    >
      {{ t("Compare") }}
    </button>
    <button
      type="button"
      role="tab"
      :aria-selected="mode === 'gear'"
      :class="{ active: mode === 'gear' }"
      @click="emit('select', 'gear')"
    >
      {{ t("Gear") }}<span v-if="gearCount" class="count">{{ gearCount }}</span>
    </button>
    <button
      type="button"
      role="tab"
      :aria-selected="mode === 'stash'"
      :class="{ active: mode === 'stash' }"
      @click="emit('select', 'stash')"
    >
      {{ t("Stash") }}<span v-if="stashCount" class="count">{{ stashCount }}</span>
    </button>
    <button
      type="button"
      role="tab"
      :aria-selected="mode === 'flips'"
      :class="{ active: mode === 'flips' }"
      @click="emit('select', 'flips')"
    >
      {{ t("Flips") }}
    </button>
  </div>
</template>

<style scoped>
.mode-switch {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: 5px;
  background: var(--field);
  border: 1px solid var(--line);
  flex: none;
}
.mode-switch button {
  display: inline-flex;
  align-items: center;
  gap: 0.3em;
  padding: 0.16em 0.62em;
  border: none;
  border-radius: 3px;
  background: transparent;
  color: var(--muted);
  font-size: calc(var(--u) * 0.8);
  font-weight: 500;
  line-height: 1.3;
  white-space: nowrap;
}
.mode-switch button:hover:not(:disabled):not(.active) {
  color: var(--text);
}
.mode-switch button.active {
  background: var(--raised);
  color: var(--text);
}
.mode-switch button:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.count {
  font-size: 0.86em;
  padding: 0 0.36em;
  border-radius: 99px;
  background: var(--line);
  color: var(--text2);
  font-variant-numeric: tabular-nums;
}
.mode-switch button.active .count {
  background: var(--sel);
  color: var(--sel-ink);
}
</style>
