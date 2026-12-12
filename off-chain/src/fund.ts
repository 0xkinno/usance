import { output, TxBuilder } from "@meshsdk/core";

import { createWalletFromEnv, loadEnv, resolveNetwork, waitForTx } from "./node.js";

// `fund <address> <ada> [<address> <ada> ...]`: wallet A pays each address in one
// transaction. Used once to split the faucet funds between the demo wallets.
export async function fund(args: string[]): Promise<void> {
  if (args.length === 0 || args.length % 2 !== 0) throw new Error("usage: fund <address> <ada> [<address> <ada> ...]");
  const env = loadEnv(undefined, "A");
  if (!env.ok) throw new Error("MNEMONIC must be set in .env.local");
  const A = await createWalletFromEnv(env.env);
  const network = await resolveNetwork(env.env, A.provider);
  const builder = new TxBuilder({ network, provider: A.provider });
  const parts = [];
  for (let i = 0; i < args.length; i += 2) {
    parts.push(output({ address: args[i]!, value: { lovelace: BigInt(Math.round(Number(args[i + 1]) * 1_000_000)) } }));
  }
  const built = await builder.build(parts, { payer: A.wallet });
  await built.sign();
  await built.submit();
  const addr = await A.wallet.getChangeAddress();
  await waitForTx(A.provider, built.txHash, addr, 300_000);
  console.log(`funded: ${built.txHash}`);
}
