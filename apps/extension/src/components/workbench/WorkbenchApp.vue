<script setup lang="ts">
import {
  computed,
  nextTick,
  onMounted,
  onUnmounted,
  provide,
  ref,
  watch,
  type Component,
} from "vue";
import { browser } from "wxt/browser";
import {
  ArrowUpRight,
  Braces,
  Check,
  CircleCheck,
  Clock,
  Cpu,
  Download,
  FileText,
  Gauge,
  Globe,
  Heading,
  Image,
  LayoutGrid,
  Link,
  Moon,
  Network,
  Radar,
  PanelsTopLeft,
  PersonStanding,
  RotateCw,
  Settings,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  TextAlignStart,
  TriangleAlert,
} from "lucide-vue-next";
import { brandConfig } from "../../config/brand.config";
import { flatNav } from "../../config/navigation.config";
import { availableNavigation } from "../../config/features.config";
import { useI18n } from "../../composables/useI18n";
import { useTheme } from "../../composables/useTheme";
import { useAudit } from "../../composables/useAudit";
import { clearHighlights, highlightElements } from "../../services/inspect";
import { openReportFromSidebar } from "../../services/sidebar";
import type { MessageKey } from "../../locales/en";
import { hostOf, workbenchKey, type IssueFocus, type Surface } from "./context";
import OverviewView from "./OverviewView.vue";
import IssuesView from "./IssuesView.vue";
import MetadataView from "./MetadataView.vue";
import ContentView from "./ContentView.vue";
import HeadingsView from "./HeadingsView.vue";
import LinksView from "./LinksView.vue";
import ImagesView from "./ImagesView.vue";
import SchemaView from "./SchemaView.vue";
import SocialView from "./SocialView.vue";
import TechnicalView from "./TechnicalView.vue";
import PerformanceView from "./PerformanceView.vue";
import InternationalView from "./InternationalView.vue";
import AccessibilityView from "./AccessibilityView.vue";
import SiteView from "./SiteView.vue";
import SitemapsView from "./SitemapsView.vue";
import AiSearchView from "./AiSearchView.vue";
import SearchIntelligenceView from "./SearchIntelligenceView.vue";
import HistoryView from "./HistoryView.vue";
import ExportView from "./ExportView.vue";
import SettingsView from "./SettingsView.vue";
import AIIntegrationsView from "./AIIntegrationsView.vue";

const props = withDefaults(
  defineProps<{ surface: Surface; tabId?: number; initialSection?: string }>(),
  { initialSection: "overview" },
);
const { t } = useI18n();
const { preference, resolved, setPreference } = useTheme();
const {
  status,
  error,
  audit,
  snapshot,
  tab,
  stale,
  probing,
  probeMessage,
  siteAccessState,
  siteAccessHost,
  siteAccessPending,
  inspectionMode,
  automaticAccessGranted,
  refresh,
  requestSiteAccess,
  enableAutomaticChecks,
  setInspectionMode,
  revokeAutomaticAccess,
  dismissSiteAccess,
  runSiteProbe,
  checkFreshness,
} = useAudit(props.tabId, props.surface === "sidebar" && props.tabId == null);

const icons: Record<string, Component> = {
  overview: LayoutGrid,
  issues: TriangleAlert,
  metadata: FileText,
  content: TextAlignStart,
  headings: Heading,
  links: Link,
  images: Image,
  schema: Braces,
  social: Share2,
  technical: SlidersHorizontal,
  performance: Gauge,
  international: Globe,
  accessibility: PersonStanding,
  site: PanelsTopLeft,
  sitemaps: Network,
  "ai-search": Radar,
  "search-intelligence": Gauge,
  reports: Clock,
  export: Download,
  "ai-integrations": Cpu,
  settings: Settings,
};

