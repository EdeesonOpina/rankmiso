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
});
