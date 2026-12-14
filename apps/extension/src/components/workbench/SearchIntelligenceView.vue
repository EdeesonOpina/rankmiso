<script setup lang="ts">
import { ref, watch } from "vue";
import { browser } from "wxt/browser";
import { useI18n } from "../../composables/useI18n";
import {
  connectSearchConsole,
  disconnectSearchConsole,
  type SearchConsoleIdentity,
  type SearchConsolePermissions,
} from "../../services/search-console-auth";
import {
  SearchConsoleError,
  inspectSearchUrl,
  listSearchProperties,
  listSearchSitemaps,
  previousSearchPeriod,
  querySearchAnalytics,
  type AnalyticsQuery,
  type AnalyticsRow,
  type SearchProperty,
  type SearchInspection,
  type SearchSitemap,
} from "../../services/search-console";
import PageHeading from "./PageHeading.vue";
import BingWebmasterPanel from "./BingWebmasterPanel.vue";

const { t } = useI18n();
const token = ref("");
const properties = ref<SearchProperty[]>([]);
const property = ref("");
const busy = ref(false);
const message = ref("");
const rows = ref<AnalyticsRow[] | null>(null);
const comparison = ref<{
  previousStart: string;
  previousEnd: string;
  current: AnalyticsRow | null;
  previous: AnalyticsRow | null;
} | null>(null);
const inspection = ref<SearchInspection | null>(null);
const sitemaps = ref<SearchSitemap[] | null>(null);
const inspectionUrl = ref("");
const startDate = ref("2026-05-18");
const endDate = ref(new Date().toISOString().slice(0, 10));
const scope = ref<AnalyticsQuery["scope"]>("overall");
const searchType = ref<AnalyticsQuery["type"]>("web");
const dimension = ref<AnalyticsQuery["dimensions"][number]>("date");
const countries = ref("");
const branded = ref<"" | "BRANDED" | "NON_BRANDED">("");
const devices = ref<Array<"DESKTOP" | "MOBILE" | "TABLET">>([]);
watch([scope, searchType], ([nextScope, nextType]) => {
  if (
    (nextScope === "generativeAi" && dimension.value === "query") ||
    (nextType === "discover" && ["query", "device"].includes(dimension.value))
  )
    dimension.value = "date";
  if (nextScope === "generativeAi" || nextType === "discover") branded.value = "";
  if (nextType === "discover") devices.value = [];
});
// Optional Identity is exposed only after permission is granted. Resolve it at call time.
const identity: SearchConsoleIdentity | undefined = import.meta.env.FIREFOX
  ? undefined
  : {
      getAuthToken: (details) =>
        (browser.identity as unknown as SearchConsoleIdentity).getAuthToken(details),
      removeCachedAuthToken: (details) =>
        (browser.identity as unknown as SearchConsoleIdentity).removeCachedAuthToken(details),
    };
const permissions = browser.permissions as unknown as SearchConsolePermissions;
const clientId = (browser.runtime.getManifest() as unknown as { oauth2?: { client_id?: string } })
  .oauth2?.client_id;
