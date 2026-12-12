#!/usr/bin/env node
// House-style check for everything a person reads: README, docs, spec, UI strings, pitch.
// Fails on emoji, em dashes, en dashes and a short list of empty marketing words.
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";

const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], { encoding: "utf8" })
  .split("\n")
  .filter(Boolean);

// Prose written for this project. Scaffold-owned files are listed in "Taken from the starter".
const IN_SCOPE = [
  /^README\.md$/,
  /^(RISK|FINDINGS|EVIDENCE|PROOF|MILESTONE|JUDGE|SECURITY|DESIGN)\.md$/,
  /^docs\/.*\.(md|html)$/,
  /^spec\/.*\.md$/,
  /^frontend\/(index\.html|src\/.*\.(ts|tsx|css|html))$/,
  /^pitch\/.*\.html$/,
];
const OUT_OF_SCOPE = [/\.test\.tsx?$/, /^frontend\/src\/generated\//];

const banned = ["revolutionary", "seamless", "cutting-edge", "world-class", "military-grade", "zero-trust", "fictional"];
const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F2FF}\u{FE0F}]/u;
const dashes = /[–—]/;

let bad = 0;
for (const f of files) {
  if (!IN_SCOPE.some((r) => r.test(f)) || OUT_OF_SCOPE.some((r) => r.test(f)) || !existsSync(f)) continue;
  const lines = readFileSync(f, "utf8").split("\n");
  lines.forEach((line, i) => {
    const hit = [];
    if (emoji.test(line)) hit.push("emoji");
    if (dashes.test(line)) hit.push("em or en dash");
    for (const w of banned) if (line.toLowerCase().includes(w)) hit.push(`word "${w}"`);
    if (hit.length) {
      bad++;
      console.log(`${f}:${i + 1}: ${hit.join(", ")}`);
    }
  });
}
if (bad) {
  console.error(`check-copy: ${bad} line(s) to fix`);
  process.exit(1);
}
console.log("check-copy: ok");
