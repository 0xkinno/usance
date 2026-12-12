// Four README screenshots at one fixed size: board, deed, buy review, proof.
// Usage: BASE=<url> node e2e/shots.cjs   (needs MNEMONIC_B in ../off-chain/.env.local for the buy review)
const { chromium } = require("playwright");
const { MeshWallet, KoiosProvider } = require("@meshsdk/core");
const fs = require("node:fs");
const BASE = process.env.BASE || "https://usance-green.vercel.app";
const OUT = process.env.OUT || "../docs/screens";
const W = 1440, H = 900;

function wordsB() {
  const env = fs.readFileSync("../off-chain/.env.local", "utf8");
  const m = env.match(/^MNEMONIC_B=(.*)$/m);
  return m[1].replace(/^["']|["']$/g, "").trim().split(/\s+/);
}

(async () => {
  const koios = new KoiosProvider("preprod");
  const w = new MeshWallet({ networkId: 0, fetcher: koios, submitter: koios, key: { type: "mnemonic", words: wordsB() } });
  await w.init();
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1.5 });
  const p = await ctx.newPage();
  for (const m of ["getUtxosHex", "getCollateralHex", "getChangeAddressHex", "getUsedAddressesHex", "getUnusedAddressesHex", "getRewardAddressesHex"])
    await p.exposeFunction("__" + m, async () => w[m]());
  await p.exposeFunction("__signTx", (tx, partial) => w.signTx(tx, partial, false));
  await p.exposeFunction("__submitTx", () => { throw new Error("screenshots never submit"); });
  await p.addInitScript(() => {
    window.cardano = { mock: { name: "Mock Wallet", icon: "data:,", apiVersion: "0.1.0", supportedExtensions: [], enable: async () => ({
      getNetworkId: async () => 0, getUtxos: () => window.__getUtxosHex(), getCollateral: () => window.__getCollateralHex(), getBalance: async () => "00",
      getUsedAddresses: () => window.__getUsedAddressesHex(), getUnusedAddresses: () => window.__getUnusedAddressesHex(),
      getChangeAddress: () => window.__getChangeAddressHex(), getRewardAddresses: () => window.__getRewardAddressesHex(),
      signTx: (t, pt) => window.__signTx(t, pt), signData: async () => { throw new Error("no"); }, submitTx: (t) => window.__submitTx(t), getExtensions: async () => [] }) } };
  });
  const shot = (n) => p.screenshot({ path: `${OUT}/${n}.png` });
  await p.goto(BASE + "/#/board", { waitUntil: "networkidle" });
  await p.waitForSelector(".card.deed", { timeout: 30000 });
  await p.waitForTimeout(1500);
  await shot("board");
  // deed
  await p.locator(".deed-title").first().click();
  await p.waitForSelector("svg.chart", { timeout: 30000 });
  await p.mouse.move(700, 470);
  await p.waitForTimeout(1500);
  await shot("deed");
  // buy review, with the wallet connected
  await p.getByTestId("wallet-connect").click();
  await p.getByText("Mock Wallet").click();
  await p.getByTestId("wallet-cap").waitFor();
  await p.waitForTimeout(2500);
  await p.getByRole("button", { name: "Buy this deed" }).click();
  await p.getByRole("button", { name: "Confirm and sign" }).waitFor({ timeout: 90000 });
  await p.evaluate(() => {
    const r = document.querySelector(".review").getBoundingClientRect();
    window.scrollTo(0, window.scrollY + r.top - 150);
  });
  await p.waitForTimeout(800);
  await shot("buy");
  // proof
  await p.goto(BASE + "/#/proof", { waitUntil: "networkidle" });
  await p.waitForTimeout(2500);
  await p.evaluate(() => window.scrollTo(0, 0));
  await p.waitForTimeout(500);
  await shot("proof");
  await b.close();
})();
