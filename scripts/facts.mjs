// Writes docs/FACTS.json from the deployment and proof records. Every number in the
// README and the docs comes from this file.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const read = (f) => JSON.parse(readFileSync(new URL(`../deployments/${f}`, import.meta.url), "utf8"));
const dep = read("preprod.json");
const flow = read("preprod-flow.json");
const costs = read("costs.json");
const refusals = read("preprod-refusals.json");
const LIMITS = { mem: 17_500_000, steps: 10_000_000_000 };
const sum = (k) => costs.reduce((s, c) => s + c[k], 0);
const worst = (k) => costs.reduce((m, c) => Math.max(m, c[k]), 0);
const facts = {
  network: "preprod",
  deployment: { deedHash: dep.deedHash, marketHash: dep.marketHash, marketAddress: dep.marketAddress, settingsPolicy: dep.settingsPolicy, txs: dep.txs },
  attacks: { total: refusals.length, refusedOnChain: refusals.filter((r) => r.tx).length },
  honestTransactions: flow.length,
  costs: costs.map((c) => ({ ...c, feeAda: c.fee / 1e6, memPct: +((100 * c.mem) / LIMITS.mem).toFixed(2), stepsPct: +((100 * c.steps) / LIMITS.steps).toFixed(2) })),
  totals: { feeAda: +(sum("fee") / 1e6).toFixed(3), worstMemPct: +((100 * worst("mem")) / LIMITS.mem).toFixed(2), worstStepsPct: +((100 * worst("steps")) / LIMITS.steps).toFixed(2) },
};
mkdirSync(new URL("../docs/", import.meta.url), { recursive: true });
writeFileSync(new URL("../docs/FACTS.json", import.meta.url), `${JSON.stringify(facts, null, 2)}\n`);
console.log(JSON.stringify(facts.attacks), facts.totals);
