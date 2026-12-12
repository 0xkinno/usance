import { useEffect, useState } from "react";

import { AppProvider, useApp } from "./state";
import { Board, DeedPage, How, Issue, Landing, Mine, Proof, Start } from "./pages";
import { short } from "./chain";
import { Logo } from "./hero";

function useRoute(): string[] {
  const read = () => location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  const [parts, setParts] = useState(read);
  useEffect(() => {
    const on = () => setParts(read());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return parts;
}

function Nav({ here }: { here: string }) {
  const { session } = useApp();
  const link = (to: string, label: string) => (
    <a href={`#/${to}`} aria-current={here === to ? "page" : undefined}>
      {label}
    </a>
  );
  return (
    <header className="nav-bar"><div className="nav">
      <a className="brand" href="#/">
        <Logo />
        Usance
      </a>
      <nav aria-label="Main">
        {link("board", "Board")}
        {link("issue", "Issue")}
        {link("mine", "My deeds")}
        {link("proof", "Proof")}
        {link("how", "How it works")}
      </nav>
      <a className="wallet" href="#/start">
        {session ? <span className="mono">{short(session.address, 6)}</span> : "Get started"}
      </a>
    </div></header>
  );
}

function Shell() {
  const parts = useRoute();
  const [head, arg] = parts;
  const { loading, deployment, error, status } = useApp();
  let page;
  switch (head) {
    case "board":
      page = <Board />;
      break;
    case "deed":
      page = <DeedPage name={arg ?? ""} />;
      break;
    case "issue":
      page = <Issue />;
      break;
    case "mine":
      page = <Mine />;
      break;
    case "start":
      page = <Start />;
      break;
    case "proof":
      page = <Proof />;
      break;
    case "how":
      page = <How />;
      break;
    default:
      page = <Landing />;
  }
  return (
    <>
      <Nav here={head ?? ""} />
      <main id="main">
        {error && <p className="notice warn">{error}</p>}
        {!loading && !deployment && head && head !== "how" && head !== "proof" && (
          <p className="notice">
            The protocol is not deployed on this network yet, so there is nothing to read. The pages that need the chain will fill in once the deployment record is published.
          </p>
        )}
        {page}
      </main>
      <footer className="foot">
        <span>Usance on Cardano preprod. Unaudited, built for the Cardano DevX Hackathon.</span>
        {status?.ok && (
          <span className="mono" data-testid="chain-status">
            Chain reads: {status.backend === "demeter" ? "Demeter" : status.backend === "blockfrost" ? "Blockfrost" : "Koios"} (preprod)
            {status.ageSeconds !== null && ` · block ${status.ageSeconds}s old`}
          </span>
        )}
        <a href="https://github.com/0xkinno/usance">Source</a>
      </footer>
    </>
  );
}

function useGlow() {
  useEffect(() => {
    const on = (e: PointerEvent) => {
      const el = (e.target as HTMLElement | null)?.closest<HTMLElement>(".card, .steps article");
      if (!el) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty("--mx", `${e.clientX - r.left}px`);
      el.style.setProperty("--my", `${e.clientY - r.top}px`);
    };
    window.addEventListener("pointermove", on);
    return () => window.removeEventListener("pointermove", on);
  }, []);
}

export function App() {
  useGlow();
  return (
    <AppProvider>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <Shell />
    </AppProvider>
  );
}
