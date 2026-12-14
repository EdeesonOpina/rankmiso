import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test, chromium } from "@playwright/test";

test("Bing view requests data only on action and clears its session key", async () => {
  const extensionDir = await mkdtemp(join(tmpdir(), "rankmiso-bing-ext-"));
  const profile = await mkdtemp(join(tmpdir(), "rankmiso-bing-profile-"));
  await cp(resolve(".output/chrome-mv3"), extensionDir, { recursive: true });
  const manifestPath = join(extensionDir, "manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as {
    host_permissions?: string[];
  };
  // Pre-grant the fixture origin; real permission prompts require manual acceptance.
  manifest.host_permissions = ["https://ssl.bing.com/*"];
  await writeFile(manifestPath, JSON.stringify(manifest));
  const context = await chromium.launchPersistentContext(profile, {
    channel: "chromium",
    headless: true,
    args: [`--disable-extensions-except=${extensionDir}`, `--load-extension=${extensionDir}`],
  });
  try {
    let requests = 0;
    await context.route("https://ssl.bing.com/**", async (route) => {
      requests++;
      const path = new URL(route.request().url()).pathname;
      const data = path.endsWith("/GetUserSites")
        ? { d: [{ Url: "https://example.test/", IsVerified: true }] }
        : { d: [{ Date: "/Date(0)/", Clicks: 7, Impressions: 30 }] };
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(data),
      });
    });
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
    const page = await context.newPage();
    await page.goto(
      `chrome-extension://${new URL(worker.url()).host}/dashboard.html?section=search-intelligence`,
    );
    await expect(page.getByRole("heading", { name: "Bing Webmaster Tools" })).toBeVisible();
    expect(requests).toBe(0);
    await page.getByLabel("Bing API key").fill("fixture-only-key");
    await page.getByRole("button", { name: "Connect Bing" }).click();
    await expect(page.getByLabel("Verified site")).toHaveValue("https://example.test/");
    expect(requests).toBe(1);
    await page.getByRole("button", { name: "Load Bing report" }).click();
    await expect(page.getByText("1970-01-01T00:00:00.000Z")).toBeVisible();
    expect(requests).toBe(2);
    await page.getByRole("button", { name: "Disconnect Bing" }).click();
    await expect(page.getByLabel("Bing API key")).toHaveValue("");
    await expect(page.locator("body")).not.toContainText("fixture-only-key");
    const stored = await worker.evaluate(async () => {
      const api = (
        globalThis as unknown as {
          chrome: { storage: { local: { get: (keys: null) => Promise<unknown> } } };
        }
      ).chrome;
      return JSON.stringify(await api.storage.local.get(null));
    });
    expect(stored).not.toContain("fixture-only-key");
  } finally {
    await context.close();
    await rm(extensionDir, { recursive: true, force: true });
    await rm(profile, { recursive: true, force: true });
  }
});
