import { Buffer } from "buffer";

// Imported first by main.tsx, so these exist before any Cardano library evaluates.
const g = globalThis as unknown as Record<string, unknown>;
g.Buffer = Buffer;
g.process = g.process ?? { env: {}, browser: true, version: "", versions: {}, nextTick: (f: () => void) => setTimeout(f, 0) };
