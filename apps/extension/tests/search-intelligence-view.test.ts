import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  manifest: vi.fn(),
  available: true,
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
    get identity() {
      return harness.available ? harness.identity : undefined;
    },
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
import { SearchConsoleError } from "../src/services/search-console";

describe("Search Intelligence", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    harness.available = true;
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
  it("compares two ungrouped provider aggregates without summing report rows", async () => {
    const wrapper = mount(SearchIntelligenceView);
    await wrapper.find("button").trigger("click");
    await flushPromises();
    const dates = wrapper.findAll('input[type="date"]');
    await dates[0]!.setValue("2026-06-01");
    await dates[1]!.setValue("2026-06-03");
    harness.query.mockResolvedValueOnce([
      { keys: [], clicks: 10, impressions: 100, ctr: 0.1, position: 3 },
    ]);
    harness.query.mockResolvedValueOnce([]);
    await wrapper
      .findAll("button")
      .find((button) => button.text() === "Compare previous period")!
      .trigger("click");
    await flushPromises();
    expect(harness.query).toHaveBeenCalledTimes(2);
    expect(harness.query.mock.calls[0]![2]).toMatchObject({
      startDate: "2026-06-01",
      endDate: "2026-06-03",
      dimensions: [],
    });
    expect(harness.query.mock.calls[1]![2]).toMatchObject({
      startDate: "2026-05-29",
      endDate: "2026-05-31",
      dimensions: [],
    });
    expect(wrapper.text()).toContain("Previous period: 2026-05-29 to 2026-05-31");
    expect(wrapper.text()).toContain("10.00%");
  });
  it("disconnects a locally expired token and asks the user to reconnect", async () => {
    const wrapper = mount(SearchIntelligenceView);
    await wrapper.find("button").trigger("click");
    await flushPromises();
    harness.query.mockRejectedValueOnce(
      new SearchConsoleError(
        "Search Console authorization expired or was revoked.",
        "unauthorized",
      ),
    );
    await wrapper
      .findAll("button")
      .find((button) => button.text() === "Load report")!
      .trigger("click");
    await flushPromises();
    expect(wrapper.text()).toContain("authorization expired or was revoked");
    expect(wrapper.text()).toContain("Connect Google");
    expect(harness.identity.removeCachedAuthToken).toHaveBeenCalledWith({ token: "private" });
  });
  it("clears incompatible selections when switching to Discover", async () => {
    const wrapper = mount(SearchIntelligenceView);
    await wrapper.find("button").trigger("click");
    await flushPromises();
    const selects = wrapper.findAll("select");
    await selects[3]!.setValue("query");
    await selects[2]!.setValue("discover");
    expect((selects[3]!.element as HTMLSelectElement).value).toBe("date");
    expect(selects[3]!.find('option[value="query"]').attributes("disabled")).toBeDefined();
    expect(selects[3]!.find('option[value="device"]').attributes("disabled")).toBeDefined();
    expect(selects[4]!.attributes("disabled")).toBeDefined();
  });
  it("resolves optional Identity after permission is granted", async () => {
    harness.available = false;
    harness.permissions.request.mockImplementationOnce(async () => {
      harness.available = true;
      return true;
    });
    const wrapper = mount(SearchIntelligenceView);
    const connect = wrapper.findAll("button").find((button) => button.text() === "Connect Google")!;
    expect(connect.attributes("disabled")).toBeUndefined();
    await connect.trigger("click");
    await flushPromises();
    expect(harness.identity.getAuthToken).toHaveBeenCalledOnce();
    expect(wrapper.text()).toContain("sc-domain:example.com");
  });
});
