import { describe, expect, it } from "vitest";
import { buildArchitecture } from "../src/services/site-architecture";
import type { CrawlPage, CrawlSession } from "../src/services/site-crawl";

const origin = "https://example.test";
function page(path: string, links: string[] = [], overrides: Partial<CrawlPage> = {}): CrawlPage {
  const url = `${origin}${path}`;
  return {
    url,
    finalUrl: url,
    status: 200,
    analyzed: true,
    error: "",
    skipped: "",
    internalLinks: links.map((link) => `${origin}${link}`),
    ...overrides,
  } as CrawlPage;
}
function session(pages: CrawlPage[], overrides: Partial<CrawlSession> = {}): CrawlSession {
  return {
    pages,
    origin,
    startUrl: `${origin}/`,
    status: "complete",
    partial: false,
    limitsReached: [],
    ...overrides,
  } as CrawlSession;
}

describe("observed site architecture", () => {
  it("uses breadth-first link distance, deduplicates edges, and resolves redirects", () => {
    const result = buildArchitecture(
      session([
        page("/", ["/alias", "/alias", "/b"]),
        page("/alias", [], { finalUrl: `${origin}/a` }),
        page("/a", ["/b"]),
        page("/b", ["/c"]),
        page("/c"),
        page("/unlinked"),
      ]),
    );
    expect(result.edges).toHaveLength(4);
    expect(result.nodes.map(({ url, depth }) => [url, depth])).toEqual([
      [`${origin}/`, 0],
      [`${origin}/a`, 1],
      [`${origin}/b`, 1],
      [`${origin}/c`, 2],
      [`${origin}/unlinked`, null],
    ]);
    expect(result.incomplete).toBe(false);
  });

  it("accepts additional entry points and flags incomplete observations", () => {
    const result = buildArchitecture(
      session([page("/"), page("/a", ["/b"]), page("/b")], { partial: true }),
      [`${origin}/a`],
    );
    expect(result.nodes.map((node) => node.depth)).toEqual([0, 0, 1]);
    expect(result.incomplete).toBe(true);
  });

  it("bounds nodes and edges without representing unknown depths as zero", () => {
    const pages = Array.from({ length: 101 }, (_, index) =>
      page(
        index ? `/${index}` : "/",
        Array.from({ length: 100 }, (_, n) => (n ? `/${n}` : "/")),
      ),
    );
    const graph = buildArchitecture(session(pages));
    expect(graph.nodes).toHaveLength(100);
    expect(graph.edges).toHaveLength(5000);
    expect(graph.incomplete).toBe(true);
  });
  it("normalizes fragment links while retaining distinct query strings", () => {
    const graph = buildArchitecture(
      session([
        page("/", ["/a?x=1#part", "/a?x=2", "/a?x=1#other"]),
        page("/a?x=1"),
        page("/a?x=2"),
      ]),
    );
    expect(graph.edges).toHaveLength(2);
    expect(graph.nodes.slice(1).map((node) => node.depth)).toEqual([1, 1]);
  });

  it("labels sitemap pages with no observed incoming link as candidates", () => {
    const graph = buildArchitecture(
      session([page("/"), page("/candidate", [], { fromSitemap: true })], { partial: true }),
    );
    expect(graph.potentialOrphans).toEqual([`${origin}/candidate`]);
    expect(graph.incomplete).toBe(true);
  });
  it("reports observed redirect, canonical and failed targets without inferring canonical edges", () => {
    const graph = buildArchitecture(
      session([
        page("/", ["/old", "/bad"]),
        page("/old", [], { finalUrl: `${origin}/new` }),
        page("/new", [], { canonical: `${origin}/canonical` }),
        page("/canonical"),
        page("/bad", [], { status: 404, error: "HTTP 404", analyzed: false }),
      ]),
    );
    expect(graph.opportunities).toContainEqual({
      kind: "redirect",
      source: `${origin}/`,
      url: `${origin}/old`,
      detail: `${origin}/new`,
    });
    expect(graph.opportunities).toContainEqual({
      kind: "noncanonical",
      source: `${origin}/`,
      url: `${origin}/new`,
      detail: `${origin}/canonical`,
    });
    expect(graph.opportunities).toContainEqual({
      kind: "broken",
      source: `${origin}/`,
      url: `${origin}/bad`,
    });
    expect(graph.edges).not.toContainEqual({ source: `${origin}/`, target: `${origin}/canonical` });
    expect(graph.incomplete).toBe(true);
  });

  it("tracks disconnected observed components, cycles, and sitemap redirect aliases", () => {
    const graph = buildArchitecture(
      session([
        page("/", ["/a"]),
        page("/a", ["/"]),
        page("/old", [], { fromSitemap: true, finalUrl: `${origin}/orphan` }),
        page("/orphan"),
        page("/docs/topic"),
      ]),
    );
    expect(graph.components.map((group) => group.length)).toEqual([2, 1, 1]);
    expect(graph.potentialOrphans).toEqual([`${origin}/orphan`]);
    expect(graph.directories).toContainEqual({ path: "/docs/", pages: 1 });
  });

  it("does not invent orphan candidates when a link falls beyond the drawn edge limit", () => {
    const pages = Array.from({ length: 100 }, (_, index) =>
      page(
        index ? `/${index}` : "/",
        Array.from({ length: 100 }, (_, n) => (n ? `/${n}` : "/")),
        index === 99 ? { fromSitemap: true } : {},
      ),
    );
    const graph = buildArchitecture(session(pages));
    expect(graph.edges).toHaveLength(5000);
    expect(graph.incomplete).toBe(true);
    expect(graph.potentialOrphans).not.toContain(`${origin}/99`);
    expect(graph.nodes.find((node) => node.url === `${origin}/99`)?.incoming).toBe(100);
  });
  it("excludes every supplied entry point from orphan and low-incoming suggestions", () => {
    const graph = buildArchitecture(
      session([page("/"), page("/extra", [], { fromSitemap: true })]),
      [`${origin}/extra`],
    );
    expect(graph.nodes.find((node) => node.url === `${origin}/extra`)?.depth).toBe(0);
    expect(graph.potentialOrphans).not.toContain(`${origin}/extra`);
    expect(
      graph.opportunities.some(
        (item) => item.url === `${origin}/extra` && item.kind === "fewIncoming",
      ),
    ).toBe(false);
  });

  it("avoids interpreting conflicting or non-HTML canonicals as conclusive", () => {
    const graph = buildArchitecture(
      session([
        page("/", ["/conflict", "/file", "/outside", "/self"]),
        page("/conflict", [], { canonical: `${origin}/a`, canonicalCount: 2 }),
        page("/file", [], { canonical: `${origin}/a`, nonHtml: true }),
        page("/outside", [], { canonical: "https://other.test/page", canonicalCount: 1 }),
        page("/self", [], { canonical: `${origin}/self`, canonicalCount: 1 }),
      ]),
    );
    const findings = graph.opportunities.filter((item) => item.kind === "noncanonical");
    expect(findings).toEqual([
      {
        kind: "noncanonical",
        source: `${origin}/`,
        url: `${origin}/outside`,
        detail: "https://other.test/page",
      },
    ]);
  });
  it("reports observed canonical redirects and conflicting declarations without inventing a canonical edge", () => {
    const graph = buildArchitecture(
      session([
        page("/", ["/article", "/conflict"]),
        page("/article", [], { canonical: `${origin}/old`, canonicalCount: 1 }),
        page("/old", [], { finalUrl: `${origin}/new` }),
        page("/new"),
        page("/conflict", [], { canonical: `${origin}/new`, canonicalCount: 2 }),
      ]),
    );
    expect(graph.opportunities).toContainEqual({
      kind: "canonicalRedirect",
      source: `${origin}/`,
      url: `${origin}/article`,
      detail: `${origin}/old → ${origin}/new`,
    });
    expect(graph.opportunities).toContainEqual({
      kind: "canonicalConflict",
      source: `${origin}/`,
      url: `${origin}/conflict`,
      detail: "2",
    });
    expect(graph.edges).not.toContainEqual({
      source: `${origin}/article`,
      target: `${origin}/new`,
    });
  });

  it("does not identify disconnected sections relative to an unobserved entry", () => {
    const graph = buildArchitecture(session([page("/a"), page("/b")]));
    expect(graph.components).toHaveLength(2);
    expect(graph.opportunities.some((item) => item.kind === "disconnected")).toBe(false);
  });
});
