/** Read-only Search Console requests. Tokens stay with the extension caller. */
export const SEARCH_CONSOLE_SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";
const WEBMASTERS = "https://www.googleapis.com/webmasters/v3";
const INSPECTION = "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect";
const MAX_RESPONSE_BYTES = 1_000_000;
const TIMEOUT_MS = 15_000;

export class SearchConsoleError extends Error {
  constructor(
    message: string,
    readonly code: "unauthorized" | "other" = "other",
  ) {
    super(message);
  }
}

export interface SearchProperty {
  siteUrl: string;
  permissionLevel: string;
  platformProperty?: { platform?: string; handle?: string };
}
export interface AnalyticsRow {
  keys: string[];
  clicks: number | null;
  impressions: number | null;
  ctr: number | null;
  position: number | null;
}
export interface SearchInspection {
  coverageState: string | null;
  indexingState: string | null;
  robotsTxtState: string | null;
  pageFetchState: string | null;
  lastCrawlTime: string | null;
  googleCanonical: string | null;
  userCanonical: string | null;
  sitemaps: string[];
}
export interface SearchSitemap {
  path: string;
  lastSubmitted: string | null;
  lastDownloaded: string | null;
  isPending: boolean | null;
  errors: string | null;
  warnings: string | null;
}

export interface AnalyticsQuery {
  startDate: string;
  endDate: string;
  type: "web" | "webMultimodal" | "discover";
  scope: "overall" | "generativeAi";
  dimensions: Array<"date" | "page" | "query" | "country" | "device">;
  countries?: string[];
  devices?: Array<"DESKTOP" | "MOBILE" | "TABLET">;
  branded?: "BRANDED" | "NON_BRANDED";
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function metric(value: unknown): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0)
    throw new SearchConsoleError("Search Console returned invalid analytics.");
  return value;
}
function dateValid(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Equal-length calendar period immediately preceding an inclusive date range. */
export function previousSearchPeriod(
  startDate: string,
  endDate: string,
): { startDate: string; endDate: string } {
  if (!dateValid(startDate) || !dateValid(endDate) || startDate > endDate)
    throw new Error("Invalid Search Console query dates or property.");
  const day = 86_400_000;
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  const previousEnd = start - day;
  const previousStart = previousEnd - (end - start);
  const format = (value: number) => new Date(value).toISOString().slice(0, 10);
  if (
    !Number.isFinite(new Date(previousStart).getTime()) ||
    previousStart < Date.parse("0001-01-01T00:00:00Z")
  )
    throw new Error("The previous period is outside the supported date range.");
  return { startDate: format(previousStart), endDate: format(previousEnd) };
}

/** URL Inspection does not accept platform properties. Domain matching requires a hostname boundary. */
export function propertyContainsUrl(property: string, input: string): boolean {
  try {
    const url = new URL(input);
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    if (url.username || url.password) return false;
    if (property.startsWith("sc-domain:")) {
      const domain = property.slice("sc-domain:".length).toLowerCase();
      return !!domain && (url.hostname === domain || url.hostname.endsWith(`.${domain}`));
    }
    const prefix = new URL(property);
    return (
      (prefix.protocol === "http:" || prefix.protocol === "https:") &&
      !prefix.username &&
      !prefix.password &&
      url.href.startsWith(prefix.href)
    );
  } catch {
    return false;
  }
}

async function readLimited(response: Response): Promise<unknown> {
  if (!response.body) throw new SearchConsoleError("Search Console returned an empty response.");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES)
        throw new SearchConsoleError("Search Console response is too large.");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  const data = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder().decode(data)) as unknown;
  } catch {
    throw new SearchConsoleError("Search Console returned invalid JSON.");
  }
}

async function request(token: string, url: string, body?: object): Promise<unknown> {
  if (!token) throw new SearchConsoleError("Search Console is not connected.");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: body ? "POST" : "GET",
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    if (!response.ok) {
      if (response.status === 401)
        throw new SearchConsoleError(
          "Search Console authorization expired or was revoked.",
          "unauthorized",
        );
      if (response.status === 403)
        throw new SearchConsoleError("Search Console denied access or the quota was exceeded.");
      if (response.status === 429)
        throw new SearchConsoleError("Search Console quota was exceeded. Try again later.");
      throw new SearchConsoleError(`Search Console request failed (HTTP ${response.status}).`);
    }
    return await readLimited(response);
  } catch (error) {
    if (error instanceof SearchConsoleError) throw error;
    throw new SearchConsoleError("Search Console request failed. Check the network connection.");
  } finally {
    clearTimeout(timeout);
  }
}

