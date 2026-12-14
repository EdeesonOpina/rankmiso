import { createServer, type ServerResponse } from "node:http";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test, chromium, type Worker } from "@playwright/test";

const productExtension = resolve(process.env.RANKMISO_CHROME_BUILD_DIR ?? ".output/chrome-mv3");

test("site explorer crawls one host, skips robots, and stops", async ({
  browserName,
}, testInfo) => {
  expect(browserName).toBe("chromium");
  test.setTimeout(120_000);
  await mkdir(testInfo.outputDir, { recursive: true });
  const requests: string[] = [];
  const closedSlowResponses: string[] = [];
  const server = createServer((request, response) => {
    const url = new URL(request.url || "/", "http://127.0.0.1");
    const origin = `http://127.0.0.1:${(request.socket.localPort ?? 0).toString()}`;
    requests.push(url.pathname);
    if (url.pathname === "/hold") {
      hold(response, () => closedSlowResponses.push(url.pathname));
      return;
    }
    const body = files(origin)[url.pathname];
    if (!body) {
      response.writeHead(url.pathname === "/gone" ? 404 : 404, { "content-type": "text/html" });
      response.end("<!doctype html><title>Missing</title><h1>Missing</h1>");
      return;
    }
    const type = url.pathname.endsWith(".pdf")
      ? "application/pdf"
      : url.pathname.endsWith(".txt")
        ? "text/plain"
        : url.pathname.endsWith(".xml")
          ? "application/xml"
          : "text/html";
    response.writeHead(200, { "content-type": type });
    response.end(body);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("fixture server did not start");
  const origin = `http://127.0.0.1:${address.port}`;
  const extensionDir = await mkdtemp(join(tmpdir(), "rankmiso-site-ext-"));
  const userDataDir = await mkdtemp(join(tmpdir(), "rankmiso-site-profile-"));
  await cp(productExtension, extensionDir, { recursive: true });
  const manifest = JSON.parse(await readFile(join(extensionDir, "manifest.json"), "utf8")) as {
    host_permissions?: string[];
  };
  const product = JSON.parse(await readFile(join(productExtension, "manifest.json"), "utf8")) as {
    host_permissions?: string[];
  };
  expect(product.host_permissions).toBeUndefined();
  manifest.host_permissions = ["http://127.0.0.1/*"];
  await writeFile(join(extensionDir, "manifest.json"), JSON.stringify(manifest));
  let context = await chromium.launchPersistentContext(userDataDir, {
    channel: "chromium",
    headless: true,
    args: [`--disable-extensions-except=${extensionDir}`, `--load-extension=${extensionDir}`],
  });
  try {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
    const extensionId = new URL(worker.url()).host;
    const page = await context.newPage();
    await page.goto(`${origin}/`);
    const tab = await tabId(worker, `${origin}/`);
    let report = await context.newPage();
    await report.setViewportSize({ width: 1280, height: 800 });
    await report.goto(`chrome-extension://${extensionId}/dashboard.html?tabId=${tab}&section=site`);
    await expect(report.getByRole("button", { name: "Start crawl" })).toBeVisible();
    const footer = report.locator("footer");
    await expect(footer.getByRole("button", { name: "Open sidebar" })).toHaveCount(0);
    await expect(footer.getByRole("button", { name: "Refresh analysis" })).toBeVisible();
    await expect(footer.getByText("Local analysis · No account · No telemetry")).toBeVisible();
    for (const width of [390, 768, 1024, 1440]) {
      await report.setViewportSize({ width, height: 900 });
      await expect(footer.getByRole("button", { name: "Refresh analysis" })).toBeVisible();
      await expect(footer.getByRole("button", { name: "Open sidebar" })).toHaveCount(0);
      expect(
        await report.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
        ),
      ).toBe(true);
    }
    await report.setViewportSize({ width: 1280, height: 800 });
    await report.getByRole("button", { name: "Use dark theme" }).click();
    await expect(footer.getByRole("button", { name: "Refresh analysis" })).toBeVisible();
    await report.getByRole("button", { name: "Use light theme" }).click();
    await report.getByRole("button", { name: "Start crawl" }).click();
    const siteViews = report.getByRole("navigation", { name: "Site Explorer views" });
    await siteViews.getByRole("button", { name: "Overview" }).focus();
    await report.keyboard.press("Tab");
    await expect(siteViews.getByRole("button", { name: "Issues" })).toBeFocused();
    await siteViews.getByRole("button", { name: "Pages" }).click();
    const secret = report.getByRole("button", { name: `${origin}/secret` });
    await expect(secret).toBeVisible({ timeout: 20_000 });
    const pdf = report.getByRole("button", { name: `${origin}/document.pdf` });
    await expect(pdf).toContainText("Not analyzed");
    await expect(pdf).toContainText("Non-HTML · 200");
    await pdf.click();
    await expect(
      report.getByText("This resource is application/pdf; HTML-specific checks were not run."),
    ).toBeVisible();
    await pdf.click();
    await report.locator(".sx-console").screenshot({ path: testInfo.outputPath("site-board.png") });
    await secret.click();
    await expect(report.getByText("robots.txt disallows this crawler")).toBeVisible();
    await expect(report.getByText("Alpha page").first()).toBeVisible();
    await expect.poll(() => requests.filter((path) => path === "/hold").length).toBeGreaterThan(0);
    await report.getByRole("button", { name: "Stop" }).click();
    await expect(report.getByText("Stopped", { exact: true })).toBeVisible();
    await expect.poll(() => closedSlowResponses.length).toBeGreaterThan(0);
    await siteViews.getByRole("button", { name: "Overview" }).click();
    await expect(report.getByText("Duplicate page title").first()).toBeVisible();
    await expect(report.getByText(/Partial crawl:/)).toBeVisible();
    await expect(siteViews.getByRole("button", { name: "Overview" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(siteViews.getByRole("button", { name: "Pages" })).not.toHaveAttribute(
      "aria-current",
      "page",
    );
    await report.screenshot({ path: testInfo.outputPath("site-overview.png") });
    await siteViews.getByRole("button", { name: "Issues" }).click();
    await expect(report.getByText(/affected pages/).first()).toBeVisible();
    const issueSearch = report.getByLabel("Search issues and affected URLs");
    await issueSearch.fill("/b.html");
    await expect(report.locator(".site-issue").first()).toBeVisible();
    const allIssueBadges = await report
      .locator(".site-issue .finding-type > .badge")
      .allTextContents();
    const expectedErrorCount = allIssueBadges.filter((text) => text.includes("Error")).length;
    await report.getByLabel("Severity filter").selectOption("error");
    const errorBadges = await report
      .locator(".site-issue .finding-type > .badge")
      .allTextContents();
    expect(errorBadges).toHaveLength(expectedErrorCount);
    expect(errorBadges.every((text) => text.includes("Error"))).toBe(true);
    await report.getByLabel("Severity filter").selectOption("all");
    await report.locator(".site-issues select").nth(2).selectOption("name");
    const issueNames = await report.locator(".site-issue h3").allTextContents();
    expect(issueNames).toEqual([...issueNames].sort((left, right) => left.localeCompare(right)));
    const firstIssue = report.locator(".site-issue").first();
    await firstIssue.locator("summary").click();
    await firstIssue.getByRole("button", { name: `${origin}/b.html` }).click();
    await expect(report.getByText("Alpha page description")).toBeVisible();
    await siteViews.getByRole("button", { name: "Issues" }).click();
    await issueSearch.fill("/b.html");
    await issueSearch.fill("no matching URL");
    await expect(report.getByText("No matching findings in this crawl.")).toBeVisible();
    await issueSearch.fill("");
    await siteViews.getByRole("button", { name: "Links" }).click();
    await expect(report.getByText("Few incoming links observed")).toBeVisible();
    const graphStart = Date.now();
    await siteViews.getByRole("button", { name: "Architecture" }).click();
    const architecture = report.getByRole("region", { name: "Site architecture" });
    await expect(
      architecture.getByRole("img", { name: /Observed internal-link graph/ }),
    ).toBeVisible();
    console.info(
      `Architecture view visible in ${Date.now() - graphStart} ms (small crawl fixture)`,
    );
    await expect(architecture.locator("path.architecture-edge").first()).toHaveAttribute(
      "marker-end",
      /architecture-arrow/,
    );
    await architecture.getByLabel("Select page").selectOption(`${origin}/a.html`);
    await expect(architecture.getByText(/Observed click depth/)).toBeVisible();
    await expect(architecture.locator("path.architecture-edge.incoming")).not.toHaveCount(0);
    await expect(architecture.locator("path.architecture-edge.outgoing")).not.toHaveCount(0);
    const edgeStroke = await architecture
      .locator("path.architecture-edge.incoming")
      .first()
      .evaluate((edge) => getComputedStyle(edge).stroke);
    const nodeFill = await architecture
      .locator("svg circle")
      .first()
      .evaluate((node) => getComputedStyle(node).fill);
    expect(edgeStroke).not.toBe("none");
    expect(nodeFill).not.toBe("rgb(0, 0, 0)");
    await architecture
      .locator("svg")
      .screenshot({ path: testInfo.outputPath("directed-architecture.png") });
    const zoom = architecture.getByRole("button", { name: "Zoom in" });
    await zoom.focus();
    await report.keyboard.press("Enter");
    await expect(architecture.locator("svg > g")).toHaveAttribute("transform", /scale\(1\.25\)/);
    const pan = architecture.getByRole("button", { name: "Pan right" });
    await pan.focus();
    await report.keyboard.press("Enter");
    await expect(architecture.locator("svg > g")).toHaveAttribute(
      "transform",
      /translate\(-40 0\)/,
    );
    await report.getByRole("button", { name: "Use dark theme" }).click();
    await expect(
      architecture.getByRole("img", { name: /Observed internal-link graph/ }),
    ).toBeVisible();
    await report.getByRole("button", { name: "Use light theme" }).click();
    await architecture.getByLabel("Search URLs").fill("a.html");
    await expect(architecture.locator('svg g[role="button"]')).toHaveCount(1);
    await architecture.getByLabel("Search URLs").fill("");
    await siteViews.getByRole("button", { name: "Pages" }).click();
    await report.getByLabel("Search pages").fill("a.html");
    await report.getByRole("button", { name: `${origin}/a.html` }).click();
    await expect(report.getByText("Alpha page description")).toBeVisible();
    const downloadPromise = report.waitForEvent("download");
    await report.getByRole("button", { name: "Export CSV" }).click();
    const pageCsv = await downloadPromise;
    expect(pageCsv.suggestedFilename()).toContain(".csv");
    expect(await readFile(await pageCsv.path(), "utf8")).toMatch(
      /^"url","finalUrl","status","title","description","canonical","robots","indexability","issues","skipped","error","internalLinks"/,
    );
    const analysisDownload = report.waitForEvent("download");
    await report.getByRole("button", { name: "Export Site Analysis CSV" }).click();
    expect((await analysisDownload).suggestedFilename()).toContain("-analysis.csv");

    await report.getByRole("button", { name: "Save for comparison" }).click();
    await expect(report.locator(".sx-console-last")).toContainText(
      "Crawl saved for comparison on this device.",
    );
    const compareNav = report.getByRole("navigation", { name: "Site Explorer views" });
    await compareNav.getByRole("button", { name: "Compare" }).click();
    await report.getByRole("button", { name: "Compare crawls" }).click();
    await expect(
      report.getByText(
        "You're comparing a crawl with itself. No confirmed SEO changes were detected.",
      ),
    ).toBeVisible();
    await expect(report.getByText(/pages with incomplete link data/)).toHaveCount(0);
    for (const view of ["Overview", "Issues", "Pages", "Links", "Architecture", "Compare"]) {
      await siteViews.getByRole("button", { name: view }).click();
      for (const width of [350, 390, 768, 1024, 1440]) {
        await report.setViewportSize({ width, height: 900 });
        expect(
          await report.evaluate(
            () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
          ),
        ).toBe(true);
      }
    }
    await report.setViewportSize({ width: 1280, height: 800 });
    await siteViews.getByRole("button", { name: "Compare" }).click();
    await expect(
      report.getByText(
        "You're comparing a crawl with itself. No confirmed SEO changes were detected.",
      ),
    ).toBeVisible();
    await report.getByLabel("Baseline crawl").selectOption("live");
    await expect(
      report.getByText("The crawl selection changed. Compare again to refresh these results."),
    ).toBeVisible();
    await expect(
      report.getByText(
        "You're comparing a crawl with itself. No confirmed SEO changes were detected.",
      ),
    ).toHaveCount(0);
    await context.close();
    context = await chromium.launchPersistentContext(userDataDir, {
      channel: "chromium",
      headless: true,
      args: [`--disable-extensions-except=${extensionDir}`, `--load-extension=${extensionDir}`],
    });
    const restartedWorker =
      context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
    const restartedId = new URL(restartedWorker.url()).host;
    const restartedPage = await context.newPage();
    await restartedPage.goto(`${origin}/`);
    const restartedTab = await tabId(restartedWorker, `${origin}/`);
    report = await context.newPage();
    await report.setViewportSize({ width: 1280, height: 800 });
    await report.goto(
      `chrome-extension://${restartedId}/dashboard.html?tabId=${restartedTab}&section=site`,
    );
    await report
      .getByRole("navigation", { name: "Site Explorer views" })
      .getByRole("button", { name: "Compare" })
      .click();
    const restartedBaseline = report.getByLabel("Baseline crawl");
    const restartedLabel = (await restartedBaseline.locator("option").allTextContents()).find(
      (label) => /\d+ pages/.test(label),
    );
    if (!restartedLabel)
      throw new Error("saved crawl was not restored after the browser restarted");
    await restartedBaseline.selectOption({ label: restartedLabel });
    await report.getByRole("button", { name: "Compare crawls" }).click();
    await expect(
      report.getByText(
        "You're comparing a crawl with itself. No confirmed SEO changes were detected.",
      ),
    ).toBeVisible();
    await report.evaluate(() => {
      const key = "rankmiso.siteCrawlHistory";
      const parsed = JSON.parse(localStorage.getItem(key) || "") as {
        records: Array<{ session: { pages: Array<{ url: string; title: string }> } }>;
      };
      const page = parsed.records[0]?.session.pages.find((item) => item.url.endsWith("/a.html"));
      if (!page) throw new Error("saved crawl has no /a.html page");
      page.title = "=HYPERLINK()";
      localStorage.setItem(key, JSON.stringify(parsed));
    });
    await report.reload();
    const compareNavAfterReload = report.getByRole("navigation", { name: "Site Explorer views" });
    await compareNavAfterReload.getByRole("button", { name: "Compare" }).click();
    const baseline = report.getByLabel("Baseline crawl");
    const savedLabel = (await baseline.locator("option").allTextContents()).find((label) =>
      /\d+ pages/.test(label),
    );
    if (!savedLabel) throw new Error("saved crawl option was not listed");
    await baseline.selectOption({ label: savedLabel });
    await expect(report.getByLabel("Later crawl")).toHaveValue("live");
    await report.getByRole("button", { name: "Compare crawls" }).click();
    await expect(report.getByText("=HYPERLINK()")).toBeVisible();
    await expect(
      report.getByText("Changed", { exact: true }).filter({ visible: true }).first(),
    ).toBeVisible();
    const comparisonCsvDownload = report.waitForEvent("download");
    await report.getByRole("button", { name: "Export comparison CSV" }).click();
    const comparisonCsv = await readFile(await (await comparisonCsvDownload).path(), "utf8");
    expect(comparisonCsv.split("\n")[0]).toBe(
      '"schemaVersion","recordType","change","reason","page","ruleId","category","severity","field","previous","current","detail"',
    );
    expect(comparisonCsv).toContain("rankmiso.siteComparison");
    expect(comparisonCsv).toContain("'=HYPERLINK()");
    const comparisonJsonDownload = report.waitForEvent("download");
    await report.getByRole("button", { name: "Export comparison JSON" }).click();
    const comparisonJson = JSON.parse(
      await readFile(await (await comparisonJsonDownload).path(), "utf8"),
    ) as {
      schemaVersion: number;
      kind: string;
    };
    expect(comparisonJson).toMatchObject({ schemaVersion: 1, kind: "rankmiso.siteComparison" });
    await report.locator(".compare-hero").scrollIntoViewIfNeeded();
    await report.screenshot({ path: testInfo.outputPath("site-compare-hero.png") });
    await report.setViewportSize({ width: 390, height: 900 });
    await report.locator(".compare-hero").scrollIntoViewIfNeeded();
    await report.screenshot({ path: testInfo.outputPath("site-compare-narrow.png") });
    await report.setViewportSize({ width: 1280, height: 800 });
    await report.getByRole("button", { name: "Delete saved crawl" }).click();
    await expect(report.locator(".sx-console-last")).toContainText(
      "Saved crawl deleted from this device.",
    );
    await expect(baseline.locator("option", { hasText: savedLabel })).toHaveCount(0);

    await report.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
    await report.screenshot({ path: testInfo.outputPath("site-explorer.png") });

    await report.evaluate((siteOrigin) => {
      const pages = Array.from({ length: 100 }, (_, pageIndex) => {
        const internalLinks = Array.from(
          { length: 200 },
          (_unused, linkIndex) => `${siteOrigin}/p/${(pageIndex + linkIndex + 1) % 100}`,
        );
        return {
          url: `${siteOrigin}/p/${pageIndex}`,
          finalUrl: `${siteOrigin}/p/${pageIndex}`,
          status: 200,
          contentType: "text/html",
          title: `Synthetic title ${pageIndex % 10}`,
          titleState: "present",
          description: `Synthetic description ${pageIndex % 5}`,
          descriptionState: "present",
          canonical: "",
          canonicalCount: 0,
          robots: "",
          h1Count: 1,
          analyzed: true,
          internalLinks,
          internalLinkDetails: internalLinks.map((url, linkIndex) => ({
            url,
            rel: linkIndex % 2 ? ["nofollow"] : [],
            anchorText: `Synthetic link ${linkIndex}`,
            target: "",
          })),
          internalLinksTruncated: false,
          externalLinks: 0,
          imageCount: 0,
          imagesMissingAlt: 0,
          structuredDataCount: 0,
          structuredDataTruncated: false,
          indexability: "unknown",
          issues: [],
          findings: [],
          error: "",
          skipped: "",
          redirectHops: [],
          fromSitemap: false,
          depth: 1,
        };
      });
      localStorage.setItem(
        "rankmiso.siteCrawl",
        JSON.stringify({
          id: "m9-memory-fixture",
          startUrl: `${siteOrigin}/`,
          origin: siteOrigin,
          scope: "This host only",
          status: "complete",
          startedAt: new Date().toISOString(),
          finishedAt: new Date().toISOString(),
          partial: true,
          robots: "read",
          sitemap: "empty",
          sitemapUrls: 0,
          discoveredCount: 100,
          pageLimit: 100,
          depthLimit: 3,
          limitsReached: ["pages"],
          findingCatalog: [],
          pages,
          duplicates: [],
          orphans: [],
          note: "Synthetic memory measurement fixture.",
        }),
      );
    }, origin);
    const siteExplorerHeapSamples: number[] = [];
    await report.reload();
    const heapProfiler = await context.newCDPSession(report);
    await heapProfiler.send("HeapProfiler.enable");
    for (let sample = 0; sample < 5; sample += 1) {
      if (sample > 0) await report.reload();
      await expect(report.getByText("100 / 100")).toBeVisible();
      await report.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
      await heapProfiler.send("HeapProfiler.collectGarbage");
      const heap = await report.evaluate(async () => {
        const memory = (performance as Performance & { memory?: { usedJSHeapSize?: number } })
          .memory;
        return memory?.usedJSHeapSize ?? null;
      });
      expect(heap).not.toBeNull();
      siteExplorerHeapSamples.push(heap!);
    }
    siteExplorerHeapSamples.sort((left, right) => left - right);
    console.info(
      `100-page / 20k-link Site Explorer Chromium ${context.browser()?.version()} JS heap bytes: median=${siteExplorerHeapSamples[2]}, range=${siteExplorerHeapSamples[0]}–${siteExplorerHeapSamples[4]} (n=5)`,
    );
    await heapProfiler.detach();

    await report.setViewportSize({ width: 360, height: 640 });
    expect(
      await report.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
      ),
    ).toBe(true);

    const priorSlowCount = requests.filter((path) => path === "/hold").length;
    await report.getByRole("button", { name: "Start crawl" }).click();
    await expect
      .poll(() => requests.filter((path) => path === "/hold").length)
      .toBeGreaterThan(priorSlowCount);
    const priorClosedCount = closedSlowResponses.length;
    await report.close();
    await expect.poll(() => closedSlowResponses.length).toBeGreaterThan(priorClosedCount);
  } finally {
    await context.close();
    await rm(userDataDir, { recursive: true, force: true });
    await rm(extensionDir, { recursive: true, force: true });
    await new Promise<void>((done, reject) =>
      server.close((error) => (error ? reject(error) : done())),
    );
  }
});

function files(origin: string): Record<string, string> {
  const page = (title: string, body: string) =>
    `<!doctype html><html lang="en"><head><title>${title}</title><meta name="description" content="${title} description"></head><body><h1>${title}</h1>${body}</body></html>`;
  return {
    "/robots.txt": `User-agent: *\nDisallow: /secret\nSitemap: ${origin}/sitemap.xml\n`,
    "/sitemap.xml": `<urlset><url><loc>${origin}/</loc></url><url><loc>${origin}/a.html</loc></url><url><loc>${origin}/secret</loc></url></urlset>`,
    "/": page(
      "Home",
      `<a href="/a.html">Alpha</a><a href="/b.html">Beta</a><a href="/document.pdf">PDF document</a><a href="/gone">Gone</a><a href="/secret">Secret</a><a href="/hold">Hold</a><a href="https://example.com/out">Out</a>`,
    ),
    "/a.html": page("Alpha page", `<a href="/b.html">Beta</a>`),
    "/b.html": page("Alpha page", ""),
    "/document.pdf": "%PDF-1.4\nlocal fixture\n%%EOF",
    "/secret": page("Secret", ""),
  };
}

function hold(response: ServerResponse, onClientClose: () => void) {
  const timer = setTimeout(() => {
    try {
      response.writeHead(200, { "content-type": "text/html" });
      response.end("<!doctype html><title>Hold</title>");
    } catch {
      // The crawl stopped and the socket closed.
    }
  }, 20_000);
  response.on("close", () => {
    clearTimeout(timer);
    if (!response.writableEnded) onClientClose();
  });
}

async function tabId(worker: Worker, pageUrl: string) {
  let found = 0;
  await expect
    .poll(async () => {
      const tabs = await worker.evaluate(async () => {
        const browser = (
          globalThis as unknown as {
            chrome: {
              tabs: { query: (query: object) => Promise<Array<{ id?: number; url?: string }>> };
            };
          }
        ).chrome;
        const all = await browser.tabs.query({});
        return all.map((tab) => ({ id: tab.id ?? 0, url: tab.url ?? "" }));
      });
      found = tabs.find((tab) => tab.url === pageUrl)?.id ?? 0;
      return found;
    })
    .toBeGreaterThan(0);
  return found;
}
