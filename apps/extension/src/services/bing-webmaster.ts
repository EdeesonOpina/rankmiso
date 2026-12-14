/** Documented read-only Bing Webmaster JSON methods. API keys remain in this closure. */
const BASE = "https://ssl.bing.com/webmaster/api.svc/json/";
const MAX_BYTES = 1_000_000;
const TIMEOUT_MS = 15_000;
type Method =
  "GetUserSites" | "GetRankAndTrafficStats" | "GetQueryStats" | "GetPageStats" | "GetCrawlStats";
export interface BingSite {
  url: string;
}
export interface BingObservation {
  date: string | null;
  label: string | null;
  clicks: number | null;
  impressions: number | null;
  crawledPages: number | null;
  crawlErrors: number | null;
}
class BingError extends Error {}
function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function nullableString(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw new BingError("Bing returned invalid data.");
  return value;
}
function nullableNumber(value: unknown): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    throw new BingError("Bing returned invalid data.");
  return value;
}
/** Bing JSON dates encode milliseconds since the Unix epoch; show the instant in UTC. */
export function bingDate(value: unknown): string | null {
  const text = nullableString(value);
  if (text === null) return null;
  const match = /^\/Date\((-?\d+)(?:[+-]\d{4})?\)\/$/.exec(text);
  if (!match) throw new BingError("Bing returned an invalid date.");
  const time = Number(match[1]);
  if (!Number.isSafeInteger(time) || !Number.isFinite(new Date(time).getTime()))
    throw new BingError("Bing returned an invalid date.");
  return new Date(time).toISOString();
}
async function readJson(response: Response): Promise<unknown> {
  if (!response.body) throw new BingError("Bing returned an empty response.");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) throw new BingError("Bing response is too large.");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  } catch {
    throw new BingError("Bing returned invalid JSON.");
  }
}
export function createBingWebmasterClient(apiKey: string) {
  let key = apiKey.trim();
  let sites: string[] = [];
  let generation = 0;
  const pending = new Set<AbortController>();
  async function request(method: Method, site?: string): Promise<unknown[]> {
    if (!key) throw new BingError("Bing is not connected.");
    if (site && !sites.includes(site)) throw new BingError("Select a verified Bing site first.");
    const url = new URL(BASE + method);
    url.searchParams.set("apikey", key);
    if (site) url.searchParams.set("siteUrl", site);
    const controller = new AbortController();
    const requestGeneration = generation;
    pending.add(controller);
    const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await fetch(url.href, {
        method: "GET",
        credentials: "omit",
        cache: "no-store",
        redirect: "error",
        signal: controller.signal,
      });
      if (response.redirected) throw new BingError("Bing returned an unexpected redirect.");
      if (!response.ok) {
        if (response.status === 429)
          throw new BingError("Bing rate limit reached. Try again later.");
        if (response.status === 400 || response.status === 401 || response.status === 403)
          throw new BingError(
            "Bing rejected the request. Check your API key and site permissions.",
          );
        throw new BingError(`Bing request failed (HTTP ${response.status}).`);
      }
      const data = await readJson(response);
      if (requestGeneration !== generation) throw new BingError("Bing session was disconnected.");
      if (!object(data) || !Array.isArray(data.d))
        throw new BingError("Bing returned invalid data.");
      return data.d;
    } catch (error) {
      if (requestGeneration !== generation) throw new BingError("Bing session was disconnected.");
      if (error instanceof BingError) throw error;
      if (controller.signal.aborted) throw new BingError("Bing request timed out.");
      throw new BingError("Bing request failed. Check your connection or API key.");
    } finally {
      clearTimeout(timeout);
      pending.delete(controller);
    }
  }
  return {
    async discoverSites(): Promise<BingSite[]> {
      sites = [];
      const entries = await request("GetUserSites");
      const verified = entries.flatMap((entry) => {
        if (
          !object(entry) ||
          typeof entry.IsVerified !== "boolean" ||
          typeof entry.Url !== "string"
        )
          throw new BingError("Bing returned invalid sites.");
        if (!entry.IsVerified) return [];
        try {
          const url = new URL(entry.Url);
          if (!["https:", "http:"].includes(url.protocol) || url.username || url.password)
            throw new Error();
        } catch {
          throw new BingError("Bing returned invalid sites.");
        }
        return [{ url: entry.Url }];
      });
      sites = verified.map((site) => site.url);
      return verified;
    },
    async observations(
      site: string,
      kind: "traffic" | "queries" | "pages" | "crawl",
    ): Promise<BingObservation[]> {
      const method = {
        traffic: "GetRankAndTrafficStats",
        queries: "GetQueryStats",
        pages: "GetPageStats",
        crawl: "GetCrawlStats",
      } as const;
      if (!Object.hasOwn(method, kind)) throw new BingError("Unsupported Bing report.");
      if (!sites.includes(site)) throw new BingError("Select a verified Bing site first.");
      return (await request(method[kind], site)).map((entry) => {
        if (!object(entry)) throw new BingError("Bing returned invalid data.");
        return {
          date: bingDate(entry.Date),
          label: nullableString(entry.Query),
          clicks: nullableNumber(entry.Clicks),
          impressions: nullableNumber(entry.Impressions),
          crawledPages: nullableNumber(entry.CrawledPages),
          crawlErrors: nullableNumber(entry.CrawlErrors),
        };
      });
    },
    disconnect() {
      key = "";
      sites = [];
      generation++;
      for (const controller of pending) controller.abort();
      pending.clear();
    },
  };
}
