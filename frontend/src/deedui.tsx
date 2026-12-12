import { useEffect, useMemo, useRef, useState } from "react";
import type { DeedLock } from "usance-lib";

import { when } from "./chain";

// What a deed looks like to a person: the asset in plain words, the stream as a chart and the
// amount released while the page is open.

export type Asset = { policyId: string; assetName: string; symbol: string; unit: number; decimals: number };

const printable = (hex: string): string | null => {
  try {
    const s = decodeURIComponent(hex.replace(/(..)/g, "%$1"));
    return /^[\x20-\x7e]{1,32}$/.test(s) ? s : null;
  } catch {
    return null;
  }
};

export function assetOf(lock: DeedLock): Asset {
  const v = lock.datum.vesting[0]!;
  if (v.policyId === "") return { policyId: "", assetName: "", symbol: "ADA", unit: 1_000_000, decimals: 2 };
  return { policyId: v.policyId, assetName: v.assetName, symbol: printable(v.assetName) ?? `${v.assetName.slice(0, 6)}`, unit: 1, decimals: 0 };
}

export const qty = (v: bigint | number, a: Asset, extra = 0): string =>
  `${(Number(v) / a.unit).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: a.decimals + extra })} ${a.symbol}`;

export type Plan = { total: bigint; start: number; end: number };

export const vestedAt = (p: Plan, t: number): number => {
  if (t <= p.start) return 0;
  if (t >= p.end) return Number(p.total);
  return (Number(p.total) * (t - p.start)) / (p.end - p.start);
};

/** The demo configuration the seed run wrote: the token and a stated reference price. */
export type Demo = { tokenName: string; tokenPolicy: string; referencePriceAda: number };
let demo: Promise<Demo | null> | null = null;
export const loadDemo = (): Promise<Demo | null> =>
  (demo ??= fetch("/data/preprod-live.json")
    .then((r) => (r.ok ? (r.json() as Promise<Demo>) : null))
    .catch(() => null));

export function useDemo(): Demo | null {
  const [d, setD] = useState<Demo | null>(null);
  useEffect(() => void loadDemo().then(setD), []);
  return d;
}

/** Price per token and the discount against the stated reference price, for token deeds. */
export function discount(priceLovelace: bigint, total: bigint, a: Asset, d: Demo | null) {
  if (a.policyId === "" || !d) return null;
  const perToken = Number(priceLovelace) / 1e6 / Number(total);
  const face = d.referencePriceAda;
  return { perToken, face, pct: Math.round((1 - perToken / face) * 100) };
}

/** A clock that starts at the chain's time and keeps running locally. */
export function useChainClock(chainNow: number): number {
  const base = useRef({ chain: chainNow, local: Date.now() });
  useEffect(() => {
    base.current = { chain: chainNow, local: Date.now() };
  }, [chainNow]);
  const [t, setT] = useState(chainNow);
  useEffect(() => {
    const id = setInterval(() => setT(base.current.chain + (Date.now() - base.current.local)), 250);
    return () => clearInterval(id);
  }, []);
  return t;
}

export function StreamCounter({ plan, asset, now }: { plan: Plan; asset: Asset; now: number }) {
  const opened = useRef<number | null>(null);
  if (opened.current === null) opened.current = vestedAt(plan, now);
  const active = now > plan.start && now < plan.end;
  const perSecond = active ? (Number(plan.total) / (plan.end - plan.start)) * 1000 : 0;
  const since = Math.max(0, vestedAt(plan, now) - opened.current);
  return (
    <div className="stream" role="status" aria-label="Live stream">
      <div>
        <span className="quiet">Streaming now</span>
        <b className="num">
          {active ? (perSecond / asset.unit).toLocaleString("en-US", { maximumFractionDigits: asset.unit > 1 ? 6 : 4 }) : "0"} {asset.symbol}
          <small> per second</small>
        </b>
      </div>
      <div>
        <span className="quiet">Released since you opened this page</span>
        <b className="num live">
          {(since / asset.unit).toLocaleString("en-US", { minimumFractionDigits: asset.unit > 1 ? 6 : 3, maximumFractionDigits: asset.unit > 1 ? 6 : 3 })} {asset.symbol}
        </b>
      </div>
    </div>
  );
}

const W = 760;
const H = 260;
const PAD = { l: 64, r: 24, t: 20, b: 40 };

