import { measure } from "../relay/relay.js";

type Req = { headers: Record<string, string | undefined> };
type Res = { status: (c: number) => Res; setHeader: (k: string, v: string) => void; json: (b: unknown) => void };

export default async function handler(req: Req, res: Res) {
  const host = req.headers["x-forwarded-host"] ?? req.headers.host;
  let deployment = null;
  try {
    const r = await fetch(`https://${host}/data/preprod.json`, { signal: AbortSignal.timeout(5000) });
    if (r.ok) deployment = await r.json();
  } catch {
    /* the deployment record is optional for a status reading */
  }
  res.setHeader("cache-control", "no-store");
  res.status(200).json(await measure(process.env, deployment));
}
