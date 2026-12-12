import type { ReactNode } from "react";

/** Isometric plate: a square drawn in a plane whose axes run along the two iso directions. */
const ISO = "matrix(0.866 0.5 -0.866 0.5 0 0)";

function Slab({ cx, cy, s, t, tone, children }: { cx: number; cy: number; s: number; t: number; tone: "top" | "mid" | "low"; children?: ReactNode }) {
  const w = 1.732 * s;
  const h = s;
  const left = `${cx - w},${cy} ${cx},${cy + h} ${cx},${cy + h + t} ${cx - w},${cy + t}`;
  const right = `${cx},${cy + h} ${cx + w},${cy} ${cx + w},${cy + t} ${cx},${cy + h + t}`;
  return (
    <g>
      <polygon points={left} fill={`url(#side-l-${tone})`} stroke="#6fb4ff" strokeOpacity={0.35} strokeWidth={1} />
      <polygon points={right} fill={`url(#side-r-${tone})`} stroke="#6fb4ff" strokeOpacity={0.35} strokeWidth={1} />
      <g transform={`translate(${cx} ${cy}) ${ISO}`}>
        <rect x={-s} y={-s} width={2 * s} height={2 * s} fill={`url(#top-${tone})`} stroke="#9fd0ff" strokeOpacity={tone === "top" ? 0.75 : 0.45} strokeWidth={1.4} />
        {children}
      </g>
    </g>
  );
}

function Cube({ cx, cy, a, glow }: { cx: number; cy: number; a: number; glow?: boolean }) {
  const w = 0.866 * a;
  const h = 0.5 * a;
  const top = `${cx},${cy - a / 2 - h} ${cx + w},${cy - a / 2} ${cx},${cy - a / 2 + h} ${cx - w},${cy - a / 2}`;
  const left = `${cx - w},${cy - a / 2} ${cx},${cy - a / 2 + h} ${cx},${cy + a / 2 + h} ${cx - w},${cy + a / 2}`;
  const right = `${cx},${cy - a / 2 + h} ${cx + w},${cy - a / 2} ${cx + w},${cy + a / 2} ${cx},${cy + a / 2 + h}`;
  return (
    <g filter={glow ? "url(#soft)" : undefined}>
      <polygon points={left} fill="#0a2a82" stroke="#7cc0ff" strokeOpacity={0.6} />
      <polygon points={right} fill="#103fb8" stroke="#7cc0ff" strokeOpacity={0.6} />
      <polygon points={top} fill="#3b86ff" stroke="#c9e4ff" strokeOpacity={0.8} />
    </g>
  );
}

