// The chain relay. The browser never holds a provider key: it talks to this site, and this
// code forwards to the provider the runner configured. The same code serves `vite dev`
// (through a middleware) and Vercel (through the functions in /api).
//
// Backends, in order of preference:
//   1. DEMETER_BLOCKFROST_URL  a Blockfrost compatible Demeter URL (it includes the key)
//   2. BLOCKFROST_PROJECT_ID   a blockfrost.io preprod project id
//   3. none: the app reads public Koios through its own /koios path
// A configured backend is only used when it answers; /api/status reports which one did.

export type Env = Record<string, string | undefined>;
export type Backend = { kind: "demeter" | "blockfrost"; base: string; headers: Record<string, string> };
export type Reply = { status: number; type: string; body: Uint8Array | string };

const trim = (s: string | undefined) => (s ?? "").trim().replace(/\/$/, "");

export function backendOf(env: Env): Backend | null {
  const demeter = trim(env.DEMETER_BLOCKFROST_URL);
  if (demeter) {
    const headers: Record<string, string> = {};
    if (env.DEMETER_API_KEY) headers["dmtr-api-key"] = env.DEMETER_API_KEY.trim();
    return { kind: "demeter", base: /\/api\/v0$/.test(demeter) ? demeter : `${demeter}/api/v0`, headers };
  }
  const id = (env.BLOCKFROST_PROJECT_ID ?? "").trim();
  if (id) return { kind: "blockfrost", base: "https://cardano-preprod.blockfrost.io/api/v0", headers: { project_id: id } };
  return null;
}

const json = (status: number, v: unknown): Reply => ({ status, type: "application/json", body: JSON.stringify(v) });

/** Forward one request to the configured backend. */
export async function relay(env: Env, method: string, path: string, query: string, body: Uint8Array | string | undefined, contentType?: string): Promise<Reply> {
  const b = backendOf(env);
  if (!b) return json(404, { error: "No Blockfrost compatible backend is configured." });
  const clean = path.replace(/^\/+/, "");
  if (/(^|\/)\.\.(\/|$)/.test(clean)) return json(400, { error: "Bad path." });
  try {
    const res = await fetch(`${b.base}/${clean}${query ? `?${query}` : ""}`, {
      method,
      headers: { ...b.headers, ...(contentType ? { "content-type": contentType } : {}) },
      ...(method === "GET" || method === "HEAD" || body === undefined ? {} : { body: body as BodyInit }),
      signal: AbortSignal.timeout(25_000),
    });
    return { status: res.status, type: res.headers.get("content-type") ?? "application/json", body: new Uint8Array(await res.arrayBuffer()) };
  } catch (e) {
    return json(502, { error: `The provider did not answer: ${(e as Error).message.slice(0, 120)}` });
  }
}

export type Status = {
  backend: "demeter" | "blockfrost" | "koios";
  configured: "demeter" | "blockfrost" | "none";
  ok: boolean;
  latestSlot: number | null;
  latestBlockTime: number | null;
  ageSeconds: number | null;
  settingsFound: boolean | null;
  marketReadable: boolean | null;
  checkedAt: string;
  note?: string;
};

const KOIOS = "https://preprod.koios.rest/api/v1";

async function get(url: string, headers: Record<string, string> = {}, init: RequestInit = {}) {
  const res = await fetch(url, { ...init, headers: { ...headers, ...(init.headers as Record<string, string> | undefined) }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json() as Promise<unknown>;
}

/** Measure the chain read path: which provider answers, how fresh its tip is, and whether the protocol's own state is readable. Nothing here is constant. */
export async function measure(env: Env, deployment: { marketAddress?: string; settingsPolicy?: string } | null): Promise<Status> {
  const b = backendOf(env);
  const now = Date.now();
  const out: Status = {
    backend: "koios",
    configured: b?.kind ?? "none",
    ok: false,
    latestSlot: null,
    latestBlockTime: null,
    ageSeconds: null,
    settingsFound: null,
    marketReadable: null,
    checkedAt: new Date(now).toISOString(),
  };
  if (b) {
    try {
      const block = (await get(`${b.base}/blocks/latest`, b.headers)) as { slot: number; time: number };
      out.backend = b.kind;
      out.ok = true;
      out.latestSlot = block.slot;
      out.latestBlockTime = block.time * 1000;
      if (deployment?.marketAddress) {
        out.marketReadable = await get(`${b.base}/addresses/${deployment.marketAddress}/utxos?count=1`, b.headers).then(() => true, (e) => String(e.message) === "404");
      }
      if (deployment?.settingsPolicy) {
        const assets = (await get(`${b.base}/assets/policy/${deployment.settingsPolicy}?count=1`, b.headers).catch(() => [])) as unknown[];
        out.settingsFound = Array.isArray(assets) && assets.length > 0;
      }
    } catch (e) {
      out.note = `${b.kind} did not answer (${(e as Error).message}); the app reads Koios instead.`;
    }
  }
  if (out.backend === "koios") {
    try {
      const tip = (await get(`${KOIOS}/tip`)) as { abs_slot: number; block_time: number }[];
      out.ok = true;
      out.latestSlot = tip[0]!.abs_slot;
      out.latestBlockTime = tip[0]!.block_time * 1000;
      const post = (path: string, payload: unknown) => get(`${KOIOS}/${path}`, { "content-type": "application/json" }, { method: "POST", body: JSON.stringify(payload) });
      if (deployment?.marketAddress) {
        out.marketReadable = await post("address_info", { _addresses: [deployment.marketAddress] }).then((r) => Array.isArray(r), () => false);
      }
      if (deployment?.settingsPolicy) {
        const r = (await get(`${KOIOS}/policy_asset_list?_asset_policy=${deployment.settingsPolicy}`).catch(() => [])) as unknown[];
        out.settingsFound = Array.isArray(r) && r.length > 0;
      }
    } catch (e) {
      out.note = `Koios did not answer (${(e as Error).message}).`;
    }
  }
  if (out.latestBlockTime !== null) out.ageSeconds = Math.max(0, Math.round((now - out.latestBlockTime) / 1000));
  return out;
}
