import {
  chainTime,
  deserializeAddress,
  BlockfrostProvider,
  BrowserWallet,
  KoiosProvider,
  MeshWallet,
  Usance,
  type SettingsDeployment,
} from "usance-lib";

// Everything the app knows about the chain comes through here: one provider that talks
// to Koios through this site's own /koios path (Koios sends no CORS headers), the
// public deployment record, and the wallet.

export type Deployment = SettingsDeployment & {
  network: string;
  deedHash?: string;
  marketHash?: string;
  marketAddress?: string;
  settingsPolicy?: string;
  txs?: Record<string, string>;
};

export const EXPLORER = "https://preprod.cexplorer.io";
export const txUrl = (hash: string) => `${EXPLORER}/tx/${hash}`;
export const addrUrl = (a: string) => `${EXPLORER}/address/${a}`;

type Provider = KoiosProvider | BlockfrostProvider;
let provider: Provider | null = null;

export type Status = {
  backend: "demeter" | "blockfrost" | "koios";
  configured: string;
  ok: boolean;
  latestSlot: number | null;
  latestBlockTime: number | null;
  ageSeconds: number | null;
  settingsFound: boolean | null;
  marketReadable: boolean | null;
  checkedAt: string;
  note?: string;
};

/** What this site measured about its own chain reads just now. */
export async function readStatus(): Promise<Status | null> {
  try {
    const res = await fetch("/api/status", { cache: "no-store" });
    return res.ok ? ((await res.json()) as Status) : null;
  } catch {
    return null;
  }
}

/** Choose the provider once: the relay when it reports a working Blockfrost compatible backend, else Koios. */
export async function initProvider(): Promise<Status | null> {
  const status = await readStatus();
  if (status && status.backend !== "koios" && status.ok) {
    provider = new BlockfrostProvider(`${location.origin}/api/chain`);
  }
  return status;
}

export function getProvider(): Provider {
  if (provider) return provider;
  const p = new (KoiosProvider as unknown as new (u: string, k: string) => KoiosProvider)(`${location.origin}/koios`, "") as unknown as {
    _axiosInstance: { defaults: { headers: Record<string, unknown> } };
    _network: string;
  };
  // The constructor sets `Authorization: Bearer ` for a custom URL; Koios needs none.
  delete (p._axiosInstance.defaults.headers as Record<string, unknown>).Authorization;
  p._network = "preprod";
  provider = p as unknown as KoiosProvider;
  return provider;
}

export async function loadDeployment(): Promise<Deployment | null> {
  try {
    const res = await fetch("/data/preprod.json", { cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()) as Deployment;
  } catch {
    return null;
  }
}

const KEY = "usance.burner.v1";

/** The burner wallet: a mnemonic kept in this browser only. */
export function burnerWords(create = false): string[] | null {
  const saved = localStorage.getItem(KEY);
  if (saved) return saved.split(" ");
  if (!create) return null;
  const brewed = MeshWallet.brew();
  const words = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
  localStorage.setItem(KEY, words.join(" "));
  return words;
}

export function forgetBurner(): void {
  localStorage.removeItem(KEY);
}

export async function openWallet(words: string[]) {
  const p = getProvider();
  const wallet = new MeshWallet({
    networkId: 0,
    fetcher: p,
    submitter: p,
    key: { type: "mnemonic", words },
  });
  await wallet.init();
  return wallet;
}

export type Session = {
  usance: Usance;
  /** "burner" is the throwaway key in this browser; "cip30" is a wallet extension. */
  kind: "burner" | "cip30";
  label: string;
  wallet: Usance["wallet"];
  address: string;
  keyHash: string;
  deployment: Deployment;
};

export async function openSession(deployment: Deployment, words: string[]): Promise<Session> {
  const p = getProvider();
  const wallet = await openWallet(words);
  const address = await wallet.getChangeAddress();
  const usance = new Usance({ provider: p, network: "preprod", wallet, deployment });
  const keyHash = deserializeAddress(address).pubKeyHash;
  return { usance, kind: "burner", label: "Test wallet in this browser", wallet, address, keyHash, deployment };
}

export type InstalledWallet = { id: string; name: string; icon: string };

/** CIP-30 wallets the browser has injected under window.cardano. */
export function installedWallets(): InstalledWallet[] {
  try {
    return BrowserWallet.getInstalledWallets().map((w) => ({ id: w.id, name: w.name, icon: w.icon }));
  } catch {
    return [];
  }
}

export class WrongNetwork extends Error {}

/** Connect a CIP-30 wallet. Refuses anything that is not preprod before any transaction is built. */
export async function openBrowserSession(deployment: Deployment, id: string, label: string): Promise<Session> {
  const wallet = await BrowserWallet.enable(id);
  if ((await wallet.getNetworkId()) !== 0) {
    throw new WrongNetwork("Switch your wallet to Preprod. This wallet is on a different network.");
  }
  const address = await wallet.getChangeAddress();
  const usance = new Usance({ provider: getProvider(), network: "preprod", wallet, deployment });
  const keyHash = deserializeAddress(address).pubKeyHash;
  return { usance, kind: "cip30", label, wallet, address, keyHash, deployment };
}

/** A read-only Usance for visitors with no wallet: a fresh throwaway key, never funded. */
export async function readOnly(deployment: Deployment): Promise<Usance> {
  const words = readOnlyWords();
  return (await openSession(deployment, words)).usance;
}

function readOnlyWords(): string[] {
  const saved = sessionStorage.getItem("usance.readonly");
  if (saved) return saved.split(" ");
  const brewed = MeshWallet.brew();
  const words = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
  sessionStorage.setItem("usance.readonly", words.join(" "));
  return words;
}

export { chainTime };

export const ada = (lovelace: bigint | number): string =>
  (Number(lovelace) / 1e6).toLocaleString("en-US", { maximumFractionDigits: 2 });

export const short = (s: string, n = 8): string => (s.length > n * 2 + 1 ? `${s.slice(0, n)}…${s.slice(-n)}` : s);

export function when(ms: number): string {
  return new Date(ms).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
}

export function span(ms: number): string {
  const abs = Math.abs(ms);
  const m = Math.round(abs / 60000);
  if (m < 90) return `${m} min`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h`;
  return `${Math.round(h / 24)} days`;
}
