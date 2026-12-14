import { afterEach, describe, expect, it, vi } from "vitest";
import {
  inspectSearchUrl,
  listSearchProperties,
  listSearchSitemaps,
  propertyContainsUrl,
  previousSearchPeriod,
  querySearchAnalytics,
} from "../src/services/search-console";

afterEach(() => vi.unstubAllGlobals());

describe("Search Console provider boundary", () => {
  it("matches domain and URL-prefix properties without accepting lookalike domains", () => {
    expect(propertyContainsUrl("sc-domain:example.com", "https://sub.example.com/page")).toBe(true);
    expect(propertyContainsUrl("sc-domain:example.com", "https://notexample.com/")).toBe(false);
    expect(propertyContainsUrl("https://example.com/blog/", "https://example.com/blog/post")).toBe(
      true,
    );
    expect(propertyContainsUrl("https://example.com/blog/", "https://example.com/blogger")).toBe(
      false,
    );
    expect(propertyContainsUrl("sc-creator-profile:abc", "https://example.com/")).toBe(false);
  });

  it("discovers website and platform properties using a bearer token", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          siteEntry: [
            { siteUrl: "sc-domain:example.com", permissionLevel: "siteFullUser" },
            {
              siteUrl: "sc-creator-profile:123",
              permissionLevel: "siteOwner",
              platformProperty: { platform: "YOUTUBE", handle: "@example" },
            },
          ],
        }),
      ),
    );
    vi.stubGlobal("fetch", fetcher);
    const result = await listSearchProperties("private-token");
    expect(result).toHaveLength(2);
    expect(result[1]?.platformProperty?.handle).toBe("@example");
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({
      credentials: "omit",
      redirect: "error",
      headers: { Authorization: "Bearer private-token" },
    });
  });

  it("requests generative AI metrics without displaying position or inventing absent values", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          rows: [{ keys: ["2026-06-01"], clicks: 2, impressions: 5, position: 9 }],
        }),
      ),
    );
    vi.stubGlobal("fetch", fetcher);
    const result = await querySearchAnalytics("token", "sc-domain:example.com", {
      startDate: "2026-05-18",
      endDate: "2026-06-01",
      type: "webMultimodal",
      scope: "generativeAi",
      dimensions: ["date"],
    });
    expect(result).toEqual([
      { keys: ["2026-06-01"], clicks: 2, impressions: 5, ctr: null, position: null },
    ]);
    expect(JSON.parse(fetcher.mock.calls[0]![1].body)).toMatchObject({
      scope: "generativeAi",
      type: "webMultimodal",
    });
    await expect(
      querySearchAnalytics("token", "site", {
        startDate: "2026-05-17",
        endDate: "2026-06-01",
        type: "web",
        scope: "generativeAi",
        dimensions: ["query"],
      }),
    ).rejects.toThrow("Unsupported");
  });

  it("validates inspection before requesting, refuses platform sitemaps, and sanitizes failures", async () => {
    const fetcher = vi
      .fn()
      .mockRejectedValue(new Error("Search Console secret-token https://secret"));
    vi.stubGlobal("fetch", fetcher);
    await expect(
      inspectSearchUrl("secret-token", "sc-domain:example.com", "https://other.com/"),
    ).rejects.toThrow("not within");
    await expect(listSearchSitemaps("secret-token", "sc-creator-profile:123")).rejects.toThrow(
      "unavailable",
    );
    expect(fetcher).not.toHaveBeenCalled();
    await expect(listSearchProperties("secret-token")).rejects.toThrow(
      "Check the network connection",
    );
  });
  it("validates and extracts indexed URL observations without inventing missing data", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            inspectionResult: {
              indexStatusResult: {
                coverageState: "Submitted and indexed",
                lastCrawlTime: "2026-12-01T00:00:00Z",
                googleCanonical: "https://example.com/a",
                sitemap: ["https://example.com/sitemap.xml"],
              },
            },
          }),
        ),
      ),
    );
    const result = await inspectSearchUrl(
      "token",
      "sc-domain:example.com",
      "https://example.com/a",
    );
    expect(result.coverageState).toBe("Submitted and indexed");
    expect(result.userCanonical).toBeNull();
    expect(result.sitemaps).toEqual(["https://example.com/sitemap.xml"]);
  });

  it("validates sitemap entries and retains large provider counts as strings", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            sitemap: [
              { path: "https://example.com/map.xml", errors: "9007199254740993", isPending: false },
            ],
          }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            sitemap: [{ path: "https://example.com/map.xml", errors: "not-a-count" }],
          }),
        ),
      );
    vi.stubGlobal("fetch", fetcher);
    const maps = await listSearchSitemaps("token", "sc-domain:example.com");
    expect(maps[0]).toMatchObject({ errors: "9007199254740993", warnings: null, isPending: false });
    await expect(listSearchSitemaps("token", "sc-domain:example.com")).rejects.toThrow(
      "invalid details",
    );
  });

  it("rejects malformed inspection response shapes", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify({ inspectionResult: { indexStatusResult: { sitemap: [3] } } }),
          ),
        ),
    );
    await expect(
      inspectSearchUrl("token", "sc-domain:example.com", "https://example.com/a"),
    ).rejects.toThrow("invalid inspection");
  });
  it("sends documented filters and rejects unsupported Discover combinations", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ rows: [{ keys: ["2026-12-01"], position: 12 }] })),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ rows: [{ keys: ["2026-12-01"], position: 12 }] })),
      );
    vi.stubGlobal("fetch", fetcher);
    const query = {
      startDate: "2026-11-01",
      endDate: "2026-12-01",
      type: "web" as const,
      scope: "overall" as const,
      dimensions: ["date" as const],
      countries: ["USA", "GBR"],
      devices: ["MOBILE" as const, "DESKTOP" as const],
      branded: "BRANDED" as const,
    };
    const rows = await querySearchAnalytics("token", "sc-domain:example.com", query);
    expect(rows[0]?.position).toBe(12);
    expect(JSON.parse(fetcher.mock.calls[0]![1].body).dimensionFilterGroups).toEqual([
      {
        groupType: "and",
        filterLists: [
          { dimension: "country", expressions: ["USA", "GBR"] },
          { dimension: "device", expressions: ["MOBILE", "DESKTOP"] },
        ],
        filters: [
          { dimension: "brandedClassification", operator: "equals", expression: "BRANDED" },
        ],
      },
    ]);
    await expect(
      querySearchAnalytics("token", "site", { ...query, countries: ["US"] }),
    ).rejects.toThrow("Invalid country");
    await expect(
      querySearchAnalytics("token", "site", { ...query, branded: "invalid" as never }),
    ).rejects.toThrow("Invalid Search Console filter");
    await expect(
      querySearchAnalytics("token", "site", { ...query, countries: "USA" as never }),
    ).rejects.toThrow("Invalid Search Console filter");
    await expect(
      querySearchAnalytics("token", "site", { ...query, type: "discover" }),
    ).rejects.toThrow("not supported for Discover");
    expect(fetcher).toHaveBeenCalledOnce();
    const discoverRows = await querySearchAnalytics("token", "site", {
      ...query,
      type: "discover",
      devices: [],
      branded: undefined,
    });
    expect(discoverRows[0]?.position).toBeNull();
  });
  it("computes immediately preceding equal-length periods across leap days and years", () => {
    expect(previousSearchPeriod("2024-03-01", "2024-03-03")).toEqual({
      startDate: "2024-02-27",
      endDate: "2024-02-29",
    });
    expect(previousSearchPeriod("2026-01-01", "2026-01-01")).toEqual({
      startDate: "2025-12-31",
      endDate: "2025-12-31",
    });
    expect(() => previousSearchPeriod("2026-02-30", "2026-03-01")).toThrow("Invalid");
  });

  it("rejects invalid metrics and impossible aggregate response shapes", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ rows: [{ clicks: -1 }] })))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ rows: [{ clicks: 1 }, { clicks: 2 }] })),
      );
    vi.stubGlobal("fetch", fetcher);
    const query = {
      startDate: "2026-11-01",
      endDate: "2026-11-01",
      scope: "overall" as const,
      type: "web" as const,
      dimensions: [],
    };
    await expect(querySearchAnalytics("token", "site", query)).rejects.toThrow("invalid analytics");
    await expect(querySearchAnalytics("token", "site", query)).rejects.toThrow("invalid analytics");
  });
});
