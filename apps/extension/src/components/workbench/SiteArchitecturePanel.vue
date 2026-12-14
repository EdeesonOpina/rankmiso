<script setup lang="ts">
import { computed, ref } from "vue";
import type { CrawlSession } from "../../services/site-crawl";
import { buildArchitecture, type ArchitectureOpportunity } from "../../services/site-architecture";
import type { MessageKey } from "../../locales/en";
import { useI18n } from "../../composables/useI18n";

const props = defineProps<{ session: CrawlSession }>();
const { t, n } = useI18n();
const query = ref("");
const filter = ref<"all" | "deep" | "unlinked">("all");
const selected = ref("");
const zoom = ref(1);
const pan = ref({ x: 0, y: 0 });
const dragging = ref<{ x: number; y: number } | null>(null);
const labels: Record<ArchitectureOpportunity["kind"], { title: MessageKey; action: MessageKey }> = {
  deep: { title: "site.architecture.opportunity.deep", action: "site.architecture.action.deep" },
  fewIncoming: {
    title: "site.architecture.opportunity.fewIncoming",
    action: "site.architecture.action.fewIncoming",
  },
  redirect: {
    title: "site.architecture.opportunity.redirect",
    action: "site.architecture.action.redirect",
  },
  noncanonical: {
    title: "site.architecture.opportunity.noncanonical",
    action: "site.architecture.action.noncanonical",
  },
  broken: {
    title: "site.architecture.opportunity.broken",
    action: "site.architecture.action.broken",
  },
  sitemapCandidate: {
    title: "site.architecture.opportunity.sitemapCandidate",
    action: "site.architecture.action.sitemapCandidate",
  },
};
const graph = computed(() => buildArchitecture(props.session));
const visible = computed(() =>
  graph.value.nodes.filter((node) => {
    if (!node.url.toLowerCase().includes(query.value.toLowerCase())) return false;
    if (filter.value === "deep") return node.depth !== null && node.depth >= 4;
    if (filter.value === "unlinked") return graph.value.potentialOrphans.includes(node.url);
    return true;
  }),
);
const positions = computed(
  () =>
    new Map(
      visible.value.map((node, index) => {
        const angle = (2 * Math.PI * index) / Math.max(1, visible.value.length);
        return [node.url, { x: 400 + 290 * Math.cos(angle), y: 240 + 185 * Math.sin(angle) }];
      }),
    ),
);
const edges = computed(() =>
  graph.value.edges.filter(
    (edge) => positions.value.has(edge.source) && positions.value.has(edge.target),
  ),
);
const selectedNode = computed(() => graph.value.nodes.find((node) => node.url === selected.value));
const selectedPage = computed(() =>
  props.session.pages.find((page) => (page.finalUrl || page.url) === selected.value),
);
function down(event: PointerEvent) {
  dragging.value = { x: event.clientX - pan.value.x, y: event.clientY - pan.value.y };
  (event.currentTarget as Element).setPointerCapture(event.pointerId);
}
function move(event: PointerEvent) {
  if (dragging.value)
    pan.value = { x: event.clientX - dragging.value.x, y: event.clientY - dragging.value.y };
}
</script>

