const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");
const F = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "FACTS.json"), "utf8"));
const img = (n) => "data:image/png;base64," + fs.readFileSync(path.join(__dirname, "..", "docs", "screens", n)).toString("base64");
const slides = [
  `<h1>Usance</h1><p class="big">Sell the claim on a vesting lock.</p><p>A Cardano deed token for Contracts Library vesting locks. Live on preprod.</p><p class="mono">usance-green.vercel.app</p>`,
  `<h2>The problem</h2><p class="big">A vesting lock pays one named person. That person cannot sell it.</p><ul><li>Payroll and grants lock value for months</li><li>The holder needs money now</li><li>The claim is a name in a datum, not something anyone can hold</li></ul>`,
  `<h2>What Usance does</h2><div class="cols"><div><b>Issue</b><p>One transaction mints a deed and locks the funds. The lock is bound to the deed by name.</p></div><div><b>Sell</b><p>List the deed. A buyer pays the seller and the fee in one transaction, or nothing moves.</p></div><div><b>Claim</b><p>The holder of the deed claims what has vested. The old holder cannot.</p></div></div>`,
  `<h2>The rule nobody can bend</h2><p class="big">One deed releases exactly one lock.</p><p>The library authorizes a script beneficiary by the presence of its zero withdrawal. Shared across locks, one deed would open them all. Usance binds each lock to its own deed. We kept the naive version as a test fixture to show it can be drained.</p>`,
  `<h2>Proof on preprod</h2><p class="big">${F.attacks.refusedOnChain} of ${F.attacks.total} attacks refused by the scripts, recorded on chain.</p><p>Issue, list, buy and claim all ran on preprod. Eight deliberate rule breaks in the source are all caught by the tests.</p><img src="${img("proof.png")}">`,
  `<h2>The product</h2><div class="shots"><img src="${img("board.png")}"><img src="${img("deed.png")}"></div><p>A browser burner wallet, no extension. Every deed shows its recovery date in plain words.</p>`,
  `<h2>Measured</h2><p class="big">${F.totals.feeAda} ADA of fees for the whole run.</p><p>The heaviest transaction uses ${F.totals.worstMemPct}% of the memory limit and ${F.totals.worstStepsPct}% of the step limit.</p>`,
  `<h2>Business model and next steps</h2><ul><li>A fee of up to 5 percent per sale, set in Settings and paid in the same transaction</li><li>Mainnet needs an independent audit and a multi-signature fee authority</li><li>Open source, Apache-2.0</li></ul><p class="mono">github.com/0xkinno/usance</p>`,
];
const html = `<!doctype html><meta charset="utf-8"><style>
@page{size:1280px 720px;margin:0}
*{box-sizing:border-box}body{margin:0;font-family:Manrope,Segoe UI,sans-serif;color:#f3f8ff}
.s{width:1280px;height:720px;padding:70px 80px;page-break-after:always;overflow:hidden;position:relative;background:radial-gradient(900px 500px at 90% -10%,#2f6bff88,transparent 60%),linear-gradient(160deg,#061653,#030d3a)}
h1{font-size:110px;margin:60px 0 10px;letter-spacing:-3px}h2{font-size:48px;margin:0 0 28px;color:#7fe3ff}
.big{font-size:38px;line-height:1.2;margin:0 0 24px;font-weight:700;max-width:900px}p,li{font-size:24px;line-height:1.5;color:#c3d6ff;max-width:1000px}
.mono{font-family:Consolas,monospace;color:#7fe3ff}
.cols{display:flex;gap:28px}.cols div{flex:1;padding:26px;border:1px solid #82afff44;border-radius:18px;background:#1c4fe633}.cols b{font-size:30px;color:#fff}
img{max-width:100%}.s>img{width:100%;height:290px;border-radius:12px;border:1px solid #82afff55;object-fit:cover;object-position:top}
.shots{display:flex;gap:20px}.shots img{width:48%;height:330px;object-fit:cover;object-position:top;border-radius:12px;border:1px solid #82afff55}
</style>${slides.map((s) => `<section class="s">${s}</section>`).join("")}`;
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  await p.setContent(html, { waitUntil: "load" });
  await p.pdf({ path: path.join(__dirname, "usance-pitch.pdf"), width: "1280px", height: "720px", printBackground: true });
  await b.close();
  console.log("ok");
})();
