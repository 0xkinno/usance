import { relay } from "../../relay/relay.js";

type Req = { method?: string; query: Record<string, string | string[]>; body?: unknown; headers: Record<string, string | undefined> };
type Res = { status: (c: number) => Res; setHeader: (k: string, v: string) => void; send: (b: unknown) => void };

export default async function handler(req: Req, res: Res) {
  const parts = req.query.path;
  const path = Array.isArray(parts) ? parts.join("/") : (parts ?? "");
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(req.query)) if (k !== "path") for (const x of Array.isArray(v) ? v : [v]) q.append(k, x);
  const body = req.body === undefined ? undefined : typeof req.body === "string" || req.body instanceof Uint8Array ? (req.body as string | Uint8Array) : JSON.stringify(req.body);
  const out = await relay(process.env, req.method ?? "GET", path, q.toString(), body, req.headers["content-type"]);
  res.setHeader("content-type", out.type);
  res.setHeader("cache-control", "no-store");
  res.status(out.status).send(typeof out.body === "string" ? out.body : Buffer.from(out.body));
}