const views: Record<string, Component> = {
  overview: OverviewView,
  issues: IssuesView,
  metadata: MetadataView,
  content: ContentView,
  headings: HeadingsView,
  links: LinksView,
  images: ImagesView,
  schema: SchemaView,
  social: SocialView,
  technical: TechnicalView,
  performance: PerformanceView,
  international: InternationalView,
  accessibility: AccessibilityView,
  site: SiteView,
  sitemaps: SitemapsView,
  "ai-search": AiSearchView,
  "search-intelligence": SearchIntelligenceView,
  reports: HistoryView,
  export: ExportView,
  "ai-integrations": AIIntegrationsView,
  settings: SettingsView,
};

const available = availableNavigation();
const destinations = computed(() =>
  flatNav
    .filter((item) => item.id === "settings" || available.has(item.id))
    .map((item) => ({
      id: item.id,
      label: t(item.labelKey as MessageKey),
      short: t((item.shortLabelKey ?? item.labelKey) as MessageKey),
      accessibleLabel: t((item.ariaLabelKey ?? item.labelKey) as MessageKey),
    })),
);
const section = ref(views[props.initialSection] ? props.initialSection : "overview");
const currentLabel = computed(
  () => destinations.value.find((item) => item.id === section.value)?.label ?? "",
);
const issueFocus = ref<IssueFocus | null>(null);
const crumb = ref("");
const brandName = brandConfig.identity.name.match(/^(.*?)(Miso)?$/) ?? [];
const nav = ref<HTMLElement | null>(null);
const workspace = ref<HTMLElement | null>(null);
const toastText = ref("");
const toastDescription = ref("");
const toastTone = ref<"default" | "success">("default");
const toastShown = ref(false);
let toastTimer = 0;
const tabId = computed(() => tab.value?.id ?? props.tabId);
const ready = computed(() => status.value === "ready");
const showSiteAccess = computed(() => props.surface === "sidebar" && siteAccessState.value);
const chooseAutomatic = computed(() => inspectionMode.value !== "individual");

watch(section, async (value) => {
  crumb.value = "";
  workspace.value?.scrollTo({ top: 0 });
  const url = new URL(window.location.href);
  if (url.searchParams.get("section") !== value) {
    url.searchParams.set("section", value);
    window.history.replaceState(window.history.state, "", url);
  }
  await nextTick();
  nav.value?.querySelector(`[data-nav="${value}"]`)?.scrollIntoView({ block: "nearest" });
});

function go(id: string, focus?: IssueFocus) {
  issueFocus.value = focus ?? null;
  if (views[id]) section.value = id;
}

function toast(message: string, description = "", tone: "default" | "success" = "default") {
  toastText.value = message;
  toastDescription.value = description;
  toastTone.value = tone;
  toastShown.value = true;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(hideToast, 4000);
}

function hideToast() {
  toastShown.value = false;
  if (document.activeElement instanceof HTMLElement && document.activeElement.closest(".toast")) {
    document.activeElement.blur();
  }
}

async function copy(value: string) {
  try {
    await navigator.clipboard.writeText(value);
    toast(t("action.copied"));
  } catch {
    toast(t("wb.copyFailed"));
  }
}

async function highlight(kind: string) {
  if (tabId.value) await highlightElements(tabId.value, kind);
}

async function clearMarks() {
  if (tabId.value) await clearHighlights(tabId.value);
}

async function openReport(target = section.value) {
  if (!tabId.value) return;
  try {
    if (props.surface === "sidebar") {
      const closed = await openReportFromSidebar(tabId.value, tab.value?.windowId, target);
      if (!closed) toast(t("action.sidebarCloseFailed"));
      return;
    }
    await browser.tabs.create({
      url: browser.runtime.getURL(`/dashboard.html?tabId=${tabId.value}&section=${target}`),
    });
  } catch {
    toast(t("action.openReportFailed"));
  }
}

function toggleTheme() {
  void setPreference(resolved.value === "dark" ? "light" : "dark");
}

