<script setup lang="ts">
import { ref } from "vue";
import { browser } from "wxt/browser";
import { useI18n } from "../../composables/useI18n";
import {
  connectSearchConsole,
  disconnectSearchConsole,
  type SearchConsoleIdentity,
  type SearchConsolePermissions,
} from "../../services/search-console-auth";
import {
  inspectSearchUrl,
  listSearchProperties,
  listSearchSitemaps,
  querySearchAnalytics,
  type AnalyticsQuery,
  type AnalyticsRow,
  type SearchProperty,
} from "../../services/search-console";
import PageHeading from "./PageHeading.vue";

const { t } = useI18n();
const token = ref("");
const properties = ref<SearchProperty[]>([]);
const property = ref("");
const busy = ref(false);
const message = ref("");
const rows = ref<AnalyticsRow[] | null>(null);
const inspection = ref<unknown>(null);
const sitemaps = ref<unknown>(null);
const inspectionUrl = ref("");
const startDate = ref("2026-05-18");
const endDate = ref(new Date().toISOString().slice(0, 10));
const scope = ref<AnalyticsQuery["scope"]>("overall");
const searchType = ref<AnalyticsQuery["type"]>("web");
const dimension = ref<AnalyticsQuery["dimensions"][number]>("date");
const identity = !import.meta.env.FIREFOX
  ? (browser.identity as unknown as SearchConsoleIdentity | undefined)
  : undefined;
const permissions = browser.permissions as unknown as SearchConsolePermissions;
const clientId = (browser.runtime.getManifest() as unknown as { oauth2?: { client_id?: string } })
  .oauth2?.client_id;
