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
  canonicalConflict: {
    title: "site.architecture.opportunity.canonicalConflict",
    action: "site.architecture.action.canonicalConflict",
  },
  canonicalRedirect: {
    title: "site.architecture.opportunity.canonicalRedirect",
    action: "site.architecture.action.canonicalRedirect",
  },
  disconnected: {
    title: "site.architecture.opportunity.disconnected",
    action: "site.architecture.action.disconnected",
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
const edgeKeys = computed(
  () => new Set(edges.value.map((edge) => `${edge.source}\0${edge.target}`)),
);
function edgePath(edge: { source: string; target: string }): string {
  const from = positions.value.get(edge.source)!;
  const to = positions.value.get(edge.target)!;
  if (edge.source === edge.target)
    return `M ${from.x + 6} ${from.y - 6} C ${from.x + 48} ${from.y - 54}, ${from.x - 48} ${from.y - 54}, ${from.x - 6} ${from.y - 6}`;
  if (!edgeKeys.value.has(`${edge.target}\0${edge.source}`))
    return `M ${from.x} ${from.y} L ${to.x} ${to.y}`;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy) || 1;
  return `M ${from.x} ${from.y} Q ${(from.x + to.x) / 2 - (dy / distance) * 25} ${(from.y + to.y) / 2 + (dx / distance) * 25} ${to.x} ${to.y}`;
}
function edgeDirection(edge: {
  source: string;
  target: string;
}): "incoming" | "outgoing" | "other" {
  if (selected.value && edge.source === selected.value) return "outgoing";
  if (selected.value && edge.target === selected.value) return "incoming";
  return "other";
}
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
    <p>{{ t("site.architecture.directionLegend") }}</p>
    <svg
      v-if="visible.length"
      viewBox="0 0 800 480"
      class="architecture-graph"
      role="img"
      :aria-label="t('site.architecture.graph')"
      @pointerdown="down"
      @pointermove="move"
      @pointerup="dragging = null"
      @pointercancel="dragging = null"
    >
      <defs>
        <marker
          v-for="direction in ['other', 'incoming', 'outgoing'] as const"
          :id="`architecture-arrow-${direction}`"
          :key="direction"
          markerWidth="8"
          markerHeight="8"
          refX="18"
          refY="4"
          orient="auto"
          markerUnits="userSpaceOnUse"
        >
          <path d="M 0 0 L 8 4 L 0 8 Z" :class="`marker-${direction}`" />
        </marker>
      </defs>
      <g
        :transform="`translate(${pan.x} ${pan.y}) translate(400 240) scale(${zoom}) translate(-400 -240)`"
      >
        <path
          v-for="edge in edges"
          :key="`${edge.source}\0${edge.target}`"
          class="architecture-edge"
          :class="edgeDirection(edge)"
          :d="edgePath(edge)"
          :marker-end="`url(#architecture-arrow-${edgeDirection(edge)})`"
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
          :key="`${edge.source}\0${edge.target}`"
          :aria-label="
            t('site.architecture.edgeLabel', { source: edge.source, target: edge.target })
          "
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
.architecture-edge {
  fill: none;
  stroke: var(--muted);
  opacity: 0.4;
}
.architecture-edge.incoming {
  stroke: var(--success);
  opacity: 1;
  stroke-width: 2;
}
.architecture-edge.outgoing {
  stroke: var(--accent);
  opacity: 1;
  stroke-width: 2;
}
.marker-other {
  fill: var(--muted);
}
.marker-incoming {
  fill: var(--success);
}
.marker-outgoing {
  fill: var(--accent);
}
.architecture-graph circle {
  fill: var(--accent);
  cursor: pointer;
}
.architecture-graph circle.chosen {
  stroke: var(--ink);
  stroke-width: 3;
}
.architecture-graph g[role="button"]:focus {
  outline: none;
}
.architecture-graph g[role="button"]:focus circle {
  stroke: var(--ink);
  stroke-width: 3;
}
.architecture-details {
  overflow-wrap: anywhere;
}
</style>
