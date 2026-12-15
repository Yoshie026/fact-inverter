// Smoke test: serves dist/site, then loads the website and the unpacked extension in Chromium.
// Usage: node test_browser.mjs
import { chromium } from "playwright-core";
import { createServer } from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";

const CHROME = `${process.env.HOME}/Library/Caches/ms-playwright/chromium-1259/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm", ".json": "application/json" };
const root = new URL("dist/", import.meta.url).pathname;

const server = createServer(async (req, res) => {
  try {
    let path = join(root, decodeURIComponent(new URL(req.url, "http://x").pathname));
    if (path.endsWith("/")) path = join(path, "index.html");
    const body = await readFile(path);
    res.writeHead(200, { "Content-Type": TYPES[extname(path)] ?? "application/octet-stream" });
    res.end(req.method === "HEAD" ? undefined : body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(8765);

const extensionPath = new URL("dist/extension", import.meta.url).pathname;
// Headless tests can't click the toolbar button (which grants activeTab), so give the
// test build access to the local test page instead.
const manifestPath = join(extensionPath, "manifest.json");
const originalManifest = await readFile(manifestPath, "utf8");
const manifest = JSON.parse(originalManifest);
manifest.host_permissions.push("<all_urls>");
manifest.permissions.push("tabs");
await writeFile(manifestPath, JSON.stringify(manifest, null, 2));
const context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), "fi-")), {
  executablePath: CHROME,
  headless: true,
  args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
});

// 1. Website
const page = await context.newPage();
page.on("console", (m) => m.type() === "error" && console.log("  [site console]", m.text()));
page.on("response", (r) => r.status() >= 400 && console.log("  [site http]", r.status(), r.url()));
await page.goto("http://localhost:8765/site/");
for (const text of ["Stock Market Hits All-Time High as Tech Rally Continues", "Local Hero Saves Family From Fire", "The drug reduced symptoms in most patients. Researchers plan a larger trial next year."]) {
  await page.fill("#input", text);
  const t = Date.now();
  await page.click("#flip");
  await page.waitForFunction(() => !document.querySelector("#flip").disabled, null, { timeout: 120000 });
  console.log(`site: ${text}\n   -> ${await page.textContent("#output")}  ${(await page.textContent("#status")) || ""} (${Date.now() - t} ms)`);
}

// 2. Extension: load the model via the popup, then flip headlines on a page.
let [sw] = context.serviceWorkers();
sw ??= await context.waitForEvent("serviceworker");
const extId = sw.url().split("/")[2];
const article = await context.newPage();
await article.goto("http://localhost:8765/site/test_article.html");
const popup = await context.newPage();
await popup.goto(`chrome-extension://${extId}/popup.html`);
console.log("extension text flip ->", JSON.stringify(await popup.evaluate(async () => {
  await chrome.runtime.sendMessage({ type: "load" });
  return chrome.runtime.sendMessage({ type: "flip", text: "Unemployment Rate Falls to Lowest Level in Two Decades" });
})));
const tabId = await popup.evaluate(async () => (await chrome.tabs.query({ url: "http://localhost:8765/site/test_article.html" }))[0].id);
console.log("flipPage ->", JSON.stringify(await popup.evaluate((tabId) => chrome.runtime.sendMessage({ type: "flipPage", tabId }), tabId)));
await article.waitForFunction(() => document.querySelectorAll("[data-fact-inverter-flipped]").length === 2, null, { timeout: 60000 });
for (const selector of ["h1", "h2"]) {
  const box = await article.locator(selector).boundingBox();
  await article.mouse.move(box.x + 20, box.y + box.height / 2);
  await article.waitForTimeout(200);
  const tip = await article.evaluate(() => [...document.querySelectorAll("div")].find((d) => d.textContent.startsWith("Original:") && d.style.display === "block")?.textContent);
  console.log(`  hover ${selector}: ${tip ?? "NO TOOLTIP"}`);
}
await article.mouse.move(5, 500);
await article.waitForTimeout(200);
console.log("  tooltip hidden after leaving:", await article.evaluate(() => ![...document.querySelectorAll("div")].some((d) => d.textContent.startsWith("Original:") && d.style.display === "block")));

// 3. Real news sites: how many headlines are found and flipped.
for (const url of process.argv.slice(2)) {
  const site = await context.newPage();
  try {
    await site.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
    await site.waitForTimeout(3000);
    const siteTab = await popup.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => t.url === u)?.id, site.url());
    const res = await popup.evaluate((tabId) => chrome.runtime.sendMessage({ type: "flipPage", tabId }), siteTab);
    await site.waitForTimeout(15000);
    const flipped = await site.$$eval("[data-fact-inverter-flipped]", (els) => els.slice(0, 4).map((e) => `${e.dataset.factInverterOriginal}  =>  ${e.textContent}`));
    console.log(`\n${url}: found ${res.count}, flipped after 15s: ${await site.$$eval("[data-fact-inverter-flipped]", (e) => e.length)}`);
    let shown = 0, tried = 0;
    for (const el of (await site.locator("[data-fact-inverter-flipped]").all()).slice(0, 8)) {
      await el.scrollIntoViewIfNeeded();
      const fb = await el.boundingBox();
      if (!fb) continue;
      tried++;
      await site.mouse.move(fb.x + Math.min(10, fb.width / 2), fb.y + fb.height / 2);
      await site.waitForTimeout(150);
      const info = await site.evaluate(([x, y]) => {
        const tip = [...document.querySelectorAll("div")].find((d) => d.textContent.startsWith("Original:") && d.style.display === "block");
        const stack = document.elementsFromPoint(x, y).slice(0, 4).map((e) => `${e.tagName.toLowerCase()}${e.dataset?.factInverterFlipped ? "*" : ""}(pe:${getComputedStyle(e).pointerEvents})`);
        return { tip: !!tip, stack: stack.join(" > "), vw: innerWidth, vh: innerHeight };
      }, [fb.x + Math.min(10, fb.width / 2), fb.y + fb.height / 2]);
      if (info.tip) shown++;
    }
    console.log(`    hover tooltips: ${shown}/${tried}`);
    flipped.forEach((f) => console.log("   ", f));
  } catch (e) {
    console.log(`${url}: ${e.message.split("\n")[0]}`);
  }
  await site.close();
}
for (const h of await article.$$eval("[data-fact-inverter-flipped]", (els) => els.map((e) => `${e.dataset.factInverterOriginal} => ${e.textContent}`))) console.log("  page:", h);
await popup.evaluate((tabId) => chrome.runtime.sendMessage({ type: "restorePage", tabId }), tabId);
console.log("  restored:", await article.$$eval("h1, h2", (els) => els.map((e) => e.textContent).join(" | ")));

await context.close();
server.close();
await writeFile(manifestPath, originalManifest);
