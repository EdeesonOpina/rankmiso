import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  manifest: vi.fn(),
  permissions: { request: vi.fn() },
  identity: { getAuthToken: vi.fn(), removeCachedAuthToken: vi.fn() },
  list: vi.fn(),
  query: vi.fn(),
  inspect: vi.fn(),
  sitemaps: vi.fn(),
}));
vi.mock("wxt/browser", () => ({
  browser: {
    runtime: { getManifest: harness.manifest },
    permissions: harness.permissions,
    identity: harness.identity,
  },
}));
vi.mock("../src/services/search-console", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/services/search-console")>()),
  listSearchProperties: harness.list,
  querySearchAnalytics: harness.query,
  inspectSearchUrl: harness.inspect,
  listSearchSitemaps: harness.sitemaps,
}));
import SearchIntelligenceView from "../src/components/workbench/SearchIntelligenceView.vue";

describe("Search Intelligence", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    harness.manifest.mockReturnValue({ oauth2: { client_id: "public-client" } });
    harness.permissions.request.mockResolvedValue(true);
    harness.identity.getAuthToken.mockResolvedValue({ token: "private" });
    harness.identity.removeCachedAuthToken.mockResolvedValue(undefined);
    harness.list.mockResolvedValue([
      { siteUrl: "sc-domain:example.com", permissionLevel: "siteOwner" },
    ]);
    harness.query.mockResolvedValue([
      { keys: ["2026-06-01"], clicks: 3, impressions: 10, ctr: 0.3, position: null },
    ]);
  });

  it("explains missing configuration without requesting access", () => {
    harness.manifest.mockReturnValue({});
    const wrapper = mount(SearchIntelligenceView);
    expect(wrapper.text()).toContain("no Google OAuth client ID configured");
    expect(wrapper.find("button").attributes("disabled")).toBeDefined();
    expect(harness.permissions.request).not.toHaveBeenCalled();
  });

  it("connects on action, renders provider rows and clears cached credentials on disconnect", async () => {
    const wrapper = mount(SearchIntelligenceView);
    await wrapper.find("button").trigger("click");
    await flushPromises();
    expect(wrapper.text()).toContain("sc-domain:example.com");
    const load = wrapper.findAll("button").find((button) => button.text() === "Load report");
    await load!.trigger("click");
    await flushPromises();
    expect(harness.query).toHaveBeenCalledOnce();
    expect(wrapper.text()).toContain("30.00%");
    await wrapper
      .findAll("button")
      .find((button) => button.text() === "Disconnect Google")!
      .trigger("click");
    await flushPromises();
    expect(harness.identity.removeCachedAuthToken).toHaveBeenCalledWith({ token: "private" });
    expect(wrapper.text()).not.toContain("30.00%");
  });
  it("shows structured inspection and sitemap results on explicit requests", async () => {
    harness.inspect.mockResolvedValue({
      coverageState: "Indexed",
      indexingState: null,
      robotsTxtState: null,
      pageFetchState: null,
      lastCrawlTime: null,
      googleCanonical: "https://example.com/a",
      userCanonical: null,
      sitemaps: [],
    });
    harness.sitemaps.mockResolvedValue([
      {
        path: "https://example.com/sitemap.xml",
        lastSubmitted: null,
        lastDownloaded: null,
        isPending: false,
        errors: "0",
        warnings: null,
      },
    ]);
    const wrapper = mount(SearchIntelligenceView);
    await wrapper.find("button").trigger("click");
    await flushPromises();
    await wrapper.find('input[type="url"]').setValue("https://example.com/a");
    await wrapper
      .findAll("button")
      .find((button) => button.text() === "Inspect URL")!
      .trigger("click");
    await flushPromises();
    expect(wrapper.text()).toContain("Indexed");
    expect(wrapper.text()).toContain("Google-selected canonical");
    await wrapper
      .findAll("button")
      .filter((button) => button.text() === "Load report")[1]!
      .trigger("click");
    await flushPromises();
    expect(wrapper.text()).toContain("https://example.com/sitemap.xml");
  });
});