export function HeroArt() {
  const orbit = (rx: number) => `M ${600 - rx} 395 a ${rx} ${rx / 2} 0 1 0 ${2 * rx} 0 a ${rx} ${rx / 2} 0 1 0 ${-2 * rx} 0`;
  return (
    <svg className="hero-svg" viewBox="0 0 1400 760" role="img" aria-label="A deed token above a stack of vesting plates, linked to a lock and a buyer" preserveAspectRatio="xMaxYMid meet">
      <defs>
        <radialGradient id="halo" cx="50%" cy="52%" r="55%">
          <stop offset="0" stopColor="#2f7bff" stopOpacity="0.55" />
          <stop offset="0.45" stopColor="#0f3fd0" stopOpacity="0.25" />
          <stop offset="1" stopColor="#031146" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="top-top" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1f5bff" stopOpacity="0.95" />
          <stop offset="1" stopColor="#0a2fa8" stopOpacity="0.95" />
        </linearGradient>
        <linearGradient id="top-mid" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#123fc4" stopOpacity="0.85" />
          <stop offset="1" stopColor="#0a2487" stopOpacity="0.85" />
        </linearGradient>
        <linearGradient id="top-low" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#0b2b94" stopOpacity="0.8" />
          <stop offset="1" stopColor="#061a63" stopOpacity="0.8" />
        </linearGradient>
        {(["top", "mid", "low"] as const).map((k) => (
          <g key={k}>
            <linearGradient id={`side-l-${k}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#0b2a8d" />
              <stop offset="1" stopColor="#051650" />
            </linearGradient>
            <linearGradient id={`side-r-${k}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#1246c9" />
              <stop offset="1" stopColor="#081f6e" />
            </linearGradient>
          </g>
        ))}
        <linearGradient id="ramp" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#8fe3ff" stopOpacity="0.8" />
          <stop offset="1" stopColor="#8fe3ff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="beam" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#bfe6ff" stopOpacity="0.9" />
          <stop offset="1" stopColor="#4aa3ff" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="coin" cx="35%" cy="30%" r="80%">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.35" stopColor="#8ec5ff" />
          <stop offset="1" stopColor="#1b56e6" />
        </radialGradient>
        <filter id="soft" x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="6" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <filter id="blur14" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="14" />
        </filter>
        <pattern id="dots" width="36" height="36" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1.4" fill="#8bbcff" fillOpacity="0.28" />
        </pattern>
      </defs>

      <mask id="fade">
        <radialGradient id="fadeg" cx="66%" cy="50%" r="55%">
          <stop offset="0" stopColor="#fff" />
          <stop offset="1" stopColor="#000" />
        </radialGradient>
        <rect width="1400" height="760" fill="url(#fadeg)" />
      </mask>
      <rect width="1400" height="760" fill="url(#halo)" transform="translate(330 0) scale(0.8 1)" />
      <rect width="1400" height="760" fill="url(#dots)" opacity="0.7" mask="url(#fade)" />
      <g transform="translate(380 -10) scale(0.88)">

      {/* orbit rings in the iso plane */}
      <g fill="none" stroke="#7fb8ff" strokeOpacity="0.28">
        <path d={orbit(520)} strokeDasharray="2 7" />
        <path d={orbit(400)} strokeOpacity="0.4" />
        <path d={orbit(300)} strokeDasharray="1 5" />
      </g>
      <circle r="5" fill="#bfe6ff" filter="url(#soft)">
        <animateMotion dur="26s" repeatCount="indefinite" path={orbit(520)} />
      </circle>
      <circle r="4" fill="#6fe3ff" filter="url(#soft)">
        <animateMotion dur="19s" repeatCount="indefinite" path={orbit(400)} keyPoints="1;0" keyTimes="0;1" calcMode="linear" />
      </circle>
      <circle r="3.5" fill="#ffffff" filter="url(#soft)">
        <animateMotion dur="14s" repeatCount="indefinite" path={orbit(300)} />
      </circle>

      {/* link lines to the lock and the buyer */}
      <g fill="none" strokeLinecap="round">
        <path d="M 985 590 L 900 545 L 820 515" stroke="#8fe3ff" strokeOpacity="0.6" strokeDasharray="4 8" className="flow" />
        <path d="M 950 245 L 840 300 L 760 262" stroke="#8fe3ff" strokeOpacity="0.6" strokeDasharray="4 8" className="flow" />
      </g>

      {/* shadow under the stack */}
      <ellipse cx="600" cy="640" rx="330" ry="90" fill="#020a35" opacity="0.7" filter="url(#blur14)" />

      <Slab cx={600} cy={500} s={140} t={22} tone="low" />
      <Slab cx={600} cy={440} s={140} t={22} tone="mid">
        <g stroke="#8bbcff" strokeOpacity="0.28" strokeWidth="1">
          {[-105, -70, -35, 0, 35, 70, 105].map((v) => (
            <g key={v}>
              <line x1={v} y1={-140} x2={v} y2={140} />
              <line x1={-140} y1={v} x2={140} y2={v} />
            </g>
          ))}
        </g>
      </Slab>
      <Slab cx={600} cy={380} s={140} t={22} tone="top">
        <path d="M -110 85 H -50 L 50 -65 H 110 V 85 Z" fill="url(#ramp)" opacity="0.55" />
        <path d="M -110 85 H -50 L 50 -65 H 110" fill="none" stroke="#bfefff" strokeWidth="4" strokeLinejoin="round" strokeLinecap="round" filter="url(#soft)" />
        <g fontFamily="JetBrains Mono, monospace" fontSize="11" fill="#cfe8ff" fillOpacity="0.9">
          <text x={-118} y={112}>START</text>
          <text x={72} y={-86}>END</text>
          <text x={-118} y={-110} fontSize="13" fill="#ffffff">DEED</text>
        </g>
        <circle cx="0" cy="10" r="8" fill="#ffffff" filter="url(#soft)">
          <animate attributeName="r" values="7;10;7" dur="3s" repeatCount="indefinite" />
        </circle>
      </Slab>

      {/* deed token above the stack */}
      <g className="floaty">
        <rect x="596" y="186" width="8" height="150" fill="url(#beam)" opacity="0.6" />
        <ellipse cx="600" cy="200" rx="86" ry="30" fill="#4aa3ff" opacity="0.35" filter="url(#blur14)" />
        <circle cx="600" cy="170" r="66" fill="url(#coin)" stroke="#e7f3ff" strokeOpacity="0.9" strokeWidth="2" filter="url(#soft)" />
        <circle cx="600" cy="170" r="50" fill="none" stroke="#0a2f9c" strokeOpacity="0.5" strokeWidth="2" strokeDasharray="3 5" />
        <path d="M 574 146 V 178 a 26 26 0 0 0 52 0 V 146" fill="none" stroke="#0a2a8a" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
      </g>

      <Cube cx={1030} cy={600} a={72} glow />
      <Cube cx={970} cy={240} a={66} glow />
      <g fontFamily="JetBrains Mono, monospace" fontSize="13" fill="#cfe8ff" fillOpacity="0.85" letterSpacing="2">
        <text x="996" y="682">LOCK</text>
        <text x="928" y="318">BUYER</text>
      </g>
      </g>
    </svg>
  );
}

export function Logo({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id="lg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7fd0ff" />
          <stop offset="1" stopColor="#2f6bff" />
        </linearGradient>
      </defs>
      <polygon points="16,2 29,9 29,23 16,30 3,23 3,9" fill="url(#lg)" />
      <path d="M11 10 V17 a5 5 0 0 0 10 0 V10" fill="none" stroke="#041659" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