export function VestChart({ plan, recovery, asset, now }: { plan: Plan; recovery: number; asset: Asset; now: number }) {
  const t0 = plan.start;
  const t1 = Math.max(recovery, plan.end);
  const total = Number(plan.total);
  const x = (t: number) => PAD.l + ((t - t0) / (t1 - t0)) * (W - PAD.l - PAD.r);
  const y = (v: number) => PAD.t + (1 - v / total) * (H - PAD.t - PAD.b);
  const [hover, setHover] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const nowC = Math.min(Math.max(now, t0), t1);
  const vestedNow = vestedAt(plan, now);
  const ramp = `M ${x(t0)} ${y(0)} L ${x(plan.end)} ${y(total)} L ${x(t1)} ${y(total)}`;
  const area = `${ramp} L ${x(t1)} ${y(0)} Z`;
  const done = `M ${x(t0)} ${y(0)} L ${x(Math.min(nowC, plan.end))} ${y(vestedNow)} L ${x(Math.min(nowC, plan.end))} ${y(0)} Z`;
  const ticks = useMemo(() => [0, 0.25, 0.5, 0.75, 1].map((f) => f * total), [total]);

  const onMove = (e: React.PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const t = t0 + ((px - PAD.l) / (W - PAD.l - PAD.r)) * (t1 - t0);
    setHover(Math.min(Math.max(t, t0), t1));
  };
  const hv = hover === null ? null : { t: hover, v: vestedAt(plan, hover) };

  return (
    <svg
      ref={svg}
      className="chart"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`Vesting curve for ${qty(plan.total, asset)}: ${qty(vestedNow, asset)} vested so far`}
      onPointerMove={onMove}
      onPointerLeave={() => setHover(null)}
    >
      <defs>
        <linearGradient id="vc-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#7fe3ff" stopOpacity="0.55" />
          <stop offset="1" stopColor="#2f6bff" stopOpacity="0.05" />
        </linearGradient>
        <filter id="vc-glow" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="3" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      {ticks.map((v) => (
        <g key={v}>
          <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} className="grid-line" />
          <text x={PAD.l - 10} y={y(v) + 4} textAnchor="end" className="axis">
            {(v / asset.unit).toLocaleString("en-US", { maximumFractionDigits: 0 })}
          </text>
        </g>
      ))}
      <path d={area} fill="rgba(127,190,255,0.08)" />
      <path d={done} fill="url(#vc-fill)" />
      <path d={ramp} fill="none" stroke="#bfefff" strokeWidth="2.5" strokeLinejoin="round" filter="url(#vc-glow)" />
      {recovery > plan.end && (
        <g>
          <line x1={x(recovery)} x2={x(recovery)} y1={PAD.t} y2={H - PAD.b} className="recover-line" />
          <text x={x(recovery) - 6} y={PAD.t + 12} textAnchor="end" className="recover-text">
            locker may recover
          </text>
        </g>
      )}
      <line x1={x(nowC)} x2={x(nowC)} y1={PAD.t} y2={H - PAD.b} className="now-line" />
      <circle cx={x(nowC)} cy={y(vestedNow)} r="5" fill="#fff" filter="url(#vc-glow)" />
      <circle cx={x(nowC)} cy={y(vestedNow)} r="5" className="pulse" />
      <text x={x(t0)} y={H - 12} className="axis">
        {when(t0)}
      </text>
      <text x={x(plan.end)} y={H - 12} textAnchor="middle" className="axis">
        {plan.end < t1 ? `ends ${when(plan.end)}` : ""}
      </text>
      <text x={W - PAD.r} y={H - 12} textAnchor="end" className="axis">
        {when(t1)}
      </text>
      {hv && (
        <g pointerEvents="none">
          <line x1={x(hv.t)} x2={x(hv.t)} y1={PAD.t} y2={H - PAD.b} className="cross" />
          <circle cx={x(hv.t)} cy={y(hv.v)} r="4" fill="#7fe3ff" />
          <g transform={`translate(${Math.min(Math.max(x(hv.t) - 80, PAD.l), W - PAD.r - 160)} ${PAD.t + 24})`}>
            <rect width="160" height="44" rx="8" className="tip" />
            <text x="10" y="18" className="tip-t">
              {when(hv.t)}
            </text>
            <text x="10" y="35" className="tip-v">
              {qty(hv.v, asset, 2)} vested
            </text>
          </g>
        </g>
      )}
    </svg>
  );
}
