import type { CrawlSession } from "./site-crawl";
import { pageIdentity, resolvedAnalyzedPages } from "./site-analysis";

const MAX_NODES = 100;
const MAX_EDGES = 5_000;

export interface ArchitectureNode {
  url: string;
  depth: number | null;
  incoming: number;
  outgoing: number;
}

export interface ArchitectureGraph {
  nodes: ArchitectureNode[];
  edges: Array<{ source: string; target: string }>;
  incomplete: boolean;
}

/** Analyze only observed, successfully analyzed pages; never request more data. */
export function buildArchitecture(
  session: CrawlSession,
  entryPoints: string[] = [],
): ArchitectureGraph {
  const resolved = resolvedAnalyzedPages(session);
  const pages = resolved.pages.slice(0, MAX_NODES);
  const byUrl = new Map(pages.map((page) => [pageIdentity(page), page]));
  const edges: ArchitectureGraph["edges"] = [];
  const outgoing = new Map<string, Set<string>>();
  const incoming = new Map<string, number>();
  let incomplete =
    session.status !== "complete" ||
    session.partial ||
    (session.limitsReached?.length ?? 0) > 0 ||
    resolved.pages.length > MAX_NODES ||
    session.pages.some(
      (page) =>
        !!page.error || !!page.skipped || page.analyzed === false || !!page.internalLinksTruncated,
    );

  for (const page of pages) {
    const source = pageIdentity(page);
    const targets = new Set<string>();
    outgoing.set(source, targets);
    for (const url of page.internalLinks) {
      const target = resolved.identityByUrl.get(url) ?? url;
      if (!byUrl.has(target) || targets.has(target)) continue;
      if (edges.length >= MAX_EDGES) {
        incomplete = true;
        continue;
      }
      targets.add(target);
      edges.push({ source, target });
      incoming.set(target, (incoming.get(target) ?? 0) + 1);
    }
  }

  const depths = new Map<string, number>();
  const queue: string[] = [];
  for (const entry of [session.startUrl, ...entryPoints]) {
    const url = resolved.identityByUrl.get(entry) ?? entry;
    if (byUrl.has(url) && !depths.has(url)) {
      depths.set(url, 0);
      queue.push(url);
    }
  }
  for (let i = 0; i < queue.length; i++) {
    const source = queue[i]!;
    for (const target of outgoing.get(source) ?? []) {
      if (depths.has(target)) continue;
      depths.set(target, depths.get(source)! + 1);
      queue.push(target);
    }
  }
  return {
    nodes: pages.map((page) => {
      const url = pageIdentity(page);
      return {
        url,
        depth: depths.get(url) ?? null,
        incoming: incoming.get(url) ?? 0,
        outgoing: outgoing.get(url)?.size ?? 0,
      };
    }),
    edges,
    incomplete,
  };
}
