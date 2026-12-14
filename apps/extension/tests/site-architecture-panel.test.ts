import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import SiteArchitecturePanel from "../src/components/workbench/SiteArchitecturePanel.vue";
import type { CrawlPage, CrawlSession } from "../src/services/site-crawl";

describe("Site Architecture panel", () => {
  it("selects observed pages, filters candidates and operates graph controls", async () => {
    const start = "https://example.test/";
    const candidate = "https://example.test/candidate";
    const page = (url: string, fromSitemap = false) =>
      ({
        url,
        finalUrl: url,
        status: 200,
        analyzed: true,
        error: "",
        skipped: "",
        internalLinks: [],
        fromSitemap,
        contentType: "text/html",
        title: "",
        description: "",
        canonical: "",
        robots: "",
        h1Count: 0,
        externalLinks: 0,
        indexability: "unknown",
        issues: [],
        redirectHops: [],
        depth: 0,
      }) as CrawlPage;
    const session = {
      origin: "https://example.test",
      startUrl: start,
      status: "complete",
      partial: true,
      pages: [page(start), page(candidate, true)],
    } as CrawlSession;
    const wrapper = mount(SiteArchitecturePanel, { props: { session } });
    expect(wrapper.text()).toContain("incomplete");
    const selects = wrapper.findAll("select");
    await selects[0]!.setValue("unlinked");
    expect(wrapper.findAll("svg g[role=button]")).toHaveLength(1);
    await selects[1]!.setValue(candidate);
    expect(wrapper.text()).toContain("Observed click depth: Unknown");
    await wrapper
      .findAll("button")
      .find((button) => button.text() === "Zoom in")!
      .trigger("click");
    expect(wrapper.find("svg > g").attributes("transform")).toContain("scale(1.25)");
    await wrapper
      .findAll("button")
      .find((button) => button.text() === "Pan left")!
      .trigger("click");
    expect(wrapper.find("svg > g").attributes("transform")).toContain("translate(40 0)");
  });
  it("shows arrows for one-way, reciprocal, and self links and distinguishes direction on selection", async () => {
    const origin = "https://example.test";
    const page = (path: string, links: string[]) =>
      ({
        url: `${origin}${path}`,
        finalUrl: `${origin}${path}`,
        status: 200,
        analyzed: true,
        error: "",
        skipped: "",
        internalLinks: links.map((link) => `${origin}${link}`),
        canonical: "",
        fromSitemap: false,
      }) as CrawlPage;
    const session = {
      origin,
      startUrl: `${origin}/`,
      status: "complete",
      partial: false,
      pages: [page("/", ["/a", "/"]), page("/a", ["/"])],
    } as CrawlSession;
    const wrapper = mount(SiteArchitecturePanel, { props: { session } });
    const paths = wrapper.findAll("path.architecture-edge");
    expect(paths).toHaveLength(3);
    expect(
      paths.every((path) => path.attributes("marker-end") === "url(#architecture-arrow-other)"),
    ).toBe(true);
    expect(paths.filter((path) => (path.attributes("d") ?? "").includes(" Q "))).toHaveLength(2);
    expect(paths.some((path) => (path.attributes("d") ?? "").includes(" C "))).toBe(true);
    await wrapper.findAll("select")[1]!.setValue(`${origin}/`);
    expect(wrapper.findAll("path.architecture-edge.outgoing")).toHaveLength(2);
    expect(wrapper.findAll("path.architecture-edge.incoming")).toHaveLength(1);
    expect(
      wrapper
        .findAll("li[aria-label]")
        .some((item) => item.attributes("aria-label") === `From ${origin}/a to ${origin}/`),
    ).toBe(true);
  });
});
