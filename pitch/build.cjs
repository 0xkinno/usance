const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");
const F = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "FACTS.json"), "utf8"));
const img = (n) => "data:image/png;base64," + fs.readFileSync(path.join(__dirname, "..", "docs", "screens", n)).toString("base64");
const LOGO = `<svg width="46" height="46" viewBox="0 0 60 60"><defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7fe3ff"/><stop offset="1" stop-color="#2f6bff"/></linearGradient></defs><circle cx="30" cy="30" r="30" fill="url(#lg)"/><path d="M18 14V34a12 12 0 0 0 24 0V14" stroke="#fff" stroke-width="7" fill="none" stroke-linecap="round"/></svg>`;
const N = 10;
const head = (i, k) => `<div class="top"><div class="brand">${LOGO}<span>Usance</span></div><div class="kick">${k}</div><div class="pg">${String(i).padStart(2, "0")} / ${N}</div></div>`;
const it = (t) => `<em>${t}</em>`;
const foot = `<div class="foot"><span>usance-green.vercel.app</span><span>Cardano DevX Hackathon  ·  Preprod</span></div>`;
const slides = [
  // 1 cover
  `<div class="cover"><svg class="clock" width="520" height="520" viewBox="-260 -260 520 520"><circle r="230" fill="none" stroke="rgba(127,227,255,.15)" stroke-width="3"/><path d="M0 -230 A230 230 0 1 1 -199 115" fill="none" stroke="url(#lg)" stroke-width="12" stroke-linecap="round"/>${[...Array(12)].map((_, i) => `<line x1="0" y1="-206" x2="0" y2="${i % 3 ? -194 : -184}" stroke="#7fe3ff" stroke-width="${i % 3 ? 3 : 6}" transform="rotate(${i * 30})"/>`).join("")}<line x1="0" y1="0" x2="0" y2="-170" stroke="#fff" stroke-width="8" stroke-linecap="round" transform="rotate(35)"/><line x1="0" y1="0" x2="0" y2="-110" stroke="#7fe3ff" stroke-width="12" stroke-linecap="round" transform="rotate(-70)"/><circle r="14" fill="#ffb454"/></svg><div class="ctext"><div class="kick">CARDANO DEVX HACKATHON</div><h1>Usance</h1><div class="sub">Sell your vesting ${it("without unlocking it.")}</div><p class="lead">A vesting lock becomes a deed token on Cardano. Whoever holds the deed owns the stream.</p><div class="chips"><span>Built on the Contracts Library</span><span>Aiken</span><span>MeshJS</span><span>Live on preprod</span></div></div></div>`,
  // 2 problem
  `${head(2, "THE PROBLEM")}<h2>A vesting lock pays one named person. ${it("That person cannot sell it.")}</h2><div class="g3"><div class="card"><b>Value is locked</b><p>Payroll, grants and team allocations vest over months.</p></div><div class="card"><b>Cash is needed now</b><p>Tomás is owed 120,000 tokens over twelve months. His rent is due on Friday.</p></div><div class="card"><b>The claim is a name</b><p>It sits in a datum. A buyer has to trust an escrow on a chat app.</p></div></div>${foot}`,
  // 3 what
  `${head(3, "WHAT USANCE DOES")}<h2>One deed token. ${it("Three moves.")}</h2><div class="g3"><div class="card step"><i>1</i><b>Issue</b><p>One transaction mints a deed and locks the funds. The lock is bound to the deed by name.</p></div><div class="card step"><i>2</i><b>Sell</b><p>List the deed. A buyer pays the seller and the fee in one transaction, or nothing moves.</p></div><div class="card step"><i>3</i><b>Claim</b><p>The holder of the deed claims what has vested. The old holder cannot.</p></div></div>${foot}`,
  // 4 rule
  `${head(4, "THE DESIGN")}<h2>The rule nobody ${it("can bend.")}</h2><div class="rule"><div class="rbox"><span>Lock address</span><b>linear_vesting</b><small>payment part</small></div><div class="rbox hot"><span>Stake slot</span><b>Script(deed_name)</b><small>the part that never changes</small></div><div class="rbox amb"><span>Deed token</span><b>blake2b_224(seed)</b><small>name = stake slot</small></div></div><p class="body">One deed releases exactly one lock. The library authorizes a script beneficiary by the presence of its zero withdrawal. Shared across locks, one deed would open them all. Usance binds each lock to its own deed, and the naive version is kept as a test fixture to show it can be drained.</p>${foot}`,
  // 5 proof
  `${head(5, "PROOF ON PREPROD")}<h2>${F.attacks.refusedOnChain} of ${F.attacks.total} attacks ${it("refused on chain.")}</h2><div class="split"><div><div class="stats"><div><b class="gr">${F.attacks.refusedOnChain}/${F.attacks.total}</b><small>refused by the scripts</small></div><div><b>890</b><small>Aiken checks</small></div><div><b class="am">8/8</b><small>mutants caught</small></div></div><p class="body">Issue, list, buy and claim all ran on preprod. Each refusal has a transaction you can open. The protocol was paused on chain: buys and issues were refused, and a seller could still cancel.</p></div><img class="shot" src="${img("proof.png")}"></div>${foot}`,
  // 6 product
  `${head(6, "THE PRODUCT")}<h2>A market ${it("you can use today.")}</h2><div class="shots"><img src="${img("board.png")}"><img src="${img("deed.png")}"></div><p class="body">A browser test wallet with no extension, or any CIP-30 wallet that is on preprod. Every deed shows its vesting curve and its recovery date in plain words, and every signature starts with a review.</p>${foot}`,
  // 7 measured
  `${head(7, "MEASURED")}<h2>${F.totals.feeAda} ADA of fees ${it("for the whole run.")}</h2><div class="g3"><div class="card"><b class="big">${F.totals.feeAda} ADA</b><p>Total fees across ${F.honestTransactions} honest transactions on preprod.</p></div><div class="card"><b class="big">${F.totals.worstMemPct}%</b><p>Memory limit used by the heaviest transaction.</p></div><div class="card"><b class="big">${F.totals.worstStepsPct}%</b><p>Step limit used by the heaviest transaction.</p></div></div>${foot}`,
  // 8 business
  `${head(8, "BUSINESS MODEL AND NEXT STEPS")}<h2>A fee on each sale ${it("funds it.")}</h2><div class="g3"><div class="card"><b>Fee</b><p>Up to 5 percent per sale, set in Settings and paid in the same transaction. Now 0.8 percent.</p></div><div class="card amb"><b>Before mainnet</b><p>An independent audit and a multi-signature fee authority. We say so plainly.</p></div><div class="card"><b>Open</b><p>Open source under Apache-2.0, built on the Contracts Library, scaffolded with cardano-init.</p></div></div>${foot}`,
  // 9 tools
  `${head(9, "TOOLS AND CRITERIA")}<h2>Built on ${it("the right tools.")}</h2><div class="tools">${["cardano-init|scaffold", "Contracts Library|Settings and vesting", "Aiken 1.1.24|validators", "MeshJS 2|transactions", "Yaci DevKit|local devnet", "Demeter|chain reads", "Vercel|live app"].map((x) => `<div class="card"><b>${x.split("|")[0]}</b><p>${x.split("|")[1]}</p></div>`).join("")}</div><div class="crit">${["Technical execution", "Innovation", "Completion", "Security", "Tools"].map((c) => `<span>${c}</span>`).join("")}</div>${foot}`,
  // 10 end
  `<div class="cover end"><div class="ctext c"><div class="logo-big">${LOGO.replace('width="46" height="46"', 'width="150" height="150"')}</div><h1>Usance</h1><div class="sub">Sell your vesting ${it("without unlocking it.")}</div><div class="chips"><span>usance-green.vercel.app</span><span>github.com/0xkinno/usance</span><span>youtu.be/AOd1vgFhnrY</span></div><p class="tag">#CardanoHackathon  #AlwaysTrueHacks</p></div></div>`,
];
const html = `<!doctype html><meta charset="utf-8"><style>
@page{size:1280px 720px;margin:0}
*{box-sizing:border-box;margin:0}body{font-family:Inter,'Segoe UI',sans-serif;color:#eaf1ff}
.s{width:1280px;height:720px;padding:46px 70px;page-break-after:always;overflow:hidden;position:relative;background:radial-gradient(900px 560px at 15% -10%,#0d33a0 0%,#061a63 45%,#030d3a 85%)}
.s:before{content:"";position:absolute;inset:0;background-image:linear-gradient(rgba(127,227,255,.06) 1px,transparent 1px),linear-gradient(90deg,rgba(127,227,255,.06) 1px,transparent 1px);background-size:64px 64px}
.s>*{position:relative}
.top{display:flex;align-items:center;justify-content:space-between;margin-bottom:34px}.brand{display:flex;align-items:center;gap:12px;font-weight:800;font-size:26px}
.kick{font-size:15px;font-weight:700;letter-spacing:.18em;color:#7fe3ff}.pg{font-size:16px;color:#9db3e6;font-weight:600}
h2{font-size:52px;line-height:1.08;font-weight:800;letter-spacing:-.025em;margin-bottom:34px;max-width:1000px}
em{font-family:'DejaVu Serif',Georgia,serif;font-style:italic;font-weight:600;color:#7fe3ff}
.card{padding:26px 28px;border-radius:22px;background:linear-gradient(160deg,rgba(24,52,140,.75),rgba(8,24,86,.8));border:1.5px solid rgba(127,227,255,.24)}
.card b{font-size:26px;display:block;margin-bottom:10px}.card p{font-size:19px;line-height:1.45;color:#b9cdfa}.card .big{font-size:56px;color:#7fe3ff;letter-spacing:-.02em}
.amb{border-color:#ffb454}.amb b{color:#ffb454}
.g3{display:grid;grid-template-columns:repeat(3,1fr);gap:24px;margin-top:50px}.g3 .card{min-height:300px;padding:34px 32px}.g3 .card b{font-size:32px;margin-bottom:16px}.g3 .card p{font-size:23px}.g3 .card .big{font-size:72px}
.step i{display:block;width:44px;height:44px;border-radius:50%;background:linear-gradient(135deg,#7fe3ff,#2f6bff);color:#021030;font-style:normal;font-weight:800;font-size:24px;line-height:44px;text-align:center;margin-bottom:16px}
.body{font-size:21px;line-height:1.55;color:#b9cdfa;max-width:1050px;margin-top:26px}
.rule{display:flex;gap:20px;margin-top:40px}.rbox{flex:1;padding:24px;border-radius:20px;border:2px solid #5d8cff;background:rgba(10,28,100,.85);text-align:center}.rbox span{display:block;font-size:15px;color:#9db3e6;letter-spacing:.1em;font-weight:700;margin-bottom:10px}.rbox b{font-size:25px}.rbox small{display:block;margin-top:8px;color:#9db3e6;font-size:15px}
.rbox.hot{border-color:#7fe3ff;box-shadow:0 0 40px rgba(127,227,255,.25)}.rbox.amb{border-color:#ffb454}
.split{display:flex;gap:30px;align-items:flex-start}.split>div{flex:1}.shot{width:520px;height:380px;object-fit:cover;object-position:top;border-radius:16px;border:1.5px solid rgba(127,227,255,.35)}
.stats{display:flex;gap:30px}.stats b{font-size:56px;letter-spacing:-.02em;display:block}.stats small{font-size:16px;color:#9db3e6;font-weight:600}.gr{color:#3ddc97}.am{color:#ffb454}
.shots{display:flex;gap:20px}.shots img{width:calc(50% - 10px);height:310px;object-fit:cover;object-position:top;border-radius:16px;border:1.5px solid rgba(127,227,255,.35)}
.tools{margin-top:20px;display:grid;grid-template-columns:repeat(4,1fr);gap:16px}.tools .card{padding:26px 22px}.tools b{font-size:21px}.tools p{font-size:16px}
.crit{display:flex;gap:14px;margin-top:30px}.crit span{flex:1;text-align:center;padding:14px;border-radius:99px;border:1.5px solid #3ddc97;background:rgba(61,220,151,.1);color:#3ddc97;font-weight:800;font-size:17px}
.foot{position:absolute;left:70px;right:70px;bottom:28px;display:flex;justify-content:space-between;font-size:14px;color:#7e94cc;font-weight:600}
.cover{display:flex;align-items:center;gap:30px;height:100%}.clock{flex:none}.ctext h1{font-size:128px;letter-spacing:-.04em;line-height:1;margin:12px 0 10px}.sub{font-size:40px;font-weight:800;letter-spacing:-.02em}
.lead{font-size:22px;color:#b9cdfa;margin:18px 0 24px;max-width:600px;line-height:1.45}.chips{display:flex;gap:12px;flex-wrap:wrap}.chips span{padding:10px 20px;border-radius:99px;border:1.5px solid rgba(127,227,255,.4);background:rgba(10,30,100,.6);font-weight:700;font-size:17px}
.end{justify-content:center;text-align:center}.end .ctext{margin:0 auto}.end .chips{justify-content:center;margin-top:30px}.tag{margin-top:34px;color:#7fe3ff;font-weight:800;font-size:22px}.logo-big{display:flex;justify-content:center}
</style>${slides.map((s) => `<section class="s">${s}</section>`).join("")}`;
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  await p.setContent(html, { waitUntil: "load" });
  await p.pdf({ path: path.join(__dirname, "usance-pitch.pdf"), width: "1280px", height: "720px", printBackground: true });
  await b.close();
  console.log("ok");
})();
