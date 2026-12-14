import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test, chromium } from "@playwright/test";

test("Google view uses user-initiated fixture authorization and reports", async () => {
  const extensionDir = await mkdtemp(join(tmpdir(), "rankmiso-google-ext-"));
  const profile = await mkdtemp(join(tmpdir(), "rankmiso-google-profile-"));
  await cp(resolve(".output/chrome-mv3"), extensionDir, { recursive: true });
  const manifestPath = join(extensionDir, "manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as {
    host_permissions?: string[];
    permissions?: string[];
    oauth2?: unknown;
  };
  // Test-only pre-grant and dummy client. Actual permission prompts and Google OAuth remain manual tests.
  manifest.host_permissions = [
    "https://www.googleapis.com/*",
    "https://searchconsole.googleapis.com/*",
  ];
  manifest.permissions = [...(manifest.permissions ?? []), "identity"];
  manifest.oauth2 = {
    client_id: "fixture.apps.googleusercontent.com",
    scopes: ["https://www.googleapis.com/auth/webmasters.readonly"],
  };
  await writeFile(manifestPath, JSON.stringify(manifest));
  const context = await chromium.launchPersistentContext(profile, {
    channel: "chromium",
    headless: true,
    args: [`--disable-extensions-except=${extensionDir}`, `--load-extension=${extensionDir}`],
  });
  try {
    let requests = 0;
    await context.route("https://www.googleapis.com/**", async (route) => {
      requests++;
      const url = new URL(route.request().url());
      const data = url.pathname.endsWith("/sites")
        ? { siteEntry: [{ siteUrl: "sc-domain:example.test", permissionLevel: "siteOwner" }] }
        : { rows: [{ keys: ["2026-06-01"], clicks: 7, impressions: 30, ctr: 0.2 }] };
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(data),
      });
    });
    await context.addInitScript(() => {
      const api = (
        globalThis as unknown as {
          chrome?: { identity?: { getAuthToken?: unknown; removeCachedAuthToken?: unknown } };
        }
      ).chrome;
      if (api?.identity) {
        api.identity.getAuthToken = async () => ({
          token: "fixture-only-token",
          grantedScopes: ["https://www.googleapis.com/auth/webmasters.readonly"],
        });
        api.identity.removeCachedAuthToken = async () => undefined;
      }
    });
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
    const page = await context.newPage();
    await page.goto(
      `chrome-extension://${new URL(worker.url()).host}/dashboard.html?section=search-intelligence`,
    );
    await expect(page.getByRole("button", { name: "Connect Google" })).toBeEnabled();
    expect(requests).toBe(0);
    await page.getByRole("button", { name: "Connect Google" }).click();
    await expect(page.getByRole("combobox", { name: "Property", exact: true })).toHaveValue(
      "sc-domain:example.test",
    );
    expect(requests).toBe(1);
    await page.getByRole("button", { name: "Load report", exact: true }).first().click();
    await expect(page.getByText("2026-06-01", { exact: true })).toBeVisible();
    expect(requests).toBe(2);
    await page.getByRole("button", { name: "Disconnect Google" }).click();
    await expect(
      page.getByText(
        "Local token removed. To revoke access, visit your Google account permissions.",
      ),
    ).toBeVisible();
    await expect(page.locator("body")).not.toContainText("fixture-only-token");
  } finally {
    await context.close();
    await rm(extensionDir, { recursive: true, force: true });
    await rm(profile, { recursive: true, force: true });
  }
});
