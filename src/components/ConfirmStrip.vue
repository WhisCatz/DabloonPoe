<script setup lang="ts">
// A question asked in the page before something is lost, as the notepad does: Cancel has the focus,
// and Escape or a click elsewhere cancels.
import { onMounted, ref } from "vue";
import { t } from "../i18n";

defineProps<{ question: string; action: string }>();
const emit = defineEmits<{ yes: []; no: [] }>();
const cancel = ref<HTMLButtonElement | null>(null);
onMounted(() => cancel.value?.focus?.());
function leave(event: FocusEvent) {
  const box = event.currentTarget as HTMLElement | null;
  if (!box?.contains(event.relatedTarget as Node | null)) emit("no");
}
</script>

<template>
  <div class="confirm" role="alertdialog" :aria-label="t('Confirm')" @keydown.esc.stop.prevent="emit('no')" @focusout="leave">
    <span>{{ question }}</span>
    <button type="button" class="danger" @click="emit('yes')">{{ action }}</button>
    <button ref="cancel" type="button" class="cancel" @click="emit('no')">{{ t("Cancel") }}</button>
  </div>
</template>

<style scoped>
.confirm { font-size: calc(var(--u) * 0.93); }
.confirm span { flex: 1 1 12em; }
</style>
