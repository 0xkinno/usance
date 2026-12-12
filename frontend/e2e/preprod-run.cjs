// A real run on preprod through the deployed UI with a mock CIP-30 wallet: faucet, buy a listed
// deed, claim what has vested, list it again. Asserts the wallet's tWAGE grew and the lock
// continues at the same address. Records every transaction hash.
// Usage: WALLET_FILE=<path> node e2e/preprod-run.cjs   (BASE defaults to the live site)
const { chromium } = require("playwright");
const { MeshWallet, KoiosProvider } = require("@meshsdk/core");
const fs = require("node:fs");
const BASE = process.env.BASE || "https://usance-green.vercel.app";
const OUTF = process.env.OUT || "../deployments/preprod-browser-run.json";
const ok = (c, m) => { if (!c) { console.error("FAIL", m); process.exit(1); } console.log("ok  ", m); };
const live = JSON.parse(fs.readFileSync("../deployments/preprod-live.json", "utf8"));
const unit = live.tokenPolicy + Buffer.from(live.tokenName).toString("hex");

(async () => {
  const koios = new KoiosProvider("preprod");
  const wf = process.env.WALLET_FILE;
  const words = wf && fs.existsSync(wf) ? fs.readFileSync(wf, "utf8").split(" ") : MeshWallet.brew();
  if (wf) fs.writeFileSync(wf, words.join(" "));
  const w = new MeshWallet({ networkId: 0, fetcher: koios, submitter: koios, key: { type: "mnemonic", words } });
  await w.init();
  const addr = await w.getChangeAddress();
  const bal = async (u) => (await koios.fetchAddressUTxOs(addr)).reduce((s, x) => s + BigInt(x.output.amount.find((a) => a.unit === u)?.quantity ?? "0"), 0n);
  const until = async (fn, what, ms = 240000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await fn()) return; } catch {} await new Promise((r) => setTimeout(r, 4000)); } throw new Error("timeout: " + what); };

  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  const sent = [];
  for (const m of ["getUtxosHex", "getCollateralHex", "getChangeAddressHex", "getUsedAddressesHex", "getUnusedAddressesHex", "getRewardAddressesHex"])
    await p.exposeFunction("__" + m, async () => w[m]());
  await p.exposeFunction("__signTx", (tx, partial) => w.signTx(tx, partial, false));
  await p.exposeFunction("__submitTx", async (tx) => { const h = await w.submitTx(tx); sent.push(h); return h; });
  await p.addInitScript(() => {
    window.cardano = { mock: { name: "Mock Wallet", icon: "data:,", apiVersion: "0.1.0", supportedExtensions: [], enable: async () => ({
      getNetworkId: async () => 0, getUtxos: () => window.__getUtxosHex(), getCollateral: () => window.__getCollateralHex(), getBalance: async () => "00",
      getUsedAddresses: () => window.__getUsedAddressesHex(), getUnusedAddresses: () => window.__getUnusedAddressesHex(),
      getChangeAddress: () => window.__getChangeAddressHex(), getRewardAddresses: () => window.__getRewardAddressesHex(),
      signTx: (t, pt) => window.__signTx(t, pt), signData: async () => { throw new Error("no"); }, submitTx: (t) => window.__submitTx(t), getExtensions: async () => [] }) } };
  });
  const rec = { wallet: addr, steps: [] };
  const step = async (name, fn) => { await fn(); const hs = await p.locator(".notice a[href*=\"/tx/\"]").evaluateAll((a) => a.map((x) => x.getAttribute("href"))); rec.steps.push({ step: name, tx: (hs.pop() || "").split("/tx/")[1] ?? null }); fs.writeFileSync(OUTF, JSON.stringify(rec, null, 2) + "\n"); };
  const confirmFlow = async (label) => {
    await p.getByRole("button", { name: "Confirm and sign" }).waitFor({ timeout: 120000 });
    await p.getByRole("button", { name: "Confirm and sign" }).click();
    await p.getByText("Confirmed on preprod.").waitFor({ timeout: 240000 });
    console.log("done:", label);
  };

  await p.goto(BASE + "/#/start", { waitUntil: "networkidle" });
  await p.getByTestId("wallet-connect").click();
  await p.getByText("Mock Wallet").click();
  await p.getByTestId("wallet-cap").waitFor();
  if ((await bal("lovelace")) < 60_000_000n) {
    await step("faucet", async () => {
      await p.getByRole("button", { name: "Send me test ADA" }).click();
      await until(async () => (await bal("lovelace")) >= 90_000_000n, "faucet funds");
    });
  }
  ok((await bal("lovelace")) >= 90_000_000n, "wallet funded by the site faucet");

  await p.goto(BASE + "/#/board");
  await p.waitForSelector(".card.deed", { timeout: 60000 });
  await p.locator(".deed-title", { hasText: "43,200 tWAGE" }).first().click();
  await p.waitForSelector("svg.chart", { timeout: 60000 });
  const url = p.url();
  const deedName = url.split("/deed/")[1];
  await step("buy", async () => {
    await p.getByRole("button", { name: "Buy this deed" }).click();
    await confirmFlow("buy");
  });
  await until(async () => (await koios.fetchAddressUTxOs(addr)).some((u) => u.output.amount.some((a) => a.unit.startsWith(deedName.slice(0, 0)) && a.unit.includes(deedName))), "deed in wallet");
  ok(true, "the deed is in the wallet after the buy");

  await p.goto(url); await p.reload({ waitUntil: "networkidle" });
  await p.getByRole("button", { name: "Claim what has vested" }).waitFor({ timeout: 90000 });
  const lockBefore = (await p.locator("dl.wide a.mono").first().getAttribute("href"));
  const t0 = await bal(unit);
  await step("claim", async () => {
    await p.getByRole("button", { name: "Claim what has vested" }).click();
    await confirmFlow("claim");
  });
  await until(async () => (await bal(unit)) > t0, "tWAGE arrives", 120000);
  const gained = (await bal(unit)) - t0;
  ok(gained > 0n, `claimed ${gained} tWAGE into the wallet`);
  await p.reload({ waitUntil: "networkidle" });
  await p.waitForSelector("svg.chart", { timeout: 60000 });
  const lockAfter = (await p.locator("dl.wide a.mono").first().getAttribute("href"));
  ok(lockBefore === lockAfter && !!lockAfter, "the lock continues at the same address");
  rec.claimedTWAGE = gained.toString();
  rec.lockAddressLink = lockAfter;

  await p.getByLabel("Price in ADA").fill("30");
  await step("relist", async () => {
    await p.getByRole("button", { name: "List for sale" }).click();
    await confirmFlow("relist");
  });
  rec.deed = deedName;
  fs.writeFileSync(OUTF, JSON.stringify(rec, null, 2) + "\n");
  ok(errs.length === 0, "no page errors " + errs.join(";"));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
