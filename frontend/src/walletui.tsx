import { useEffect, useRef, useState } from "react";

import { ada, getProvider, short } from "./chain";
import { useApp } from "./state";

// The navbar wallet: connect a CIP-30 wallet or use a throwaway key in this browser.

export function WalletMenu() {
  const { session, wallets, connectWallet, createBurner, disconnect, walletError, deployment, tick } = useApp();
  const [open, setOpen] = useState(false);
  const [balance, setBalance] = useState<bigint | null>(null);
  const [copied, setCopied] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!session) return setBalance(null);
    let alive = true;
    const read = () =>
      getProvider()
        .fetchAddressUTxOs(session.address)
        .then((u) => {
          if (alive) setBalance(u.reduce((s, x) => s + BigInt(x.output.amount.find((a) => a.unit === "lovelace")?.quantity ?? "0"), 0n));
        })
        .catch(() => undefined);
    void read();
    const t = setInterval(read, 20_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [session, tick]);

  useEffect(() => {
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, []);

  return (
    <div className="wallet-box" ref={box}>
      {session ? (
        <button className="wallet-cap" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} data-testid="wallet-cap">
          <span className="dot" />
          <span className="mono">{short(session.address, 4)}</span>
          <b>{balance === null ? "…" : `${ada(balance)} ADA`}</b>
          <i className="net">Preprod</i>
        </button>
      ) : (
        <button className="wallet-cap idle" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} data-testid="wallet-connect">
          Connect wallet
        </button>
      )}
      {open && (
        <div className="wallet-pop" role="menu">
          {session ? (
            <>
              <p className="quiet">{session.label}</p>
              <p className="mono wrap small">{session.address}</p>
              <div className="row">
                <button
                  className="btn"
                  onClick={() => {
                    void navigator.clipboard?.writeText(session.address);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                  }}
                >
                  {copied ? "Copied" : "Copy address"}
                </button>
                <a className="btn" href="#/start" onClick={() => setOpen(false)}>
                  Funds
                </a>
                <button
                  className="btn power"
                  aria-label="Disconnect"
                  title="Disconnect"
                  onClick={() => {
                    disconnect();
                    setOpen(false);
                  }}
                >
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                    <path d="M12 3v9" />
                    <path d="M6.4 6.6a8 8 0 1 0 11.2 0" />
                  </svg>
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="quiet">Choose a wallet. Usance works on Preprod only.</p>
              {wallets.length === 0 && <p className="quiet small">No wallet extension found in this browser.</p>}
              {wallets.map((w) => (
                <button
                  key={w.id}
                  className="wallet-opt"
                  onClick={async () => {
                    await connectWallet(w.id);
                    setOpen(false);
                  }}
                >
                  <img src={w.icon} alt="" width="22" height="22" />
                  {w.name}
                </button>
              ))}
              <button
                className="wallet-opt"
                disabled={!deployment}
                onClick={async () => {
                  await createBurner();
                  setOpen(false);
                }}
              >
                <span className="dot" /> Test wallet in this browser
              </button>
            </>
          )}
          {walletError && (
            <p className="warn" role="alert">
              {walletError}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
