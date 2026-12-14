import { afterEach, describe, expect, it, vi } from "vitest";
import {
  inspectSearchUrl,
  listSearchProperties,
  listSearchSitemaps,
  propertyContainsUrl,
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
});