<template>
  <section class="sx-panel architecture" :aria-label="t('site.architecture.title')">
    <h2>{{ t("site.architecture.title") }}</h2>
    <p>{{ t("site.architecture.description") }}</p>
    <p v-if="graph.incomplete" role="status">{{ t("site.architecture.partial") }}</p>
    <p>
      {{
        t("site.architecture.counts", {
          pages: n(graph.nodes.length),
          links: n(graph.edges.length),
          orphans: n(graph.potentialOrphans.length),
        })
      }}
    </p>
    <div class="architecture-controls">
      <label>{{ t("site.architecture.search") }} <input v-model="query" type="search" /></label>
      <label
        >{{ t("site.architecture.filter") }}
        <select v-model="filter">
          <option value="all">{{ t("site.architecture.all") }}</option>
          <option value="deep">{{ t("site.architecture.deep") }}</option>
          <option value="unlinked">{{ t("site.architecture.orphans") }}</option>
        </select></label
      >
      <button type="button" @click="zoom = Math.max(0.5, zoom - 0.25)">
        {{ t("site.architecture.zoomOut") }}
      </button>
      <button type="button" @click="zoom = Math.min(3, zoom + 0.25)">
        {{ t("site.architecture.zoomIn") }}
      </button>
      <button type="button" @click="pan.x += 40">{{ t("site.architecture.panLeft") }}</button>
      <button type="button" @click="pan.x -= 40">{{ t("site.architecture.panRight") }}</button>
      <button type="button" @click="pan.y += 40">{{ t("site.architecture.panUp") }}</button>
      <button type="button" @click="pan.y -= 40">{{ t("site.architecture.panDown") }}</button>
      <button
        type="button"
        @click="
          pan = { x: 0, y: 0 };
          zoom = 1;
        "
      >
        {{ t("site.architecture.reset") }}
      </button>
    </div>
    <p v-if="!visible.length">{{ t("site.architecture.noMatches") }}</p>
    <svg
      v-else
      viewBox="0 0 800 480"
      class="architecture-graph"
      role="img"
      :aria-label="t('site.architecture.graph')"
      @pointerdown="down"
      @pointermove="move"
      @pointerup="dragging = null"
      @pointercancel="dragging = null"
    >
      <g
        :transform="`translate(${pan.x} ${pan.y}) translate(400 240) scale(${zoom}) translate(-400 -240)`"
      >
        <line
          v-for="edge in edges"
          :key="edge.source + edge.target"
          :x1="positions.get(edge.source)?.x"
          :y1="positions.get(edge.source)?.y"
          :x2="positions.get(edge.target)?.x"
          :y2="positions.get(edge.target)?.y"
          :class="{ related: selected && (edge.source === selected || edge.target === selected) }"
        />
        <g
          v-for="node in visible"
          :key="node.url"
          :transform="`translate(${positions.get(node.url)?.x} ${positions.get(node.url)?.y})`"
          tabindex="0"
          role="button"
          :aria-label="node.url"
          @click.stop="selected = node.url"
          @keydown.enter.prevent="selected = node.url"
          @keydown.space.prevent="selected = node.url"
        >
          <circle r="8" :class="{ chosen: selected === node.url }" />
          <title>{{ node.url }}</title>
        </g>
      </g>
    </svg>
    <label
      >{{ t("site.architecture.select") }}
      <select v-model="selected">
        <option value="">{{ t("site.architecture.choose") }}</option>
        <option v-for="node in visible" :key="node.url" :value="node.url">{{ node.url }}</option>
      </select></label
    >
    <section class="architecture-details" :aria-label="t('site.architecture.observations')">
      <h3>{{ t("site.architecture.observations") }}</h3>
      <p>{{ t("site.architecture.components", { count: n(graph.components.length) }) }}</p>
      <p>{{ t("site.architecture.structureNote") }}</p>
      <ul>
        <li v-for="directory in graph.directories" :key="directory.path">
          {{ directory.path }} — {{ n(directory.pages) }}
        </li>
      </ul>
      <p v-if="graph.opportunitiesTruncated">{{ t("site.architecture.opportunitiesTruncated") }}</p>
      <p v-if="!graph.opportunities.length">{{ t("site.architecture.noOpportunities") }}</p>
      <ul>
        <li v-for="(item, index) in graph.opportunities" :key="index">
          <strong>{{ t(labels[item.kind].title) }}</strong
          >: {{ item.url }}
          <span v-if="item.source"> · {{ t("site.architecture.source") }}: {{ item.source }}</span>
          <span v-if="item.detail">
            · {{ t("site.architecture.evidence") }}: {{ item.detail }}</span
          >
          <p>{{ t(labels[item.kind].action) }}</p>
        </li>
      </ul>
    </section>
    <div v-if="selectedNode" class="architecture-details">
      <h3>{{ selectedPage?.title || selectedNode.url }}</h3>
      <p>{{ selectedNode.url }}</p>
      <p>
        {{ t("site.architecture.depth") }}:
        {{ selectedNode.depth ?? t("site.architecture.unknown") }} ·
        {{ t("site.architecture.incoming") }}: {{ n(selectedNode.incoming) }} ·
        {{ t("site.architecture.outgoing") }}: {{ n(selectedNode.outgoing) }}
      </p>
      <p>
        {{ t("site.architecture.status") }}:
        {{ selectedPage?.status ?? t("site.architecture.unknown") }} ·
        {{ t("site.architecture.canonical") }}:
        {{ selectedPage?.canonical || t("site.architecture.unknown") }}
      </p>
      <p>{{ t("site.architecture.relationships") }}</p>
      <ul>
        <li
          v-for="edge in graph.edges.filter((e) => e.source === selected || e.target === selected)"
          :key="edge.source + edge.target"
        >
          {{ edge.source }} → {{ edge.target }}
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
.architecture-controls {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: end;
}
.architecture label {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  max-width: 100%;
}
.architecture select {
  max-width: 100%;
}
.architecture-graph {
  width: 100%;
  height: min(480px, 65vh);
  border: 1px solid var(--border);
  border-radius: 12px;
  margin: 16px 0;
  touch-action: none;
}
.architecture-graph line {
  stroke: var(--muted-foreground);
  opacity: 0.25;
}
.architecture-graph line.related {
  stroke: var(--primary);
  opacity: 1;
  stroke-width: 2;
}
.architecture-graph circle {
  fill: var(--primary);
  cursor: pointer;
}
.architecture-graph circle.chosen {
  stroke: var(--foreground);
  stroke-width: 3;
}
.architecture-graph g[role="button"]:focus {
  outline: none;
}
.architecture-graph g[role="button"]:focus circle {
  stroke: var(--foreground);
  stroke-width: 3;
}
.architecture-details {
  overflow-wrap: anywhere;
}
</style>