async function onNavKeys(event: KeyboardEvent) {
  const ids = destinations.value.map((item) => item.id);
  const index = Math.max(0, ids.indexOf(section.value));
  let next = index;
  if (event.key === "ArrowDown") next = (index + 1) % ids.length;
  else if (event.key === "ArrowUp") next = (index - 1 + ids.length) % ids.length;
  else if (event.key === "Home") next = 0;
  else if (event.key === "End") next = ids.length - 1;
  else return;
  event.preventDefault();
  const id = ids[next];
  if (!id) return;
  go(id);
  await nextTick();
  nav.value?.querySelector<HTMLButtonElement>(`[data-nav="${id}"]`)?.focus();
}

const onFocus = () => void checkFreshness();
onMounted(() => {
  void refresh(props.surface === "sidebar" ? { automatic: true } : undefined);
  window.addEventListener("focus", onFocus);
});
onUnmounted(() => window.removeEventListener("focus", onFocus));

provide(workbenchKey, {
  surface: props.surface,
  tabId,
  snapshot,
  ready,
  probing,
  probeMessage,
  preference,
  inspectionMode,
  automaticAccessGranted,
  issueFocus,
  crumb,
  go,
  toast,
  copy,
  highlight,
  clearMarks,
  refresh,
  runSiteProbe,
  setPreference,
  setInspectionMode,
  enableAutomaticChecks,
  revokeAutomaticAccess,
  openReport,
});
</script>

