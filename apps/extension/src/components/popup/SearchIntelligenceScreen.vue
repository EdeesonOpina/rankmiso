<script setup lang="ts">
import { useI18n } from "../../composables/useI18n";
const emit = defineEmits<{ report: [section: string] }>();
const { t } = useI18n();
</script>
<template>
  <section>
    <h2>{{ t("searchIntelligence.title") }}</h2>
    <p>{{ t("searchIntelligence.intro") }}</p>
    <button type="button" @click="emit('report', 'search-intelligence')">
      {{ t("searchIntelligence.open") }}
    </button>
  </section>
</template>
