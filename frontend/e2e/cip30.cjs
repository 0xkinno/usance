// Drives the deployed app with a mock CIP-30 wallet (window.cardano.mock) whose keys live in
// Node. Usage: BASE=<url> [FUNDED=1] node e2e/cip30.cjs
const { chromium } = require("playwright");
const { MeshWallet, KoiosProvider } = require("@meshsdk/core");
const { execSync } = require("node:child_process");
const BASE = process.env.BASE || "https://usance-green.vercel.app";
const ok = (c, m) => { if (!c) { console.error("FAIL", m); process.exit(1); } console.log("ok  ", m); };

(async () => {
  const koios = new KoiosProvider("preprod");
  const fs = require("node:fs");
  const wf = process.env.WALLET_FILE;
  const words = wf && fs.existsSync(wf) ? fs.readFileSync(wf, "utf8").split(" ") : MeshWallet.brew();
  if (wf) fs.writeFileSync(wf, words.join(" "));
  const w = new MeshWallet({ networkId: 0, fetcher: koios, submitter: koios, key: { type: "mnemonic", words } });
  await w.init();
  const addr = await w.getChangeAddress();
  console.log("mock wallet", addr);
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  const p = await ctx.newPage();
  const errs = [];
  p.on("pageerror", (e) => errs.push(e.message));
  let network = 0;
  await p.exposeFunction("__net", () => network);
  for (const m of ["getUtxosHex", "getCollateralHex", "getChangeAddressHex", "getUsedAddressesHex", "getUnusedAddressesHex", "getRewardAddressesHex"])
    await p.exposeFunction("__" + m, async () => { const r = await w[m](); return r; });
  await p.exposeFunction("__signTx", (tx, partial) => w.signTx(tx, partial, false));
  await p.exposeFunction("__submitTx", (tx) => w.submitTx(tx));
  await p.addInitScript(() => {
    const call = (n) => async () => window["__" + n]();
    window.cardano = window.cardano || {};
    window.cardano.mock = {
      name: "Mock Wallet", icon: "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIyIiBoZWlnaHQ9IjIiLz4=", apiVersion: "0.1.0", supportedExtensions: [],
      enable: async () => ({
        getNetworkId: async () => window.__net(),
        getUtxos: async () => window.__getUtxosHex(),
        getCollateral: async () => window.__getCollateralHex(),
        getBalance: async () => "00",
        getUsedAddresses: call("getUsedAddressesHex"),
        getUnusedAddresses: call("getUnusedAddressesHex"),
        getChangeAddress: async () => (await window.__getChangeAddressHex()),
        getRewardAddresses: call("getRewardAddressesHex"),
        signTx: async (tx, partial) => window.__signTx(tx, partial),
        signData: async () => { throw new Error("no"); },
        submitTx: async (tx) => window.__submitTx(tx),
        getExtensions: async () => [],
      }),
    };
  });
  await p.goto(BASE + "/#/board", { waitUntil: "networkidle" });
  await p.getByTestId("wallet-connect").click();
  ok(await p.getByText("Mock Wallet").count() === 1, "installed wallet listed");
  ok(await p.getByText("Test wallet in this browser").count() === 1, "test wallet option listed");

  network = 1;
  await p.getByText("Mock Wallet").click();
  await p.waitForTimeout(1500);
  ok(await p.getByText("Switch your wallet to Preprod").count() === 1, "mainnet wallet refused");
  network = 0;
  await p.getByText("Mock Wallet").click();
  await p.getByTestId("wallet-cap").waitFor({ timeout: 20000 });
  const cap = await p.getByTestId("wallet-cap").textContent();
  ok(/Preprod/.test(cap), "connected capsule shows Preprod: " + cap);
  await p.screenshot({ path: process.env.OUT || "/tmp/cip30.png" });

  if (process.env.FUNDED) {
    if (!process.env.SKIP_FUND) {
      execSync(`cd ../off-chain && npx tsx src/cli.ts fund ${addr} 40`, { stdio: "inherit" });
      await p.waitForTimeout(40000);
    }
    await p.goto(BASE + "/#/issue");
    await p.getByRole("button", { name: /Quick deed/ }).click();
    await p.waitForTimeout(15000);
    await p.getByRole("button", { name: "Confirm and sign" }).waitFor({ timeout: 60000 });
    await p.getByRole("button", { name: "Confirm and sign" }).click();
    await p.getByText(/Submitted|confirmed|Transaction/i).first().waitFor({ timeout: 120000 });
    console.log(await p.locator(".step, [role=status]").allTextContents());
    ok(true, "deed issued through a CIP-30 wallet");
  }
  await p.getByTestId("wallet-cap").click();
  await p.getByRole("button", { name: "Disconnect" }).click();
  ok(await p.getByTestId("wallet-connect").count() === 1, "disconnect returns to Connect wallet");
  ok(errs.length === 0, "no page errors " + errs.join(";"));
  await b.close();
})();