<template>
  <a class="skip-link" href="#workspace">{{ t("nav.skip") }}</a>
  <div class="wb" :class="surface">
    <aside class="nav-pane" :aria-label="t('wb.destinations')">
      <div v-if="surface === 'sidebar'" class="brand-mini">
        <span><img :src="brandConfig.assets.icon" alt="" /></span>
      </div>
      <div v-else class="brand-wide">
        <span class="brand-symbol"><img :src="brandConfig.assets.icon" alt="" /></span>
        <div>
          <strong
            >{{ brandName[1] }}<em v-if="brandName[2]">{{ brandName[2] }}</em></strong
          >
          <small>{{ brandConfig.identity.tagline }}</small>
        </div>
      </div>
      <nav ref="nav" class="nav-links" :aria-label="t('wb.tools')" @keydown="onNavKeys">
        <template v-for="item in destinations" :key="item.id">
          <p v-if="surface !== 'sidebar' && item.id === 'overview'" class="side-label">
            {{ t("wb.workspace") }}
          </p>
          <p v-if="surface !== 'sidebar' && item.id === 'site'" class="side-label sep">
            {{ t("wb.siteGroup") }}
          </p>
          <button
            type="button"
            class="nav-button"
            :data-nav="item.id"
            :title="item.accessibleLabel"
            :aria-label="item.accessibleLabel"
            :aria-current="section === item.id ? 'page' : undefined"
            :tabindex="section === item.id ? 0 : -1"
            @click="go(item.id)"
          >
            <component :is="icons[item.id]" class="ic" aria-hidden="true" />
            <span>{{ surface === "sidebar" ? item.short : item.label }}</span>
            <span v-if="surface !== 'sidebar' && item.id === 'site'" class="nav-badge">{{
              t("wb.siteBadge")
            }}</span>
          </button>
        </template>
      </nav>
      <div class="nav-bottom">
        <div v-if="surface !== 'sidebar'" class="privacy-tile">
          <ShieldCheck class="ic" aria-hidden="true" />
          <div>
            <strong>{{ t("wb.privacyTitle") }}</strong>
            <p>{{ t("wb.privacyText") }}</p>
          </div>
        </div>
        <button
          type="button"
          :aria-label="t('wb.preferences')"
          :aria-current="section === 'settings' ? 'page' : undefined"
          @click="go('settings')"
        >
          <Settings class="ic" aria-hidden="true" />
          <span>{{ t("wb.preferences") }}</span>
        </button>
      </div>
    </aside>

    <div class="main-pane">
      <header class="main-topbar">
        <div v-if="surface === 'sidebar'" style="min-width: 0">
          <div class="overline">
            {{ t("wb.sidebarEyebrow") }} ·
            <span>{{ currentLabel }}</span>
          </div>
          <div class="top-title" :title="audit?.page.title || undefined">
            {{ audit ? audit.page.title || t("metadata.untitled") : t("state.empty") }}
          </div>
          <div class="subtitle">
            <template v-if="audit">
              <span :title="audit.page.url">{{ hostOf(audit.page.url) }}</span>
              &nbsp;·&nbsp; {{ t("wb.localAudit") }}
            </template>
            <template v-else>{{ t("wb.noAudit") }}</template>
          </div>
        </div>
        <div v-else class="report-crumbs" style="min-width: 0">
          <div class="sx-crumbs">
            <span>{{ t("wb.workbench") }}</span>
            <span class="slash" aria-hidden="true">/</span>
            <b>{{ currentLabel }}</b>
            <template v-if="crumb">
              <span class="slash" aria-hidden="true">/</span>
              <b>{{ crumb }}</b>
            </template>
          </div>
          <div class="topbar-sub" :title="audit?.page.title || audit?.page.url">
            <template v-if="audit">
              {{ audit.page.title || t("metadata.untitled") }} · {{ hostOf(audit.page.url) }} ·
              {{ t("wb.localAudit") }}
            </template>
            <template v-else>{{ t("wb.noAudit") }}</template>
          </div>
        </div>
        <div class="top-actions">
          <span class="top-pill" :class="{ ok: ready }" role="status">
            <ShieldCheck v-if="ready && surface !== 'sidebar'" class="ic" aria-hidden="true" />
            <Check v-else-if="ready" class="ic" aria-hidden="true" />
            {{
              status === "loading"
                ? t("state.loading")
                : ready
                  ? t("wb.auditAvailable")
                  : t("wb.auditUnavailable")
            }}
          </span>
          <button
            type="button"
            class="icon-button"
            :title="resolved === 'dark' ? t('wb.useLight') : t('wb.useDark')"
            :aria-label="resolved === 'dark' ? t('wb.useLight') : t('wb.useDark')"
            @click="toggleTheme"
          >
            <Sun v-if="resolved === 'dark'" class="ic" aria-hidden="true" />
            <Moon v-else class="ic" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="icon-button"
            :title="t('wb.refresh')"
            :aria-label="t('wb.refresh')"
            :aria-busy="status === 'loading'"
            :disabled="status === 'loading' || Boolean(showSiteAccess)"
            @click="refresh({ forceFresh: true })"
          >
            <RotateCw class="ic" :class="{ spin: status === 'loading' }" aria-hidden="true" />
          </button>
        </div>
      </header>

      <main id="workspace" ref="workspace" class="main-scroll" tabindex="-1">
        <p v-if="status === 'loading' && !audit" class="callout" role="status">
          {{ t("state.loading") }}
        </p>
        <section
          v-else-if="showSiteAccess"
          class="callout site-access"
          :aria-busy="siteAccessPending"
          aria-live="polite"
          role="status"
          aria-labelledby="site-access-title"
        >
          <div>
            <h2 id="site-access-title">
              {{
                siteAccessState === "denied"
                  ? t("permission.deniedTitle")
                  : siteAccessState === "error"
                    ? t("permission.errorTitle")
                    : chooseAutomatic
                      ? t("permission.autoTitle")
                      : t("permission.checkTitle")
              }}
            </h2>
            <p v-if="siteAccessHost" class="site-access-host" translate="no">
              {{ siteAccessHost }}
            </p>
            <p>
              {{
                siteAccessState === "denied" && !chooseAutomatic
                  ? t("permission.deniedDescription", { name: brandConfig.identity.name })
                  : chooseAutomatic
                    ? t("permission.autoDescription", { name: brandConfig.identity.name })
                    : t("permission.description", { name: brandConfig.identity.name })
              }}
            </p>
            <p v-if="chooseAutomatic" class="site-access-disclosure">
              {{ t("permission.autoDisclosure", { name: brandConfig.identity.name }) }}
            </p>
            <p v-else class="site-access-disclosure">
              {{ t("permission.individualIntro") }}
            </p>
            <p v-if="error" class="is-error" role="alert">{{ error }}</p>
            <div class="actions-row" role="group" :aria-label="t('permission.checkTitle')">
              <button
                v-if="chooseAutomatic"
                type="button"
                class="primary"
                :disabled="siteAccessPending"
                :aria-busy="siteAccessPending"
                @click="enableAutomaticChecks"
              >
                {{
                  siteAccessState === "denied" || siteAccessState === "error"
                    ? t("permission.tryAgain")
                    : t("permission.autoAllow")
                }}
              </button>
              <button
                v-else-if="siteAccessHost"
                type="button"
                class="primary"
                :disabled="siteAccessPending"
                :aria-busy="siteAccessPending"
                @click="requestSiteAccess"
              >
                {{
                  siteAccessState === "denied" || siteAccessState === "error"
                    ? t("permission.tryAgain")
                    : t("permission.allow")
                }}
              </button>
              <button
                v-if="chooseAutomatic"
                type="button"
                class="secondary"
                :disabled="siteAccessPending"
                @click="setInspectionMode('individual')"
              >
                {{ t("permission.individualMode") }}
              </button>
              <button
                v-else
                type="button"
                class="secondary"
                :disabled="siteAccessPending"
                @click="enableAutomaticChecks"
              >
                {{ t("permission.switchToAuto") }}
              </button>
              <button
                type="button"
                class="secondary"
                :disabled="siteAccessPending"
                @click="dismissSiteAccess"
              >
                {{ t("permission.notNow") }}
              </button>
            </div>
            <p class="site-access-fallback">
              {{ t("permission.toolbarFallback", { name: brandConfig.identity.name }) }}
            </p>
          </div>
        </section>
        <p v-else-if="status === 'error'" class="callout is-error" role="status">{{ error }}</p>
        <p v-else-if="stale" class="callout" role="status" style="margin: 0 0 18px">
          {{ t("state.stale") }}
        </p>
        <component
          :is="views[section]"
          v-if="
            audit ||
            section === 'settings' ||
            section === 'ai-integrations' ||
            section === 'search-intelligence'
          "
          :key="section"
          :audit="audit"
        />
      </main>

      <footer class="footer">
        <template v-if="surface === 'sidebar'">
          <button type="button" class="primary" :disabled="!tabId" @click="openReport()">
            {{ t("action.openReport") }} <ArrowUpRight class="ic" aria-hidden="true" />
          </button>
        </template>
        <template v-else>
          <span class="footer-note">{{ t("wb.footerNote") }}</span>
          <button
            type="button"
            class="secondary"
            :disabled="status === 'loading'"
            :aria-busy="status === 'loading'"
            @click="refresh()"
          >
            <RotateCw class="ic" aria-hidden="true" /> {{ t("action.refresh") }}
          </button>
        </template>
      </footer>
    </div>
  </div>
  <div
    class="toast"
    :class="{
      active: toastShown,
      'has-description': toastDescription,
      'is-success': toastTone === 'success',
    }"
    role="status"
    aria-live="polite"
    aria-atomic="true"
  >
    <CircleCheck v-if="toastTone === 'success'" class="toast-icon" aria-hidden="true" />
    <span class="toast-copy"
      ><strong>{{ toastText }}</strong
      ><small v-if="toastDescription">{{ toastDescription }}</small></span
    >
    <button
      class="toast-dismiss"
      type="button"
      :tabindex="toastShown ? 0 : -1"
      :aria-hidden="!toastShown"
      :aria-label="t('action.dismiss')"
      @click="hideToast"
    >
      ×
    </button>
  </div>
</template>
