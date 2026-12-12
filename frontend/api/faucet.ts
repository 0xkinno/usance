import { KoiosProvider, MeshWallet, TxBuilder, output } from "@meshsdk/core";

// Sends a small amount of preprod test ADA to a burner wallet from a funded demo wallet.
// The mnemonic is a server side environment variable and never leaves this function.
const AMOUNT = 100_000_000n;
// The demo token grant: the policy is the project key's native script, tWAGE in hex.
const WAGE = { unit: "3aaeae504980ca1309b4038d76eb9fe7f8b1b224be4641024ec2c5aa7457414745", amount: 5000n };
const seen = new Map<string, number>();
const WINDOW_MS = 6 * 60 * 60 * 1000;

const byIp = new Map<string, number[]>();
const IP_LIMIT = 3;

type Req = { method?: string; body?: unknown; headers?: Record<string, string | string[] | undefined> };
type Res = { status: (c: number) => Res; json: (b: unknown) => void };

export default async function handler(req: Req, res: Res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST." });
  const address = (req.body as { address?: string } | undefined)?.address;
  if (typeof address !== "string" || !/^addr_test1[0-9a-z]{50,110}$/.test(address)) {
    return res.status(400).json({ error: "Send a preprod address that starts with addr_test1." });
  }
  // Best effort per client limit on top of the per address one: three grants per six hours.
  const fwd = req.headers?.["x-forwarded-for"];
  const ip = (Array.isArray(fwd) ? fwd[0] : fwd)?.split(",")[0]?.trim() ?? "unknown";
  const recent = (byIp.get(ip) ?? []).filter((t) => Date.now() - t < WINDOW_MS);
  if (recent.length >= IP_LIMIT) return res.status(429).json({ error: "This connection has asked for test ADA too often. Try again later or use the public faucet." });
  byIp.set(ip, [...recent, Date.now()]);
  const words = process.env.FAUCET_MNEMONIC;
  if (!words) return res.status(503).json({ error: "The faucet is not configured." });
  const last = seen.get(address);
  if (last !== undefined && Date.now() - last < WINDOW_MS) {
    return res.status(429).json({ error: "This address already received test ADA recently." });
  }
  try {
    const provider = new KoiosProvider("preprod");
    const wallet = new MeshWallet({
      networkId: 0,
      fetcher: provider,
      submitter: provider,
      key: { type: "mnemonic", words: words.trim().split(/\s+/) },
    });
    await wallet.init();
    const builder = new TxBuilder({ network: "preprod", provider });
    const built = await builder.build([output({ address, value: { lovelace: AMOUNT, [WAGE.unit]: WAGE.amount } })], { payer: wallet });
    await built.sign();
    await built.submit();
    seen.set(address, Date.now());
    return res.status(200).json({ tx: built.txHash });
  } catch (e) {
    return res.status(502).json({ error: `The faucet could not send: ${(e as Error).message.slice(0, 160)}` });
  }
}