export async function listSearchProperties(token: string): Promise<SearchProperty[]> {
  const data = await request(token, `${WEBMASTERS}/sites`);
  if (!object(data) || (data.siteEntry !== undefined && !Array.isArray(data.siteEntry)))
    throw new SearchConsoleError("Search Console returned invalid properties.");
  return (data.siteEntry ?? []).map((entry: unknown) => {
    if (
      !object(entry) ||
      typeof entry.siteUrl !== "string" ||
      typeof entry.permissionLevel !== "string" ||
      !entry.siteUrl ||
      (entry.platformProperty !== undefined && !object(entry.platformProperty))
    )
      throw new SearchConsoleError("Search Console returned invalid properties.");
    const platform = object(entry.platformProperty) ? entry.platformProperty : undefined;
    return {
      siteUrl: entry.siteUrl,
      permissionLevel: entry.permissionLevel,
      ...(platform
        ? {
            platformProperty: {
              ...(typeof platform.platform === "string" ? { platform: platform.platform } : {}),
              ...(typeof platform.handle === "string" ? { handle: platform.handle } : {}),
            },
          }
        : {}),
    };
  });
}

export async function querySearchAnalytics(
  token: string,
  property: string,
  query: AnalyticsQuery,
): Promise<AnalyticsRow[]> {
  if (
    !property ||
    !dateValid(query.startDate) ||
    !dateValid(query.endDate) ||
    query.startDate > query.endDate
  )
    throw new Error("Invalid Search Console query dates or property.");
  if (
    !(["overall", "generativeAi"] as string[]).includes(query.scope) ||
    !(["web", "webMultimodal", "discover"] as string[]).includes(query.type) ||
    !Array.isArray(query.dimensions) ||
    new Set(query.dimensions).size !== query.dimensions.length ||
    query.dimensions.some(
      (dimension) => !["date", "page", "query", "country", "device"].includes(dimension),
    )
  )
    throw new Error("Unsupported Search Console report configuration.");
  if (
    query.scope === "generativeAi" &&
    (query.startDate < "2026-05-18" || query.dimensions.includes("query"))
  )
    throw new Error("Unsupported generative AI date or dimension.");
  const { countries = [], devices = [], branded, ...parameters } = query;
  if (
    !Array.isArray(countries) ||
    !Array.isArray(devices) ||
    (branded !== undefined && branded !== "BRANDED" && branded !== "NON_BRANDED")
  )
    throw new Error("Invalid Search Console filter configuration.");
  if (
    query.type === "discover" &&
    (query.dimensions.includes("query") ||
      query.dimensions.includes("device") ||
      devices.length ||
      branded)
  )
    throw new Error("The selected filter or dimension is not supported for Discover.");
  if (
    countries.length > 20 ||
    countries.some((country) => !/^[A-Z]{3}$/.test(country)) ||
    devices.length > 3 ||
    devices.some((device) => !["DESKTOP", "MOBILE", "TABLET"].includes(device))
  )
    throw new Error("Invalid country or device filter.");
  if (branded && (query.startDate < "2026-02-21" || query.scope === "generativeAi"))
    throw new Error("Branded filtering is unavailable for this report.");
  const filterLists = [
    ...(countries.length ? [{ dimension: "country", expressions: [...new Set(countries)] }] : []),
    ...(devices.length ? [{ dimension: "device", expressions: [...new Set(devices)] }] : []),
  ];
  const dimensionFilterGroups =
    filterLists.length || branded
      ? [
          {
            groupType: "and",
            filterLists,
            ...(branded
              ? {
                  filters: [
                    { dimension: "brandedClassification", operator: "equals", expression: branded },
                  ],
                }
              : {}),
          },
        ]
      : undefined;
  const data = await request(
    token,
    `${WEBMASTERS}/sites/${encodeURIComponent(property)}/searchAnalytics/query`,
    { ...parameters, ...(dimensionFilterGroups ? { dimensionFilterGroups } : {}), rowLimit: 1000 },
  );
  if (!object(data) || (data.rows !== undefined && !Array.isArray(data.rows)))
    throw new SearchConsoleError("Search Console returned invalid analytics.");
  if (!query.dimensions.length && (data.rows ?? []).length > 1)
    throw new SearchConsoleError("Search Console returned invalid analytics.");
  return (data.rows ?? []).map((row: unknown) => {
    if (
      !object(row) ||
      (row.keys !== undefined &&
        (!Array.isArray(row.keys) || row.keys.some((key: unknown) => typeof key !== "string"))) ||
      (Array.isArray(row.keys)
        ? row.keys.length !== query.dimensions.length
        : query.dimensions.length !== 0)
    )
      throw new SearchConsoleError("Search Console returned invalid analytics.");
    const ctr = metric(row.ctr);
    if (ctr !== null && ctr > 1)
      throw new SearchConsoleError("Search Console returned invalid analytics.");
    return {
      keys: row.keys ?? [],
      clicks: metric(row.clicks),
      impressions: metric(row.impressions),
      ctr,
      position:
        query.scope === "generativeAi" || query.type === "discover" ? null : metric(row.position),
    };
  });
}

