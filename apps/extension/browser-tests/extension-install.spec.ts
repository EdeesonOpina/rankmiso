import { access, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test, expect, chromium } from "@playwright/test";

test("built extension loads and renders its popup", async () => {
  const extensionPath = resolve(".output/chrome-mv3");
  const userDataDir = await mkdtemp(join(tmpdir(), "rankmiso-chromium-"));
  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: "chromium",
    headless: true,
    args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
  });

  try {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
    const extensionId = new URL(worker.url()).host;
    const chromeManifest = JSON.parse(
      await readFile(join(extensionPath, "manifest.json"), "utf8"),
    ) as { name?: string; short_name?: string; version?: string };
    expect(chromeManifest.name).toBe("RankMiso — Free, Open-Source SEO Analyzer");
    expect(chromeManifest.short_name).toBe("RankMiso");
    expect(chromeManifest.version).toBe("0.7.1");
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    await popup.setViewportSize({ width: 420, height: 720 });
    await expect(popup.getByRole("img", { name: "RankMiso" })).toBeVisible();
    const overview = popup.getByRole("button", { name: "Overview", exact: true });
    await expect(overview).toBeVisible();
    await expect(popup.getByRole("button", { name: "Issues", exact: true })).toBeVisible();
    await expect(popup.getByRole("button", { name: "Metadata", exact: true })).toBeAttached();
    await overview.focus();
    await popup.keyboard.press("ArrowRight");
    await expect(popup.getByRole("button", { name: "Issues", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await popup.getByRole("button", { name: "Headings", exact: true }).click();
    await expect(popup.getByRole("button", { name: "Headings", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await popup.screenshot({ path: "test-results/popup-420.png" });
    // Chrome sizes a toolbar popup from a tiny first window. The page must still ask for 420px.
    await popup.setViewportSize({ width: 120, height: 600 });
    const measured = await popup.evaluate(() => ({
      body: document.body.getBoundingClientRect().width,
      work: document.querySelector(".work")?.getBoundingClientRect().width ?? 0,
    }));
    expect(measured.body).toBe(420);
    expect(measured.work).toBeGreaterThan(300);
    await popup.setViewportSize({ width: 420, height: 720 });
    await popup.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
    // The browser frame shows the page background at its edges, so it must be dark too.
    const backgrounds = await popup.evaluate(() => [
      getComputedStyle(document.documentElement).backgroundColor,
      getComputedStyle(document.body).backgroundColor,
    ]);
    expect(backgrounds).toEqual(["rgb(15, 20, 36)", "rgb(15, 20, 36)"]);
    await popup.screenshot({ path: "test-results/popup-dark.png" });

    const report = await context.newPage();
    await report.goto(`chrome-extension://${extensionId}/dashboard.html`);
    await expect(report.getByRole("button", { name: "Metadata", exact: true })).toBeVisible();
    await expect(report.getByRole("button", { name: "Schema", exact: true })).toBeVisible();
    await expect(report.getByRole("button", { name: "History" })).toBeVisible();
    await expect(report.getByRole("button", { name: "Site Explorer", exact: true })).toBeVisible();
    for (const [width, height, name] of [
      [360, 640, "dashboard-360"],
      [768, 1024, "dashboard-768"],
      [1280, 800, "dashboard-1280"],
    ] as const) {
      await report.setViewportSize({ width, height });
      await report.screenshot({ path: `test-results/${name}.png`, fullPage: true });
    }
  } finally {
    await context.close();
    await rm(userDataDir, { recursive: true, force: true });
  }
});

test("Firefox package includes its add-on id and local WASM asset", async () => {
  const extensionPath = resolve(".output/firefox-mv3");
  const manifest = JSON.parse(await readFile(join(extensionPath, "manifest.json"), "utf8")) as {
    browser_specific_settings?: {
      gecko?: {
        id?: string;
        data_collection_permissions?: { required?: string[]; optional?: string[] };
      };
    };
    action?: { default_area?: string; default_popup?: string };
    name?: string;
    short_name?: string;
    version?: string;
    host_permissions?: string[];
    optional_host_permissions?: string[];
    optional_permissions?: string[];
    permissions?: string[];
    oauth2?: unknown;
  };
  const assets = await readdir(join(extensionPath, "assets"));
  const chunks = await readdir(join(extensionPath, "chunks"));
  const builtCode = (
    await Promise.all(
      chunks
        .filter((chunk) => chunk.endsWith(".js"))
        .map((chunk) => readFile(join(extensionPath, "chunks", chunk), "utf8")),
    )
  ).join("\n");

  expect(manifest.browser_specific_settings?.gecko?.id).toBe("rankmiso@rankmiso.extension");
  expect(manifest.name).toBe("RankMiso — Free, Open-Source SEO Analyzer");
  expect(manifest.short_name).toBe("RankMiso");
  expect(manifest.version).toBe("0.7.1");
  expect(manifest.action?.default_area).toBe("navbar");
  expect(manifest.action?.default_popup).toBe("popup.html");
  expect(manifest.browser_specific_settings?.gecko?.data_collection_permissions?.required).toEqual([
    "none",
  ]);
  expect(manifest.browser_specific_settings?.gecko?.data_collection_permissions?.optional).toEqual([
    "browsingActivity",
    "websiteContent",
  ]);
  expect(manifest.host_permissions).toBeUndefined();
  expect(manifest.permissions).toEqual(["storage", "activeTab", "scripting"]);
  expect(manifest.optional_host_permissions).toEqual(["http://*/*", "https://*/*"]);
  expect(builtCode).not.toContain("pagespeedonline/v5/runPagespeed");
  // Google client code is bundled, but Firefox has no Identity permission or configured OAuth flow.
  expect(manifest.optional_permissions).not.toContain("identity");
  expect(manifest.oauth2).toBeUndefined();
  expect(builtCode).toContain("/robots.txt");
  expect(builtCode).toContain("A redirect left this host and was not followed.");
  expect(assets.some((asset) => asset.endsWith(".wasm"))).toBe(true);
  await expect(access(join(extensionPath, "popup.html"))).resolves.toBeUndefined();
});

test("Chromium declares optional HTTP/HTTPS access without requiring it", async () => {
  const extensionPath = resolve(".output/chrome-mv3");
  const manifest = JSON.parse(await readFile(join(extensionPath, "manifest.json"), "utf8")) as {
    host_permissions?: string[];
    optional_host_permissions?: string[];
    permissions?: string[];
    optional_permissions?: string[];
  };

  expect(manifest.host_permissions).toBeUndefined();
  expect(manifest.permissions).toEqual(["storage", "activeTab", "scripting", "sidePanel"]);
  expect(manifest.optional_permissions).toEqual([
    "tabs",
    "nativeMessaging",
    "webRequest",
    "identity",
  ]);
  expect(manifest.optional_host_permissions).toEqual(["http://*/*", "https://*/*"]);
});

test("Search Intelligence opens without credentials and makes no provider requests", async () => {
  const extensionPath = resolve(".output/chrome-mv3");
  const userDataDir = await mkdtemp(join(tmpdir(), "rankmiso-search-intelligence-"));
  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: "chromium",
    headless: true,
    args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
  });
  try {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
    const page = await context.newPage();
    const providers: string[] = [];
    page.on("request", (request) => {
      const url = request.url();
      if (
        url.startsWith("https://www.googleapis.com/") ||
        url.startsWith("https://searchconsole.googleapis.com/") ||
        url.startsWith("https://ssl.bing.com/")
      )
        providers.push(url);
    });
    await page.goto(
      `chrome-extension://${new URL(worker.url()).host}/dashboard.html?section=search-intelligence`,
    );
    await expect(page.getByRole("heading", { name: "Search Intelligence" })).toBeVisible();
    await expect(
      page.getByText("This build has no Google OAuth client ID configured."),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Connect Google" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Connect Bing" })).toBeDisabled();
    for (const width of [350, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(page.getByRole("heading", { name: "Search Intelligence" })).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
        ),
      ).toBe(true);
    }
    expect(providers).toEqual([]);
  } finally {
    await context.close();
    await rm(userDataDir, { recursive: true, force: true });
  }
});
