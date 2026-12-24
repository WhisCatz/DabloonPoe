<script setup lang="ts">
// GGG's third-party notice, asked for "in a visible location": its English text must stay word for word.
// https://www.pathofexile.com/developer/docs ("Third-Party Notice"). Guarded by ggg-notice.test.ts.
import { t } from "../i18n";
</script>

<template>
  <p class="ggg-notice">{{ t("This product isn't affiliated with or endorsed by Grinding Gear Games in any way.") }}</p>
</template>

<style scoped>
.ggg-notice { margin: 0; color: var(--text2); font-size: calc(var(--u) * 0.87); line-height: 1.3; }
</style>