function optionalString(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  if (value === undefined || value === null) return null;
  if (typeof value !== "string")
    throw new SearchConsoleError("Search Console returned invalid details.");
  return value;
}
function optionalCount(record: Record<string, unknown>, key: string): string | null {
  const value = optionalString(record, key);
  if (value !== null && !/^\d+$/.test(value))
    throw new SearchConsoleError("Search Console returned invalid details.");
  return value;
}

export async function listSearchSitemaps(
  token: string,
  property: string,
): Promise<SearchSitemap[]> {
  if (!property || property.startsWith("sc-creator-profile:"))
    throw new Error("Sitemaps are unavailable for this property.");
  const data = await request(token, `${WEBMASTERS}/sites/${encodeURIComponent(property)}/sitemaps`);
  if (!object(data) || (data.sitemap !== undefined && !Array.isArray(data.sitemap)))
    throw new SearchConsoleError("Search Console returned invalid sitemaps.");
  return (data.sitemap ?? []).map((entry: unknown) => {
    if (
      !object(entry) ||
      typeof entry.path !== "string" ||
      (entry.isPending !== undefined && typeof entry.isPending !== "boolean")
    )
      throw new SearchConsoleError("Search Console returned invalid sitemaps.");
    return {
      path: entry.path,
      lastSubmitted: optionalString(entry, "lastSubmitted"),
      lastDownloaded: optionalString(entry, "lastDownloaded"),
      isPending: typeof entry.isPending === "boolean" ? entry.isPending : null,
      errors: optionalCount(entry, "errors"),
      warnings: optionalCount(entry, "warnings"),
    };
  });
}

export async function inspectSearchUrl(
  token: string,
  property: string,
  url: string,
): Promise<SearchInspection> {
  if (!propertyContainsUrl(property, url))
    throw new Error("The URL is not within the selected property.");
  const data = await request(token, INSPECTION, { inspectionUrl: url, siteUrl: property });
  if (!object(data) || !object(data.inspectionResult))
    throw new SearchConsoleError("Search Console returned invalid inspection details.");
  const result = data.inspectionResult.indexStatusResult;
  if (result !== undefined && !object(result))
    throw new SearchConsoleError("Search Console returned invalid inspection details.");
  const index = result ?? {};
  if (
    index.sitemap !== undefined &&
    (!Array.isArray(index.sitemap) ||
      index.sitemap.some((item: unknown) => typeof item !== "string"))
  )
    throw new SearchConsoleError("Search Console returned invalid inspection details.");
  return {
    coverageState: optionalString(index, "coverageState"),
    indexingState: optionalString(index, "indexingState"),
    robotsTxtState: optionalString(index, "robotsTxtState"),
    pageFetchState: optionalString(index, "pageFetchState"),
    lastCrawlTime: optionalString(index, "lastCrawlTime"),
    googleCanonical: optionalString(index, "googleCanonical"),
    userCanonical: optionalString(index, "userCanonical"),
    sitemaps: index.sitemap ?? [],
  };
}
