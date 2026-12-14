import { crawlUrl, type CrawlSession } from "./site-crawl";
import { pageIdentity, resolvedAnalyzedPages } from "./site-analysis";

const MAX_NODES = 100;
const MAX_EDGES = 5_000;

export interface ArchitectureNode {
  url: string;
  depth: number | null;
  incoming: number;
  outgoing: number;
}

export interface ArchitectureOpportunity {
  kind:
    | "deep"
    | "fewIncoming"
    | "redirect"
    | "noncanonical"
    | "canonicalConflict"
    | "canonicalRedirect"
    | "broken"
    | "sitemapCandidate"
    | "disconnected";
  url: string;
  source?: string;
  detail?: string;
}

export interface ArchitectureGraph {
  nodes: ArchitectureNode[];
  edges: Array<{ source: string; target: string }>;
  incomplete: boolean;
  potentialOrphans: string[];
  components: string[][];
  directories: Array<{ path: string; pages: number }>;
  opportunities: ArchitectureOpportunity[];
  opportunitiesTruncated: boolean;
}

/** Analyze only observed, successfully analyzed pages; never request more data. */
export function buildArchitecture(
  session: CrawlSession,
  entryPoints: string[] = [],
): ArchitectureGraph {
  const resolved = resolvedAnalyzedPages(session);
  const pages = resolved.pages.slice(0, MAX_NODES);
  const byUrl = new Map(
    pages.map((page) => [crawlUrl(pageIdentity(page), session.origin) ?? pageIdentity(page), page]),
  );
  const identities = new Map<string, string>();
  for (const [alias, target] of resolved.identityByUrl) {
    const normalizedAlias = crawlUrl(alias, session.origin);
    const normalizedTarget = crawlUrl(target, session.origin);
    if (normalizedAlias && normalizedTarget) identities.set(normalizedAlias, normalizedTarget);
  }
  const edges: ArchitectureGraph["edges"] = [];
  const outgoing = new Map<string, Set<string>>();
  const observedOutgoing = new Map<string, number>();
  const observedIncoming = new Set<string>();
  const observedCounts = new Map<string, number>();
  const sitemapPages = new Set<string>();
  const failedPages = new Set<string>();
  const opportunities: ArchitectureOpportunity[] = [];
  let opportunitiesTruncated = false;
  const opportunityKeys = new Set<string>();
  function addOpportunity(item: ArchitectureOpportunity) {
    const key = `${item.kind}\0${item.source ?? ""}\0${item.url}`;
    if (opportunityKeys.has(key)) return;
    opportunityKeys.add(key);
    if (opportunities.length < 200) opportunities.push(item);
    else opportunitiesTruncated = true;
  }
  for (const page of session.pages) {
    const original = crawlUrl(page.url, session.origin);
    if (!original) continue;
    const identity = identities.get(original) ?? original;
    if (page.fromSitemap && identities.has(original)) sitemapPages.add(identity);
    if (!page.skipped && (page.error || (page.status !== null && page.status >= 400)))
      failedPages.add(original);
  }
  let incomplete =
    session.status !== "complete" ||
    session.partial ||
    (session.limitsReached?.length ?? 0) > 0 ||
    resolved.pages.length > MAX_NODES ||
    session.pages.some(
      (page) =>
        !!page.error || !!page.skipped || page.analyzed === false || !!page.internalLinksTruncated,
    );

  const normalizedLinks = new Map<string, string | null>();
  for (const page of pages) {
    const source = crawlUrl(pageIdentity(page), session.origin) ?? pageIdentity(page);
    const targets = new Set<string>();
    const observedTargets = new Set<string>();
    outgoing.set(source, targets);
    for (const url of page.internalLinks) {
      const cacheKey = url.startsWith("/") ? `${source}\0${url}` : url;
      let normalized = normalizedLinks.get(cacheKey);
      if (normalized === undefined) {
        normalized = crawlUrl(url, source);
        normalizedLinks.set(cacheKey, normalized);
      }
      if (!normalized) continue;
      const target = identities.get(normalized) ?? normalized;
      if (failedPages.has(normalized)) addOpportunity({ kind: "broken", source, url: normalized });
      if (target !== normalized)
        addOpportunity({ kind: "redirect", source, url: normalized, detail: target });
      const targetPage = byUrl.get(target);
      if (targetPage) {
        observedIncoming.add(target);
        if (!observedTargets.has(target)) {
          observedTargets.add(target);
          observedCounts.set(target, (observedCounts.get(target) ?? 0) + 1);
        }
        // A single extracted canonical is not decisive when declarations conflict.
        if (!targetPage.nonHtml && (targetPage.canonicalCount ?? 0) > 1)
          addOpportunity({
            kind: "canonicalConflict",
            source,
            url: target,
            detail: String(targetPage.canonicalCount),
          });
        const canonical =
          !targetPage.nonHtml && (targetPage.canonicalCount ?? 1) <= 1 && targetPage.canonical
            ? crawlUrl(targetPage.canonical, target)
            : null;
        if (canonical && canonical !== target)
          addOpportunity({ kind: "noncanonical", source, url: target, detail: canonical });
        const resolvedCanonical = canonical ? identities.get(canonical) : undefined;
        if (canonical && resolvedCanonical && resolvedCanonical !== canonical)
          addOpportunity({
            kind: "canonicalRedirect",
            source,
            url: target,
            detail: `${canonical} → ${resolvedCanonical}`,
          });
      }
      if (!targetPage || targets.has(target)) continue;
      if (edges.length >= MAX_EDGES) {
        incomplete = true;
        continue;
      }
      targets.add(target);
      edges.push({ source, target });
    }
    observedOutgoing.set(source, observedTargets.size);
  }

  const depths = new Map<string, number>();
  const queue: string[] = [];
  for (const entry of [session.startUrl, ...entryPoints]) {
    const normalized = crawlUrl(entry, session.origin);
    if (!normalized) continue;
    const url = identities.get(normalized) ?? normalized;
    if (byUrl.has(url) && !depths.has(url)) {
      depths.set(url, 0);
      queue.push(url);
    }
  }
  const entryNodes = new Set(queue);
  for (let i = 0; i < queue.length; i++) {
    const source = queue[i]!;
    for (const target of outgoing.get(source) ?? []) {
      if (depths.has(target)) continue;
      depths.set(target, depths.get(source)! + 1);
      queue.push(target);
    }
  }
  const nodes = pages.map((page) => {
    const url = crawlUrl(pageIdentity(page), session.origin) ?? pageIdentity(page);
    return {
      url,
      depth: depths.get(url) ?? null,
      incoming: observedCounts.get(url) ?? 0,
      outgoing: observedOutgoing.get(url) ?? 0,
    };
  });
  const potentialOrphans = nodes
    .filter(
      (node) =>
        sitemapPages.has(node.url) && !entryNodes.has(node.url) && !observedIncoming.has(node.url),
    )
    .map((node) => node.url);
  for (const node of nodes) {
    if (node.depth !== null && node.depth >= 4)
      addOpportunity({ kind: "deep", url: node.url, detail: String(node.depth) });
    const count = observedCounts.get(node.url) ?? 0;
    if (!entryNodes.has(node.url) && count <= 1)
      addOpportunity({ kind: "fewIncoming", url: node.url, detail: String(count) });
  }
  for (const url of potentialOrphans) addOpportunity({ kind: "sitemapCandidate", url });
  const neighbors = new Map(nodes.map((node) => [node.url, new Set<string>()]));
  for (const edge of edges) {
    neighbors.get(edge.source)?.add(edge.target);
    neighbors.get(edge.target)?.add(edge.source);
  }
  const seen = new Set<string>();
  const components: string[][] = [];
  for (const node of nodes) {
    if (seen.has(node.url)) continue;
    const component = [node.url];
    seen.add(node.url);
    for (let i = 0; i < component.length; i++)
      for (const next of neighbors.get(component[i]!) ?? []) {
        if (!seen.has(next)) {
          seen.add(next);
          component.push(next);
        }
      }
    components.push(component);
  }
  for (const component of components) {
    if (entryNodes.size && !component.some((url) => entryNodes.has(url)))
      addOpportunity({
        kind: "disconnected",
        url: component[0]!,
        detail: String(component.length),
      });
  }
  const directoryCounts = new Map<string, number>();
  for (const node of nodes) {
    let path: string;
    try {
      path = new URL(node.url).pathname;
    } catch {
      continue;
    }
    const segment = path.split("/")[1];
    const directory = segment ? `/${segment}/` : "/";
    directoryCounts.set(directory, (directoryCounts.get(directory) ?? 0) + 1);
  }
  return {
    nodes,
    edges,
    incomplete,
    potentialOrphans,
    components,
    directories: [...directoryCounts].map(([path, pages]) => ({ path, pages })),
    opportunities,
    opportunitiesTruncated,
  };
}