function resetResults() {
  rows.value = null;
  comparison.value = null;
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
async function run(action: "analytics" | "compare" | "inspect" | "sitemaps") {
  busy.value = true;
  message.value = "";
  if (action === "analytics") rows.value = null;
  if (action === "compare") comparison.value = null;
  if (action === "inspect") inspection.value = null;
  if (action === "sitemaps") sitemaps.value = null;
  try {
    if (action === "analytics") {
      rows.value = await querySearchAnalytics(token.value, property.value, {
        startDate: startDate.value,
        endDate: endDate.value,
        type: searchType.value,
        scope: scope.value,
        dimensions: [dimension.value],
        countries: countries.value
          .split(",")
          .map((value) => value.trim().toUpperCase())
          .filter(Boolean),
        devices: devices.value,
        ...(branded.value && scope.value !== "generativeAi" ? { branded: branded.value } : {}),
      });
    } else if (action === "compare") {
      const previous = previousSearchPeriod(startDate.value, endDate.value);
      if (scope.value === "generativeAi" && previous.startDate < "2026-05-18")
        throw new Error(t("searchIntelligence.compareUnavailable"));
      const query: AnalyticsQuery = {
        startDate: startDate.value,
        endDate: endDate.value,
        type: searchType.value,
        scope: scope.value,
        dimensions: [],
        countries: countries.value
          .split(",")
          .map((value) => value.trim().toUpperCase())
          .filter(Boolean),
        devices: devices.value,
        ...(branded.value && scope.value !== "generativeAi" ? { branded: branded.value } : {}),
      };
      const [currentRows, previousRows] = await Promise.all([
        querySearchAnalytics(token.value, property.value, query),
        querySearchAnalytics(token.value, property.value, { ...query, ...previous }),
      ]);
      comparison.value = {
        previousStart: previous.startDate,
        previousEnd: previous.endDate,
        current: currentRows[0] ?? null,
        previous: previousRows[0] ?? null,
      };
    } else if (action === "inspect")
      inspection.value = await inspectSearchUrl(token.value, property.value, inspectionUrl.value);
    else sitemaps.value = await listSearchSitemaps(token.value, property.value);
  } catch (error) {
    if (error instanceof SearchConsoleError && error.code === "unauthorized") {
      const current = token.value;
      token.value = "";
      properties.value = [];
      property.value = "";
      resetResults();
      if (identity && current)
        await disconnectSearchConsole(identity, current).catch(() => undefined);
    }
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
      <p v-if="!identity">{{ t("searchIntelligence.unsupported") }}</p>
      <p v-else-if="!clientId">{{ t("searchIntelligence.unconfigured") }}</p>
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
            >{{ t("searchIntelligence.start") }}
            <input v-model="startDate" type="date" :disabled="busy" @change="resetResults"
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
              <option
                value="query"
                :disabled="scope === 'generativeAi' || searchType === 'discover'"
              >
                {{ t("searchIntelligence.query") }}
              </option>
              <option value="country">{{ t("searchIntelligence.country") }}</option>
              <option value="device" :disabled="searchType === 'discover'">
                {{ t("searchIntelligence.device") }}
              </option>
            </select></label
          >
          <label
            >{{ t("searchIntelligence.countries") }}
            <input v-model="countries" :disabled="busy" @change="resetResults"
          /></label>
          <label
            >{{ t("searchIntelligence.branded") }}
            <select
              v-model="branded"
              :disabled="busy || scope === 'generativeAi' || searchType === 'discover'"
              @change="resetResults"
            >
              <option value="">{{ t("searchIntelligence.allQueries") }}</option>
              <option value="BRANDED">{{ t("searchIntelligence.brandedOnly") }}</option>
              <option value="NON_BRANDED">{{ t("searchIntelligence.nonBranded") }}</option>
            </select></label
          >
          <fieldset>
            <legend>{{ t("searchIntelligence.devices") }}</legend>
            <label v-for="device in ['DESKTOP', 'MOBILE', 'TABLET'] as const" :key="device"
              ><input
                v-model="devices"
                type="checkbox"
                :value="device"
                :disabled="busy || searchType === 'discover'"
                @change="resetResults"
              />
              {{ device }}</label
            >
          </fieldset>
          <button type="button" :disabled="busy || !property" @click="run('analytics')">
            {{ t("searchIntelligence.load") }}
          </button>
          <button type="button" :disabled="busy || !property" @click="run('compare')">
            {{ t("searchIntelligence.compare") }}
          </button>
          <p v-if="comparison">
            {{
              t("searchIntelligence.comparisonPeriod", {
                start: comparison.previousStart,
                end: comparison.previousEnd,
              })
            }}
          </p>
          <div v-if="comparison" class="search-table">
            <table>
              <thead>
                <tr>
                  <th>{{ t("searchIntelligence.metric") }}</th>
                  <th>{{ t("searchIntelligence.current") }}</th>
                  <th>{{ t("searchIntelligence.previous") }}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th>{{ t("searchIntelligence.clicks") }}</th>
                  <td>{{ comparison.current?.clicks ?? "—" }}</td>
                  <td>{{ comparison.previous?.clicks ?? "—" }}</td>
                </tr>
                <tr>
                  <th>{{ t("searchIntelligence.impressions") }}</th>
                  <td>{{ comparison.current?.impressions ?? "—" }}</td>
                  <td>{{ comparison.previous?.impressions ?? "—" }}</td>
                </tr>
                <tr>
                  <th>CTR</th>
                  <td>
                    {{
                      comparison.current?.ctr == null
                        ? "—"
                        : `${(comparison.current.ctr * 100).toFixed(2)}%`
                    }}
                  </td>
                  <td>
                    {{
                      comparison.previous?.ctr == null
                        ? "—"
                        : `${(comparison.previous.ctr * 100).toFixed(2)}%`
                    }}
                  </td>
                </tr>
                <tr v-if="scope !== 'generativeAi' && searchType !== 'discover'">
                  <th>{{ t("searchIntelligence.position") }}</th>
                  <td>{{ comparison.current?.position ?? "—" }}</td>
                  <td>{{ comparison.previous?.position ?? "—" }}</td>
                </tr>
              </tbody>
            </table>
          </div>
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
                  <th v-if="scope !== 'generativeAi' && searchType !== 'discover'">
                    {{ t("searchIntelligence.position") }}
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(row, i) in rows" :key="i">
                  <td>{{ row.keys.join(" · ") }}</td>
                  <td>{{ row.clicks ?? "—" }}</td>
                  <td>{{ row.impressions ?? "—" }}</td>
                  <td>{{ row.ctr === null ? "—" : `${(row.ctr * 100).toFixed(2)}%` }}</td>
                  <td v-if="scope !== 'generativeAi' && searchType !== 'discover'">
                    {{ row.position ?? "—" }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </fieldset>
        <fieldset>
          <legend>{{ t("searchIntelligence.inspect") }}</legend>
          <p>{{ t("searchIntelligence.indexedOnly") }}</p>
          <label
            >{{ t("searchIntelligence.url") }}
            <input
              v-model="inspectionUrl"
              type="url"
              :disabled="busy"
              @input="inspection = null" /></label
          ><button type="button" :disabled="busy || !inspectionUrl" @click="run('inspect')">
            {{ t("searchIntelligence.inspect") }}
          </button>
          <dl v-if="inspection" class="provider-details">
            <dt>{{ t("searchIntelligence.coverage") }}</dt>
            <dd>{{ inspection.coverageState ?? "—" }}</dd>
            <dt>{{ t("searchIntelligence.indexing") }}</dt>
            <dd>{{ inspection.indexingState ?? "—" }}</dd>
            <dt>{{ t("searchIntelligence.robots") }}</dt>
            <dd>{{ inspection.robotsTxtState ?? "—" }}</dd>
            <dt>{{ t("searchIntelligence.fetch") }}</dt>
            <dd>{{ inspection.pageFetchState ?? "—" }}</dd>
            <dt>{{ t("searchIntelligence.lastCrawl") }}</dt>
            <dd>{{ inspection.lastCrawlTime ?? "—" }}</dd>
            <dt>{{ t("searchIntelligence.googleCanonical") }}</dt>
            <dd>{{ inspection.googleCanonical ?? "—" }}</dd>
            <dt>{{ t("searchIntelligence.userCanonical") }}</dt>
            <dd>{{ inspection.userCanonical ?? "—" }}</dd>
            <dt>{{ t("searchIntelligence.sitemaps") }}</dt>
            <dd>{{ inspection.sitemaps.length ? inspection.sitemaps.join(", ") : "—" }}</dd>
          </dl>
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
          <p v-if="sitemaps && !sitemaps.length">{{ t("searchIntelligence.noSitemaps") }}</p>
          <div v-if="sitemaps?.length" class="search-table">
            <table>
              <thead>
                <tr>
                  <th>{{ t("searchIntelligence.sitemapPath") }}</th>
                  <th>{{ t("searchIntelligence.submitted") }}</th>
                  <th>{{ t("searchIntelligence.downloaded") }}</th>
                  <th>{{ t("searchIntelligence.pending") }}</th>
                  <th>{{ t("searchIntelligence.errors") }}</th>
                  <th>{{ t("searchIntelligence.warnings") }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="map in sitemaps" :key="map.path">
                  <td>{{ map.path }}</td>
                  <td>{{ map.lastSubmitted ?? "—" }}</td>
                  <td>{{ map.lastDownloaded ?? "—" }}</td>
                  <td>
                    {{
                      map.isPending === null
                        ? "—"
                        : map.isPending
                          ? t("searchIntelligence.yes")
                          : t("searchIntelligence.no")
                    }}
                  </td>
                  <td>{{ map.errors ?? "—" }}</td>
                  <td>{{ map.warnings ?? "—" }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </fieldset>
      </template>
    </section>
    <BingWebmasterPanel />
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
.provider-details {
  overflow-wrap: anywhere;
}
.provider-details dd {
  margin: 0 0 8px;
}
</style>
