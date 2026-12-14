import { afterEach, describe, expect, it, vi } from "vitest";
import { createBingWebmasterClient } from "../src/services/bing-webmaster";
afterEach(() => vi.unstubAllGlobals());
describe("Bing Webmaster request boundary", () => {
  it("uses only verified properties and documented endpoints, then clears the session key", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            d: [
              { Url: "https://example.com/", IsVerified: true },
              { Url: "https://other.test/", IsVerified: false },
            ],
          }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ d: [{ Date: "/Date(0)/", Clicks: 3, Impressions: 20 }] })),
      );
    vi.stubGlobal("fetch", fetcher);
    const client = createBingWebmasterClient("test-private-key");
    expect(await client.discoverSites()).toEqual([{ url: "https://example.com/" }]);
    await expect(client.observations("https://other.test/", "traffic")).rejects.toThrow("verified");
    expect((await client.observations("https://example.com/", "traffic"))[0]).toMatchObject({
      clicks: 3,
      impressions: 20,
      crawlErrors: null,
    });
    const url = new URL(fetcher.mock.calls[1]![0]);
    expect(url.origin).toBe("https://ssl.bing.com");
    expect(url.pathname).toBe("/webmaster/api.svc/json/GetRankAndTrafficStats");
    expect(fetcher.mock.calls[1]![1]).toMatchObject({
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
    });
    client.disconnect();
    await expect(client.discoverSites()).rejects.toThrow("not connected");
  });
  it("never includes the key or provider response in network errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockRejectedValue(
          new Error("test-private-key https://ssl.bing.com/?apikey=test-private-key"),
        ),
    );
    const client = createBingWebmasterClient("test-private-key");
    await expect(client.discoverSites()).rejects.toThrow("Check your connection or API key");
    try {
      await client.discoverSites();
    } catch (error) {
      expect(String(error)).not.toContain("test-private-key");
    }
  });
  it("rejects malformed site and report data", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ d: [{ Url: "https://example.com/", IsVerified: "yes" }] })),
        ),
    );
    await expect(createBingWebmasterClient("key").discoverSites()).rejects.toThrow("invalid sites");
  });
});
