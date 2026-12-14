import { performance } from "node:perf_hooks";
import { describe, expect, it } from "vitest";
import { buildArchitecture } from "../src/services/site-architecture";
import type { CrawlPage, CrawlSession } from "../src/services/site-crawl";

function fixture(count: number, linksPerPage: number): CrawlSession {
  const origin = "https://benchmark.example";
  const pages = Array.from({ length: count }, (_, index) => {
    const url = `${origin}/page/${index}`;
    return {
      url,
      finalUrl: url,
      status: 200,
      analyzed: true,
      error: "",
      skipped: "",
      internalLinks: Array.from(
        { length: linksPerPage },
        (_, link) => `${origin}/page/${(index + link + 1) % count}`,
      ),
      canonical: "",
      fromSitemap: false,
    } as CrawlPage;
  });
  return {
    id: "benchmark",
    origin,
    scope: "origin",
    startedAt: "",
    finishedAt: null,
    robots: "read",
    sitemap: "not-read",
    sitemapUrls: 0,
    duplicates: [],
    orphans: [],
    note: "",
    startUrl: pages[0]!.url,
    status: "complete",
    partial: false,
    limitsReached: [],
    pages,
  };
}

describe("architecture benchmark", () => {
  it("measures bounded observed graph construction on representative fixtures", () => {
    for (const [name, count, links] of [
      ["small", 10, 2],
      ["medium", 50, 8],
      ["maximum", 100, 8],
      ["disconnected", 100, 0],
      ["dense", 100, 100],
    ] as const) {
      const crawl = fixture(count, links);
      buildArchitecture(crawl);
      const start = performance.now();
      let graph = buildArchitecture(crawl);
      for (let i = 0; i < 4; i++) graph = buildArchitecture(crawl);
      const milliseconds = (performance.now() - start) / 5;
      console.info(
        `architecture benchmark ${name}: ${milliseconds.toFixed(2)} ms mean, ${graph.nodes.length} nodes, ${graph.edges.length} edges`,
      );
      expect(graph.nodes.length).toBeLessThanOrEqual(100);
      expect(graph.edges.length).toBeLessThanOrEqual(5000);
    }
  });
});
