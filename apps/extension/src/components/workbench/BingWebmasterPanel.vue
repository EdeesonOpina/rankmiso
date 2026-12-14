<script setup lang="ts">
import { ref, onUnmounted } from "vue";
import { browser } from "wxt/browser";
import { useI18n } from "../../composables/useI18n";
import {
  createBingWebmasterClient,
  type BingSite,
  type BingObservation,
} from "../../services/bing-webmaster";
const { t } = useI18n();
const input = ref("");
const sites = ref<BingSite[]>([]);
const selected = ref("");
const connected = ref(false);
const busy = ref(false);
const message = ref("");
const observations = ref<BingObservation[] | null>(null);
const kind = ref<"traffic" | "queries" | "pages" | "crawl">("traffic");
let client: ReturnType<typeof createBingWebmasterClient> | null = null;
let disposed = false;
async function connect() {
  if (!input.value.trim()) return;
  busy.value = true;
  message.value = "";
  try {
    const allowed = await browser.permissions.request({ origins: ["https://ssl.bing.com/*"] });
    if (disposed) return;
    if (!allowed) {
      message.value = t("bing.permissionDenied");
      return;
    }
    client = createBingWebmasterClient(input.value);
    input.value = "";
    sites.value = await client.discoverSites();
    if (disposed) return;
    selected.value = sites.value[0]?.url ?? "";
    connected.value = true;
    if (!sites.value.length) message.value = t("bing.noSites");
  } catch (error) {
    const providerFailure = client !== null;
    client?.disconnect();
    client = null;
    input.value = "";
    message.value = providerFailure && error instanceof Error ? error.message : t("bing.error");
  } finally {
    busy.value = false;
  }
}
function disconnect() {
  client?.disconnect();
  client = null;
  input.value = "";
  sites.value = [];
  selected.value = "";
  observations.value = null;
  connected.value = false;
  message.value = t("bing.disconnected");
}
async function load() {
  if (!client || !selected.value) return;
  busy.value = true;
  message.value = "";
  observations.value = null;
  try {
    observations.value = await client.observations(selected.value, kind.value);
  } catch (error) {
    message.value = error instanceof Error ? error.message : t("bing.error");
  } finally {
    busy.value = false;
  }
}
onUnmounted(() => {
  disposed = true;
  input.value = "";
  client?.disconnect();
  client = null;
});
</script>
<template>
  <section class="sx-panel bing-panel" aria-labelledby="bing-heading">
    <h2 id="bing-heading">{{ t("bing.title") }}</h2>
    <p>{{ t("bing.privacy") }}</p>
    <template v-if="!connected">
      <label
        >{{ t("bing.key") }}
        <input v-model="input" type="password" autocomplete="off" :disabled="busy"
      /></label>
      <button type="button" :disabled="busy || !input.trim()" @click="connect">
        {{ t("bing.connect") }}
      </button>
    </template>
    <button v-else type="button" :disabled="busy" @click="disconnect">
      {{ t("bing.disconnect") }}
    </button>
    <p v-if="message" role="status">{{ message }}</p>
    <template v-if="connected && sites.length">
      <label
        >{{ t("bing.site") }}
        <select v-model="selected" :disabled="busy" @change="observations = null">
          <option v-for="site in sites" :key="site.url" :value="site.url">{{ site.url }}</option>
        </select></label
      >
      <label
        >{{ t("bing.report") }}
        <select v-model="kind" :disabled="busy" @change="observations = null">
          <option value="traffic">{{ t("bing.traffic") }}</option>
          <option value="queries">{{ t("bing.queries") }}</option>
          <option value="pages">{{ t("bing.pages") }}</option>
          <option value="crawl">{{ t("bing.crawl") }}</option>
        </select></label
      >
      <button type="button" :disabled="busy || !selected" @click="load">
        {{ t("bing.load") }}
      </button>
      <p v-if="observations && !observations.length">{{ t("bing.noRows") }}</p>
      <div v-if="observations?.length" class="bing-table">
        <table>
          <thead>
            <tr>
              <th>{{ t("bing.date") }}</th>
              <th>{{ t("bing.label") }}</th>
              <th>{{ t("bing.clicks") }}</th>
              <th>{{ t("bing.impressions") }}</th>
              <th>{{ t("bing.crawled") }}</th>
              <th>{{ t("bing.crawlErrors") }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, index) in observations" :key="index">
              <td>{{ row.date ?? "—" }}</td>
              <td>{{ row.label ?? "—" }}</td>
              <td>{{ row.clicks ?? "—" }}</td>
              <td>{{ row.impressions ?? "—" }}</td>
              <td>{{ row.crawledPages ?? "—" }}</td>
              <td>{{ row.crawlErrors ?? "—" }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
    <h3>{{ t("bing.aiTitle") }}</h3>
    <p>{{ t("bing.aiDescription") }}</p>
    <a href="https://www.bing.com/webmasters/" target="_blank" rel="noopener noreferrer">{{
      t("bing.aiOpen")
    }}</a>
  </section>
</template>
<style scoped>
.bing-panel label {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  margin: 8px;
}
.bing-panel input,
.bing-panel select {
  max-width: 100%;
}
.bing-table {
  max-width: 100%;
  overflow: auto;
}
</style>
