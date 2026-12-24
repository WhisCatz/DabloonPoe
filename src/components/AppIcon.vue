<script setup lang="ts">
import { computed } from "vue";
import { iconShapes, type IconName } from "../icons";
const props = defineProps<{ name: IconName }>();
const shape = computed(() => iconShapes[props.name]);
</script>
<template><svg class="lucide-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" v-html="shape" /></template>
<style scoped>.lucide-icon{width:1em;height:1em;display:inline-block;vertical-align:-.125em;flex-shrink:0;fill:none;stroke:currentColor;stroke-width:2;}</style>
