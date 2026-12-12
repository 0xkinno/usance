import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Usance } from "usance-lib";

import {
  burnerWords,
  forgetBurner,
  initProvider,
  loadDeployment,
  openBrowserSession,
  openSession,
  installedWallets,
  type InstalledWallet,
  readStatus,
  type Status,
  readOnly,
  type Deployment,
  type Session,
} from "./chain";

type AppState = {
  loading: boolean;
  deployment: Deployment | null;
  /** Read-only access to the chain, always present once a deployment is loaded. */
  reader: Usance | null;
  /** The burner wallet session, if the visitor has made one. */
  session: Session | null;
  error: string | null;
  /** What /api/status measured about the chain reads, refreshed every 30 seconds. */
  status: Status | null;
  createBurner: () => Promise<void>;
  dropBurner: () => void;
  /** CIP-30 wallets found in this browser. */
  wallets: InstalledWallet[];
  connectWallet: (id: string) => Promise<boolean>;
  /** Forget the connected wallet (a burner stays in storage until it is dropped). */
  disconnect: () => void;
  walletError: string | null;
  /** Bumped after every confirmed transaction so pages refetch. */
  tick: number;
  bump: () => void;
};

const Ctx = createContext<AppState | null>(null);

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp outside provider");
  return v;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [deployment, setDeployment] = useState<Deployment | null>(null);
  const [reader, setReader] = useState<Usance | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [status, setStatus] = useState<Status | null>(null);
  const [wallets, setWallets] = useState<InstalledWallet[]>([]);
  const [walletError, setWalletError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        setStatus(await initProvider());
        const d = await loadDeployment();
        setDeployment(d);
        if (d) {
          setReader(await readOnly(d));
          setWallets(installedWallets());
          const chosen = localStorage.getItem("usance.wallet");
          const found = chosen ? installedWallets().find((w) => w.id === chosen) : undefined;
          if (found) {
            try {
              setSession(await openBrowserSession(d, found.id, found.name));
            } catch {
              localStorage.removeItem("usance.wallet");
            }
          }
          const words = burnerWords(false);
          if (words && !found) setSession(await openSession(d, words));
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    const t = setInterval(() => void readStatus().then((x) => x && setStatus(x)), 30_000);
    return () => clearInterval(t);
  }, []);

  const createBurner = useCallback(async () => {
    if (!deployment) return;
    const words = burnerWords(true)!;
    setSession(await openSession(deployment, words));
  }, [deployment]);

  const connectWallet = useCallback(
    async (id: string) => {
      if (!deployment) return false;
      setWalletError(null);
      try {
        const w = installedWallets().find((x) => x.id === id);
        setSession(await openBrowserSession(deployment, id, w?.name ?? id));
        localStorage.setItem("usance.wallet", id);
        return true;
      } catch (e) {
        setWalletError(e instanceof Error ? e.message : "The wallet did not connect.");
        return false;
      }
    },
    [deployment],
  );

  const disconnect = useCallback(() => {
    localStorage.removeItem("usance.wallet");
    setWalletError(null);
    setSession(null);
  }, []);

  const dropBurner = useCallback(() => {
    forgetBurner();
    setSession(null);
  }, []);

  const value = useMemo<AppState>(
    () => ({
      loading,
      deployment,
      reader,
      session,
      error,
      status,
      createBurner,
      dropBurner,
      wallets,
      connectWallet,
      disconnect,
      walletError,
      tick,
      bump: () => setTick((t) => t + 1),
    }),
    [loading, deployment, reader, session, error, status, createBurner, dropBurner, wallets, connectWallet, disconnect, walletError, tick],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
