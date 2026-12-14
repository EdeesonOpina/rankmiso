import { afterEach, describe, expect, it, vi } from "vitest";
import { bingDate, createBingWebmasterClient } from "../src/services/bing-webmaster";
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
  it("formats Bing JSON epoch dates in UTC and rejects invalid dates", () => {
    expect(bingDate("/Date(1316156400000-0700)/")).toBe("2011-09-16T07:00:00.000Z");
    expect(bingDate(null)).toBeNull();
    expect(() => bingDate("not-a-date")).toThrow("invalid date");
  });

  it.each([400, 401, 403, 429])(
    "handles HTTP %i without exposing the provider body",
    async (status) => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(new Response("secret key in provider response", { status })),
      );
      const client = createBingWebmasterClient("private-key");
      try {
        await client.discoverSites();
        throw new Error("expected failure");
      } catch (error) {
        expect(String(error)).not.toContain("private-key");
        expect(String(error)).not.toContain("secret key in provider response");
        expect(String(error)).toContain(status === 429 ? "rate limit" : "rejected");
      }
    },
  );

  it("invalidates in-flight discovery on disconnect even if fetch ignores cancellation", async () => {
    let resolve!: (value: Response) => void;
    const fetcher = vi.fn((url: string, options: RequestInit) => {
      expect(new URL(url).origin).toBe("https://ssl.bing.com");
      expect(options.redirect).toBe("error");
      return new Promise<Response>((done) => {
        resolve = done;
      });
    });
    vi.stubGlobal("fetch", fetcher);
    const client = createBingWebmasterClient("private-key");
    const pending = client.discoverSites();
    const signal = fetcher.mock.calls[0]![1]!.signal as AbortSignal;
    client.disconnect();
    expect(signal.aborted).toBe(true);
    resolve(
      new Response(JSON.stringify({ d: [{ Url: "https://example.com/", IsVerified: true }] })),
    );
    await expect(pending).rejects.toThrow("disconnected");
    await expect(client.observations("https://example.com/", "traffic")).rejects.toThrow(
      "verified",
    );
  });
  it("times out a stalled request without exposing its URL", async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal(
        "fetch",
        vi.fn((url: string, options: RequestInit) => {
          expect(new URL(url).origin).toBe("https://ssl.bing.com");
          return new Promise<Response>((_resolve, reject) =>
            options.signal!.addEventListener("abort", () => reject(new Error("private-key"))),
          );
        }),
      );
      const pending = createBingWebmasterClient("private-key").discoverSites();
      const check = expect(pending).rejects.toThrow("timed out");
      await vi.advanceTimersByTimeAsync(15_000);
      await check;
    } finally {
      vi.useRealTimers();
    }
  });
  it("rejects unsafe counts rather than presenting rounded provider data", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ d: [{ Url: "https://example.com/", IsVerified: true }] })),
      )
      .mockResolvedValueOnce(new Response('{"d":[{"Clicks":9007199254740993}]}'));
    vi.stubGlobal("fetch", fetcher);
    const client = createBingWebmasterClient("test-key");
    await client.discoverSites();
    await expect(client.observations("https://example.com/", "traffic")).rejects.toThrow(
      "invalid data",
    );
  });

  it("rejects a redirected response even when a fetch implementation returns one", async () => {
    const response = new Response(JSON.stringify({ d: [] }));
    Object.defineProperty(response, "redirected", { value: true });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));
    await expect(createBingWebmasterClient("test-key").discoverSites()).rejects.toThrow(
      "unexpected redirect",
    );
  });

  it("treats an empty documented response as an empty site list", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ d: [] }))));
    await expect(createBingWebmasterClient("test-key").discoverSites()).resolves.toEqual([]);
  });
});
