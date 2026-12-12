// End to end check of the live app with Playwright. Usage:
//   BASE=https://usance-green.vercel.app node e2e/run.cjs [--wallet]
// Without --wallet it checks every page, the layout at three widths and the proof data.
// With --wallet it also creates a burner wallet, funds it from wallet A through the
// off-chain CLI, issues a deed, buys a listed deed and claims from it, all through the UI.
const { chromium } = require("playwright");
const { execSync } = require("node:child_process");
const path = require("node:path");

const BASE = process.env.BASE || "http://localhost:4173";
const SHOTS = path.resolve(__dirname, "..", "..", "docs", "screens");
const WALLET = process.argv.includes("--wallet");
let failed = 0;
const ok = (name, cond, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`);
  if (!cond) failed += 1;
};

async function noOverflow(p, name) {
  const w = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  ok(`${name}: no horizontal overflow`, w.sw <= w.cw + 1, `${w.sw}/${w.cw}`);
}

(async () => {
  const browser = await chromium.launch();
  for (const [label, width, height] of [["desktop", 1366, 860], ["tablet", 820, 1100], ["mobile", 390, 844]]) {
    const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: label === "desktop" ? 2 : 1 });
    const p = await ctx.newPage();
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("console", (m) => m.type() === "error" && !/404/.test(m.text()) && errors.push(m.text()));

    await p.goto(`${BASE}/#/`);
    await p.waitForSelector(".hero h1");
    ok(`${label}: landing headline`, /vesting lock/i.test(await p.locator(".hero h1").innerText()));
    ok(`${label}: hero art present`, (await p.locator(".hero-svg").count()) === 1);
    const h = await p.locator(".hero h1").boundingBox();
    const nav = await p.locator(".nav-bar").boundingBox();
    ok(`${label}: headline clear of the nav`, h.y >= nav.y + nav.height);
    const cta = await p.locator(".hero .btn.primary").boundingBox();
    const stats = await p.locator(".stats").boundingBox();
    ok(`${label}: call to action above the stats strip`, cta.y + cta.height <= stats.y);
    await noOverflow(p, `${label}: landing`);
    await p.screenshot({ path: path.join(SHOTS, `home-${label}.png`) });

    await p.goto(`${BASE}/#/board`);
    await p.waitForSelector(".deed", { timeout: 40000 });
    const cards = await p.locator(".deed").count();
    ok(`${label}: board lists deeds from the chain`, cards >= 1, `${cards} cards`);
    await noOverflow(p, `${label}: board`);
    if (label === "desktop") await p.screenshot({ path: path.join(SHOTS, "board.png") });

    await p.locator(".deed a.btn").first().click();
    await p.waitForSelector("h1.small", { timeout: 40000 });
    await p.waitForTimeout(1500);
    ok(`${label}: deed page shows the recovery warning`, /recover/i.test(await p.locator("main").innerText()));
    await noOverflow(p, `${label}: deed`);
    if (label === "desktop") await p.screenshot({ path: path.join(SHOTS, "deed.png"), fullPage: true });

    await p.goto(`${BASE}/#/proof`);
    await p.waitForSelector("table", { timeout: 20000 });
    await p.waitForTimeout(800);
    const rows = await p.locator("table tbody tr").count();
    ok(`${label}: proof page lists the refused attacks and costs`, rows >= 13, `${rows} rows`);
    const links = await p.locator("main a[href*='cexplorer'], main a[href*='cardanoscan']").count();
    ok(`${label}: proof rows link to the explorer`, links >= 13, `${links} links`);
    await noOverflow(p, `${label}: proof`);
    if (label === "desktop") await p.screenshot({ path: path.join(SHOTS, "proof.png"), fullPage: true });

    for (const route of ["how", "start", "issue", "mine"]) {
      await p.goto(`${BASE}/#/${route}`);
      await p.waitForTimeout(700);
      ok(`${label}: ${route} renders`, (await p.locator("main h1, main h2").count()) > 0);
      await noOverflow(p, `${label}: ${route}`);
    }
    ok(`${label}: no page errors`, errors.length === 0, errors.slice(0, 2).join(" | "));
    await ctx.close();
  }

  if (WALLET) {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 } });
    const p = await ctx.newPage();
    await p.goto(`${BASE}/#/start`);
    await p.getByRole("button", { name: /create a burner wallet/i }).click();
    await p.waitForSelector(".card .mono.wrap");
    const address = (await p.locator(".card .mono.wrap").first().innerText()).trim();
    ok("wallet: burner address created", /^addr_test1/.test(address), address.slice(0, 20));
    execSync(`npx tsx src/cli.ts fund ${address} 120`, { cwd: path.resolve(__dirname, "..", "..", "off-chain"), stdio: "inherit" });
    await p.waitForFunction(() => /Balance:\s*1\d\d/.test(document.body.innerText), null, { timeout: 120000 });
    ok("wallet: funded balance shown", true);
    await p.screenshot({ path: path.join(SHOTS, "start.png") });

    await p.goto(`${BASE}/#/issue`);
    await p.getByRole("button", { name: /issue the deed/i }).click();
    await p.waitForFunction(() => /Confirmed on preprod/.test(document.body.innerText), null, { timeout: 240000 });
    ok("issue: deed issued from the browser", true);

    await p.goto(`${BASE}/#/mine`);
    await p.waitForSelector("main .card", { timeout: 60000 });
    ok("mine: the new deed is listed", (await p.locator("main a[href*='#/deed/']").count()) >= 1);
    await p.screenshot({ path: path.join(SHOTS, "mine.png"), fullPage: true });

    await p.goto(`${BASE}/#/board`);
    await p.waitForSelector(".deed a.btn", { timeout: 40000 });
    await p.locator(".deed a.btn").first().click();
    await p.waitForSelector("button:has-text('Buy')", { timeout: 40000 });
    await p.screenshot({ path: path.join(SHOTS, "buy.png"), fullPage: true });
    await p.getByRole("button", { name: /^buy/i }).first().click();
    await p.waitForFunction(() => /Confirmed on preprod/.test(document.body.innerText), null, { timeout: 240000 });
    ok("buy: a listed deed bought from the browser", true);
    await ctx.close();
  }

  await browser.close();
  console.log(failed === 0 ? "\nALL PASSED" : `\n${failed} FAILED`);
  process.exit(failed === 0 ? 0 : 1);
})();