function resetResults() {
  rows.value = null;
  inspection.value = null;
  sitemaps.value = null;
}
async function connect() {
  busy.value = true;
  message.value = "";
  try {
    token.value = await connectSearchConsole(clientId, identity, permissions);
    properties.value = await listSearchProperties(token.value);
    property.value = properties.value[0]?.siteUrl ?? "";
    if (!properties.value.length) message.value = t("searchIntelligence.noProperties");
  } catch (error) {
    const current = token.value;
    token.value = "";
    if (identity && current)
      await disconnectSearchConsole(identity, current).catch(() => undefined);
    message.value = error instanceof Error ? error.message : t("searchIntelligence.error");
  } finally {
    busy.value = false;
  }
}
async function disconnect() {
  const current = token.value;
  token.value = "";
  properties.value = [];
  property.value = "";
  resetResults();
  try {
    if (identity && current) await disconnectSearchConsole(identity, current);
    message.value = t("searchIntelligence.disconnected");
  } catch {
    message.value = t("searchIntelligence.cacheError");
  }
}
async function run(action: "analytics" | "inspect" | "sitemaps") {
  busy.value = true;
  message.value = "";
  try {
    if (action === "analytics") {
      rows.value = await querySearchAnalytics(token.value, property.value, {
        startDate: startDate.value,
        endDate: endDate.value,
        type: searchType.value,
        scope: scope.value,
        dimensions: [dimension.value],
      });
    } else if (action === "inspect")
      inspection.value = await inspectSearchUrl(token.value, property.value, inspectionUrl.value);
    else sitemaps.value = await listSearchSitemaps(token.value, property.value);
  } catch (error) {
    message.value = error instanceof Error ? error.message : t("searchIntelligence.error");
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="search-intelligence">
    <PageHeading
      :overline="t('searchIntelligence.overline')"
      :title="t('searchIntelligence.title')"
      :text="t('searchIntelligence.intro')"
    />
    <section class="sx-panel" aria-labelledby="google-heading">
      <h2 id="google-heading">{{ t("searchIntelligence.google") }}</h2>
      <p>{{ t("searchIntelligence.privacy") }}</p>
      <p v-if="!clientId">{{ t("searchIntelligence.unconfigured") }}</p>
      <p v-else-if="!identity">{{ t("searchIntelligence.unsupported") }}</p>
      <button
        v-if="!token"
        type="button"
        :disabled="busy || !clientId || !identity"
        @click="connect"
      >
        {{ t("searchIntelligence.connect") }}
      </button>
      <button v-else type="button" :disabled="busy" @click="disconnect">
        {{ t("searchIntelligence.disconnect") }}
      </button>
      <p v-if="message" role="status">{{ message }}</p>
      <template v-if="token && properties.length">
        <label
          >{{ t("searchIntelligence.property") }}
          <select v-model="property" :disabled="busy" @change="resetResults">
            <option v-for="item in properties" :key="item.siteUrl" :value="item.siteUrl">
              {{ item.platformProperty?.handle || item.siteUrl }} ({{ item.permissionLevel }})
            </option>
          </select></label
        >
        <fieldset>
          <legend>{{ t("searchIntelligence.performance") }}</legend>
          <label
            >{{ t("searchIntelligence.start") }} <input v-model="startDate" type="date"
          /></label>
          <label
            >{{ t("searchIntelligence.end") }}
            <input v-model="endDate" type="date" :disabled="busy" @change="resetResults"
          /></label>
          <label
            >{{ t("searchIntelligence.scope") }}
            <select v-model="scope" :disabled="busy" @change="resetResults">
              <option value="overall">{{ t("searchIntelligence.overall") }}</option>
              <option value="generativeAi">{{ t("searchIntelligence.generative") }}</option>
            </select></label
          >
          <label
            >{{ t("searchIntelligence.type") }}
            <select v-model="searchType" :disabled="busy" @change="resetResults">
              <option value="web">Web</option>
              <option value="webMultimodal">Web multimodal</option>
              <option value="discover">Discover</option>
            </select></label
          >
          <label
            >{{ t("searchIntelligence.dimension") }}
            <select v-model="dimension" :disabled="busy" @change="resetResults">
              <option value="date">{{ t("searchIntelligence.date") }}</option>
              <option value="page">{{ t("searchIntelligence.page") }}</option>
              <option value="query" :disabled="scope === 'generativeAi'">
                {{ t("searchIntelligence.query") }}
              </option>
              <option value="country">{{ t("searchIntelligence.country") }}</option>
              <option value="device">{{ t("searchIntelligence.device") }}</option>
            </select></label
          >
          <button type="button" :disabled="busy || !property" @click="run('analytics')">
            {{ t("searchIntelligence.load") }}
          </button>
          <p>{{ t("searchIntelligence.rowLimit") }}</p>
          <p v-if="rows && !rows.length">{{ t("searchIntelligence.noData") }}</p>
          <div v-if="rows?.length" class="search-table">
            <table>
              <thead>
                <tr>
                  <th>{{ t("searchIntelligence.dimension") }}</th>
                  <th>{{ t("searchIntelligence.clicks") }}</th>
                  <th>{{ t("searchIntelligence.impressions") }}</th>
                  <th>CTR</th>
                  <th v-if="scope !== 'generativeAi'">{{ t("searchIntelligence.position") }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(row, i) in rows" :key="i">
                  <td>{{ row.keys.join(" · ") }}</td>
                  <td>{{ row.clicks ?? "—" }}</td>
                  <td>{{ row.impressions ?? "—" }}</td>
                  <td>{{ row.ctr === null ? "—" : `${(row.ctr * 100).toFixed(2)}%` }}</td>
                  <td v-if="scope !== 'generativeAi'">{{ row.position ?? "—" }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </fieldset>
        <fieldset>
          <legend>{{ t("searchIntelligence.inspect") }}</legend>
          <p>{{ t("searchIntelligence.indexedOnly") }}</p>
          <label
            >{{ t("searchIntelligence.url") }} <input v-model="inspectionUrl" type="url" /></label
          ><button type="button" :disabled="busy || !inspectionUrl" @click="run('inspect')">
            {{ t("searchIntelligence.inspect") }}
          </button>
          <pre v-if="inspection">{{ JSON.stringify(inspection, null, 2) }}</pre>
        </fieldset>
        <fieldset>
          <legend>{{ t("searchIntelligence.sitemaps") }}</legend>
          <button
            type="button"
            :disabled="busy || property.startsWith('sc-creator-profile:')"
            @click="run('sitemaps')"
          >
            {{ t("searchIntelligence.load") }}
          </button>
          <pre v-if="sitemaps">{{ JSON.stringify(sitemaps, null, 2) }}</pre>
        </fieldset>
      </template>
    </section>
  </div>
</template>
<style scoped>
.search-intelligence fieldset {
  margin-top: 20px;
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  min-width: 0;
}
.search-intelligence label {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  max-width: 100%;
}
.search-intelligence select,
.search-intelligence input {
  max-width: 100%;
}
.search-table,
pre {
  max-width: 100%;
  overflow: auto;
}
pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
