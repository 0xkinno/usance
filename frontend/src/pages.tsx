import { HeroArt } from "./hero";
import { assetOf, discount, qty, StreamCounter, useChainClock, useDemo, VestChart, type Asset } from "./deedui";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Serialization, type BuiltTx } from "usance-lib";
import { feeOf, type DeedLock, type ListedDeed } from "usance-lib";

import { ada, addrUrl, chainTime, getProvider, short, span, txUrl, when } from "./chain";
import { useApp } from "./state";

// ---------------------------------------------------------------- shared

type Preview = { title: string; leaves: string[]; arrives: string[]; rule: string };
type Step = { phase: "idle" | "building" | "review" | "signing" | "submitted" | "done" | "error"; tx?: string; error?: string; review?: Preview & { fee: bigint } };

const feeOfBuilt = (built: BuiltTx): bigint => Serialization.Transaction.fromCbor(built.tx as never).body().fee();

/** Build, show what the transaction does, sign and submit it, and say what is happening at each step. */
function useAction() {
  const { bump } = useApp();
  const [step, setStep] = useState<Step>({ phase: "idle" });
  const held = useRef<BuiltTx | null>(null);

  const send = useCallback(
    async (built: BuiltTx) => {
      try {
        setStep({ phase: "signing" });
        await built.sign();
        await built.submit();
        setStep({ phase: "submitted", tx: built.txHash });
        const p = getProvider();
        for (let i = 0; i < 60; i++) {
          try {
            if ((await p.fetchUTxOs(built.txHash)).length > 0) break;
          } catch {
            /* not indexed yet */
          }
          await new Promise((r) => setTimeout(r, 3000));
        }
        setStep({ phase: "done", tx: built.txHash });
        bump();
      } catch (e) {
        setStep({ phase: "error", error: e instanceof Error ? e.message : String(e) });
      }
    },
    [bump],
  );

  const run = useCallback(
    async (build: () => Promise<BuiltTx>, preview?: Preview) => {
      try {
        setStep({ phase: "building" });
        const built = await build();
        if (!preview) return await send(built);
        held.current = built;
        setStep({ phase: "review", review: { ...preview, fee: feeOfBuilt(built) } });
      } catch (e) {
        setStep({ phase: "error", error: e instanceof Error ? e.message : String(e) });
      }
    },
    [send],
  );
  const confirm = useCallback(() => {
    const b = held.current;
    held.current = null;
    if (b) void send(b);
  }, [send]);
  const cancel = useCallback(() => {
    held.current = null;
    setStep({ phase: "idle" });
  }, []);
  return { step, run, confirm, cancel };
}

function StepNote({ step, confirm, cancel }: { step: Step; confirm?: () => void; cancel?: () => void }) {
  if (step.phase === "idle") return null;
  if (step.phase === "review" && step.review) {
    const r = step.review;
    return (
      <section className="card review" aria-label="Review before signing">
        <h3>{r.title}</h3>
        <div className="review-cols">
          <div>
            <h4>Leaves your wallet</h4>
            <ul>
              {r.leaves.map((l) => (
                <li key={l}>{l}</li>
              ))}
              <li>Network fee {ada(r.fee)} ADA</li>
            </ul>
          </div>
          <div>
            <h4>Arrives</h4>
            <ul>
              {r.arrives.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          </div>
        </div>
        <p className="quiet">Checked on chain by: {r.rule}. Both scripts already ran against this exact transaction on your machine.</p>
        <div className="row">
          <button className="btn primary" onClick={confirm}>
            Confirm and sign
          </button>
          <button className="btn" onClick={cancel}>
            Not now
          </button>
        </div>
      </section>
    );
  }
  const text: Record<Step["phase"], string> = {
    idle: "",
    building: "Building the transaction and running both scripts locally.",
    review: "",
    signing: "Signing with your wallet.",
    submitted: "Submitted. Waiting for the next block.",
    done: "Confirmed on preprod.",
    error: step.error ?? "Failed.",
  };
  return (
    <p className={`notice ${step.phase === "error" ? "warn" : ""}`} role="status">
      {text[step.phase]}{" "}
      {step.tx && (
        <a className="mono" href={txUrl(step.tx)} target="_blank" rel="noreferrer">
          {short(step.tx, 10)}
        </a>
      )}
    </p>
  );
}

function Money({ v }: { v: bigint | number }) {
  return <span className="mono">{ada(v)} ADA</span>;
}

function Loading() {
  return <p className="quiet">Reading the chain…</p>;
}

type Row = { listed: ListedDeed; lock: DeedLock | undefined };

function schedule(lock: DeedLock, now: number) {
  const d = lock.datum;
  const asset = assetOf(lock);
  const total = d.vesting[0]!.total;
  const span = BigInt(Math.max(1, d.endTime - d.startTime));
  const done = BigInt(Math.min(Math.max(now - d.startTime, 0), d.endTime - d.startTime));
  const vested = (total * done) / span;
  return { asset, total, vested, left: total - vested, pct: Number((done * 100n) / span), plan: { total, start: d.startTime, end: d.endTime } };
}

const day = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const titleOf = (lock: DeedLock) => `${qty(lock.datum.vesting[0]!.total, assetOf(lock))}, vesting to ${day(lock.datum.endTime)}`;

function Amt({ v, a }: { v: bigint | number; a: Asset }) {
  return <span className="mono">{qty(v, a)}</span>;
}

function CopyName({ name }: { name: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="copy mono"
      title="Copy the deed name"
      onClick={() => {
        void navigator.clipboard?.writeText(name);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {short(name, 12)} <span>{done ? "copied" : "copy"}</span>
    </button>
  );
}

function Bar({ pct }: { pct: number }) {
  return (
    <div className="bar" role="img" aria-label={`${pct} percent vested`}>
      <div style={{ width: `${pct}%` }} />
    </div>
  );
}

// ---------------------------------------------------------------- landing

export function Landing() {
  return (
    <>
      <section className="hero-wrap" aria-label="Usance">
        <HeroArt />
        <div className="hero">
          <p className="eyebrow">Cardano preprod · built on the Contracts Library</p>
          <h1>
            A vesting lock you can <em>sell</em>.
          </h1>
          <p className="story">
            Tomás is paid in tokens that vest for a year. His rent is due Friday. Usance lets him sell the claim today, and the buyer keeps receiving it on the same schedule.
          </p>
          <p className="lede">
            Today a vesting lock pays one named person, and only that person. Usance wraps the lock in a deed. Whoever holds the deed claims what has vested. Sell the deed and the buyer takes over the claim, on chain, with no one's permission.
          </p>
          <div className="cta">
            <a className="btn primary" href="#/board">
              See deeds for sale
            </a>
            <a className="btn" href="#/how">
              How it works
            </a>
          </div>
        </div>
        <div className="stats">
          <div>
            <b>1</b>
            <span>transaction to buy a claim</span>
          </div>
          <div>
            <b>9</b>
            <span>invariants written and tested</span>
          </div>
          <div>
            <b>13</b>
            <span>attacks refused by the scripts</span>
          </div>
          <div>
            <b>0</b>
            <span>parties you have to trust</span>
          </div>
        </div>
      </section>
      <section className="steps" aria-label="The deal in three steps">
        <article>
          <span className="num">01</span>
          <h3>Lock</h3>
          <p>Vest tokens or ADA on the library's linear schedule. The lock is bound to one deed name and cannot be claimed any other way.</p>
        </article>
        <article>
          <span className="num">02</span>
          <h3>Sell</h3>
          <p>List the deed at a price. A buyer pays the seller and the fee in one transaction, or nothing moves.</p>
        </article>
        <article>
          <span className="num">03</span>
          <h3>Claim</h3>
          <p>The new holder claims the vested part as it unlocks. The old holder can no longer touch it.</p>
        </article>
      </section>
      <section className="split">
        <div className="card panel">
          <h2>What the chain enforces</h2>
          <ul className="ticks">
            <li>One deed releases exactly one lock. Holding deed A never opens lock B.</li>
            <li>A sale pays the seller at least the price minus the fee, and the fee address at least the fee.</li>
            <li>Pausing blocks new deeds and sales. It never traps a deed or a claim.</li>
            <li>
              Every one of these rules has a refused transaction on preprod beside the one that passes. See the <a href="#/proof">proof page</a>.
            </li>
          </ul>
        </div>
        <div className="card panel risk-card">
          <h3>What a buyer should read</h3>
          <p className="lede small">
            The locker keeps the library's right to recover the unvested remainder after the recovery time. Every deed shows that time in amber. A deed with a recovery date close to its end is worth less than one with a long margin.
          </p>
          <a className="btn" href="#/how">
            Read the rules
          </a>
        </div>
      </section>
    </>
  );
}

// ---------------------------------------------------------------- board

export function Board() {
  const { reader, tick, session } = useApp();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!reader) return;
    let alive = true;
    (async () => {
      const listed = await reader.listings();
      const out: Row[] = [];
      for (const l of listed) out.push({ listed: l, lock: await reader.lockOf(l.listing.deed) });
      if (alive) {
        setRows(out);
        setNow(await chainTime(reader.provider));
      }
    })().catch(() => alive && setRows([]));
    return () => {
      alive = false;
    };
  }, [reader, tick]);

  return (
    <>
      <h1 className="page">Deeds for sale</h1>
      {rows === null ? (
        <Loading />
      ) : rows.length === 0 ? (
        <p className="quiet">Nothing is listed right now. Issue a deed and list it, or come back soon.</p>
      ) : (
        <div className="grid">
          {rows.map(({ listed, lock }) => (
            <DeedCard key={listed.utxo.input.txHash + listed.utxo.input.outputIndex} listed={listed} lock={lock} now={now} canBuy={!!session} />
          ))}
        </div>
      )}
    </>
  );
}

function DeedCard({ listed, lock, now, canBuy }: { listed: ListedDeed; lock?: DeedLock; now: number; canBuy: boolean }) {
  const s = lock ? schedule(lock, now) : null;
  const demo = useDemo();
  const disc = s ? discount(listed.listing.price, s.total, s.asset, demo) : null;
  return (
    <article className="card deed">
      <header>
        <a className="deed-title" href={`#/deed/${listed.listing.deed}`}>
          {lock ? titleOf(lock) : short(listed.listing.deed, 8)}
        </a>
      </header>
      <p className="ask">
        <Money v={listed.listing.price} />
        {disc && <span className="chip">{disc.pct}% below reference</span>}
      </p>
      {lock && s ? (
        <>
          <Bar pct={s.pct} />
          <dl>
            <div>
              <dt>Still to vest</dt>
              <dd>
                <Amt v={s.left} a={s.asset} />
              </dd>
            </div>
            {disc && (
              <div>
                <dt>Price per token</dt>
                <dd className="mono">{disc.perToken.toFixed(6)} ADA</dd>
              </div>
            )}
            <div className="risk">
              <dt>Locker may recover after</dt>
              <dd>
                {when(lock.datum.recoveryTime)} ({span(lock.datum.recoveryTime - now)} from now)
              </dd>
            </div>
          </dl>
        </>
      ) : (
        <p className="quiet">The lock behind this deed has been fully claimed or recovered.</p>
      )}
      <div className="card-foot">
        <span className="mono quiet">{short(listed.listing.deed, 6)}</span>
        <a className="btn" href={`#/deed/${listed.listing.deed}`}>
          {canBuy ? "Review and buy" : "View"}
        </a>
      </div>
    </article>
  );
}

// ---------------------------------------------------------------- deed

export function DeedPage({ name }: { name: string }) {
  const { reader, session, tick } = useApp();
  const { step, run, confirm, cancel } = useAction();
  const demo = useDemo();
  const [lock, setLock] = useState<DeedLock | undefined | null>(null);
  const [listed, setListed] = useState<ListedDeed | undefined>();
  const [mine, setMine] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [price, setPrice] = useState("25");
  const [feeBps, setFeeBps] = useState(0);
  const clock = useChainClock(now);

  useEffect(() => {
    if (!reader) return;
    let alive = true;
    (async () => {
      const [l, ls, t] = await Promise.all([reader.lockOf(name), reader.listings(), reader.terms()]);
      const held = session ? (await session.usance.myDeeds()).some((d) => d.name === name) : false;
      if (!alive) return;
      setLock(l);
      setListed(ls.find((x) => x.listing.deed === name));
      setFeeBps(t.feeBps);
      setMine(held);
      setNow(await chainTime(reader.provider));
    })().catch(() => alive && setLock(undefined));
    return () => {
      alive = false;
    };
  }, [reader, session, name, tick]);

  if (lock === null) return <Loading />;
  const s = lock ? schedule(lock, now) : null;
  const sellerGets = listed ? listed.listing.price - feeOf(listed.listing.price, feeBps) : 0n;
  const disc = s && listed ? discount(listed.listing.price, s.total, s.asset, demo) : null;
  const fee = listed ? listed.listing.price - sellerGets : 0n;
  const floor = 1_250_000n;
  const feePaid = fee > floor ? fee : floor;

  return (
    <>
      <p className="crumb">
        <a href="#/board">Board</a>
      </p>
      <h1 className="page">{lock ? titleOf(lock) : "Deed"}</h1>
      <p>
        <CopyName name={name} />
      </p>
      {lock && s ? (
        <section className="card">
          <StreamCounter plan={s.plan} asset={s.asset} now={clock} />
          <VestChart plan={s.plan} recovery={lock.datum.recoveryTime} asset={s.asset} now={clock} />
          <dl className="wide">
            <div>
              <dt>Locked in total</dt>
              <dd>
                <Amt v={s.total} a={s.asset} />
              </dd>
            </div>
            <div>
              <dt>Vested so far</dt>
              <dd>
                <Amt v={s.vested} a={s.asset} />
              </dd>
            </div>
            <div>
              <dt>Still locked</dt>
              <dd>
                <Amt v={s.left} a={s.asset} />
              </dd>
            </div>
            <div>
              <dt>Vesting runs</dt>
              <dd>
                {when(lock.datum.startTime)} to {when(lock.datum.endTime)}
              </dd>
            </div>
            <div className="risk">
              <dt>Locker may recover the remainder after</dt>
              <dd>{when(lock.datum.recoveryTime)}</dd>
            </div>
            <div>
              <dt>Lock address</dt>
              <dd>
                <a className="mono" href={addrUrl(lock.utxo.output.address)} target="_blank" rel="noreferrer">
                  {short(lock.utxo.output.address, 10)}
                </a>
              </dd>
            </div>
          </dl>
        </section>
      ) : (
        <p className="quiet">This deed has no lock left. It was fully claimed or recovered.</p>
      )}

      {listed && s && (
        <section className="card">
          <h2>
            Listed for <Money v={listed.listing.price} />
          </h2>
          {disc && (
            <p className="lede small">
              That is {disc.perToken.toFixed(6)} ADA per {s.asset.symbol}, {disc.pct} percent below a reference price of {disc.face} ADA (the reference price for this demo, not a market quote).
            </p>
          )}
          <p>
            The seller receives <Money v={sellerGets} /> and the fee address <Money v={fee} /> ({feeBps / 100} percent), rounded up to the smallest payment the ledger allows. Both payments are tagged with this listing, so one payment cannot settle two sales.
          </p>
          {session ? (
            <div className="row">
              <button
                className="btn primary"
                disabled={step.phase === "building" || step.phase === "signing" || step.phase === "submitted"}
                onClick={() =>
                  run(() => session.usance.buy(listed), {
                    title: `Buy ${titleOf(lock!)}`,
                    leaves: [`${ada(sellerGets)} ADA to the seller`, `${ada(feePaid)} ADA Usance fee (${feeBps / 100} percent, rounded up to the ledger minimum)`],
                    arrives: [`The deed, which releases ${qty(s.total, s.asset)} on its schedule`, `${qty(s.vested, s.asset)} is already claimable`],
                    rule: "the market (M4 seller paid, M5 fee paid, tagged outputs) and the deed (no claim in the same transaction)",
                  })
                }
              >
                Buy this deed
              </button>
              {session.keyHash === listed.listing.sellerKeyHash && (
                <button className="btn" onClick={() => run(() => session.usance.cancel(listed))}>
                  Cancel my listing
                </button>
              )}
            </div>
          ) : (
            <a className="btn primary" href="#/start">
              Make a wallet to buy
            </a>
          )}
        </section>
      )}

      {session && mine && lock && s && !listed && (
        <section className="card">
          <h2>You hold this deed</h2>
          <div className="row">
            <button
              className="btn primary"
              onClick={() =>
                run(() => session.usance.claim(name), {
                  title: "Claim what has vested",
                  leaves: ["The deed stays in your wallet"],
                  arrives: [`${qty(s.vested, s.asset)} vested to now (the exact amount is fixed by the library's linear curve at signing time)`],
                  rule: "the deed (A1, this deed and this lock) and the library's linear vesting",
                })
              }
            >
              Claim what has vested
            </button>
          </div>
          <div className="row">
            <label>
              Price in ADA
              <input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" />
            </label>
            <button
              className="btn"
              onClick={() =>
                run(() => session.usance.list(name, BigInt(Math.round(Number(price) * 1e6)), session.keyHash!, session.address), {
                  title: `List for ${price} ADA`,
                  leaves: ["The deed moves to the market address, where only a buyer or you can move it"],
                  arrives: [`If a buyer pays ${price} ADA you receive it minus the fee`, "You can cancel any time, even while the protocol is paused"],
                  rule: "the market (listing datum and your signature on cancel)",
                })
              }
            >
              List for sale
            </button>
          </div>
        </section>
      )}
      <StepNote step={step} confirm={confirm} cancel={cancel} />
    </>
  );
}

// ---------------------------------------------------------------- issue

export function Issue() {
  const { session, tick } = useApp();
  const { step, run, confirm, cancel } = useAction();
  const demo = useDemo();
  const [unit, setUnit] = useState<"ADA" | "TOKEN">("ADA");
  const [amount, setAmount] = useState("20");
  const [minutes, setMinutes] = useState("15");
  const [balance, setBalance] = useState<bigint | null>(null);
  useEffect(() => {
    if (!session) return;
    getProvider()
      .fetchAddressUTxOs(session.address)
      .then((u) =>
        setBalance(u.reduce((s, x) => s + BigInt(x.output.amount.find((a) => a.unit === "lovelace")?.quantity ?? "0"), 0n)),
      )
      .catch(() => setBalance(null));
  }, [session, tick]);

  if (!session) {
    return (
      <>
        <h1 className="page">Issue a deed</h1>
        <p>You need a wallet first. It takes a minute and holds test ADA only.</p>
        <a className="btn primary" href="#/start">
          Get started
        </a>
      </>
    );
  }
  const minutesN = Math.max(5, Number(minutes) || 15);
  const go = (mins: number) => {
    const isTok = unit === "TOKEN" && demo;
    const sym = isTok ? demo!.tokenName : "ADA";
    const total = BigInt(Math.round(Number(amount) * (isTok ? 1 : 1e6)));
    const nameHex = isTok ? Array.from(new TextEncoder().encode(demo!.tokenName), (c) => c.toString(16).padStart(2, "0")).join("") : "";
    run(
      async () => {
        const now = await chainTime(session.usance.provider);
        const { built } = await session.usance.issue({
          vesting: [{ policyId: isTok ? demo!.tokenPolicy : "", assetName: nameHex, total }],
          startTime: now,
          endTime: now + mins * 60_000,
          lockerKeyHash: session.keyHash!,
          ttlMs: 300_000,
        });
        return built;
      },
      {
        title: `Issue a deed for ${amount} ${sym}`,
        leaves: [`${amount} ${sym} into the vesting lock, plus about 2 to 3 ADA that stays with the lock`],
        arrives: [`One deed in your wallet that releases ${amount} ${sym} over ${mins} minutes`],
        rule: "the deed (I1 to I9: one seed, one deed, bound to this lock)",
      },
    );
  };
  return (
    <>
      <h1 className="page">Issue a deed</h1>
      <p className="lede small">
        Lock ADA on a straight-line schedule and get one deed that releases it. You can hold it, give it away or list it. You keep the library's right to recover the unvested part after the recovery date, which is set well after the end.
      </p>
      <section className="card form">
        {demo && (
          <label>
            Asset to vest
            <select value={unit} onChange={(e) => setUnit(e.target.value as "ADA" | "TOKEN")}>
              <option value="ADA">ADA</option>
              <option value="TOKEN">{demo.tokenName} (demo token, needs a balance)</option>
            </select>
          </label>
        )}
        <label>
          {unit === "ADA" ? "ADA" : demo?.tokenName} to vest
          <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" />
        </label>
        <label>
          Minutes until fully vested
          <input value={minutes} onChange={(e) => setMinutes(e.target.value)} inputMode="numeric" />
        </label>
        <p className="quiet">
          Your wallet holds {balance === null ? "…" : ada(balance)} ADA. Short schedules are fine on a testnet: a claim can follow minutes after the start.
        </p>
        <div className="row">
          <button className="btn primary" onClick={() => go(minutesN)}>
            Issue the deed
          </button>
          <button className="btn" onClick={() => { setMinutes("10"); go(10); }}>
            Quick deed (10 minutes)
          </button>
        </div>
      </section>
      <StepNote step={step} confirm={confirm} cancel={cancel} />
    </>
  );
}

// ---------------------------------------------------------------- mine

export function Mine() {
  const { session, tick } = useApp();
  const [rows, setRows] = useState<{ name: string; lock?: DeedLock }[] | null>(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!session) return;
    let alive = true;
    (async () => {
      const deeds = await session.usance.myDeeds();
      const out = [];
      for (const d of deeds) out.push({ name: d.name, lock: await session.usance.lockOf(d.name) });
      if (alive) {
        setRows(out);
        setNow(await chainTime(session.usance.provider));
      }
    })().catch(() => alive && setRows([]));
    return () => {
      alive = false;
    };
  }, [session, tick]);
  if (!session) {
    return (
      <>
        <h1 className="page">My deeds</h1>
        <a className="btn primary" href="#/start">
          Make a wallet
        </a>
      </>
    );
  }
  return (
    <>
      <h1 className="page">My deeds</h1>
      {rows === null ? (
        <Loading />
      ) : rows.length === 0 ? (
        <p className="quiet">Your wallet holds no deeds yet. <a href="#/issue">Issue one</a> or buy one from the <a href="#/board">board</a>.</p>
      ) : (
        <div className="grid">
          {rows.map((r) => {
            const s = r.lock ? schedule(r.lock, now) : null;
            return (
              <article className="card deed" key={r.name}>
                <header>
                  <a className="deed-title" href={`#/deed/${r.name}`}>
                    {r.lock ? titleOf(r.lock) : short(r.name, 8)}
                  </a>
                </header>
                {s ? (
                  <>
                    <Bar pct={s.pct} />
                    <p>
                      <Amt v={s.vested} a={s.asset} /> vested of <Amt v={s.total} a={s.asset} />
                    </p>
                  </>
                ) : (
                  <p className="quiet">No lock left.</p>
                )}
                <a className="btn" href={`#/deed/${r.name}`}>
                  Open
                </a>
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------- start

export function Start() {
  const { session, createBurner, dropBurner, deployment } = useApp();
  const [balance, setBalance] = useState<bigint | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    if (!session) return;
    const t = setInterval(() => {
      getProvider()
        .fetchAddressUTxOs(session.address)
        .then((u) =>
          setBalance(u.reduce((s, x) => s + BigInt(x.output.amount.find((a) => a.unit === "lovelace")?.quantity ?? "0"), 0n)),
        )
        .catch(() => undefined);
    }, 6000);
    return () => clearInterval(t);
  }, [session]);

  async function faucet() {
    if (!session) return;
    setBusy(true);
    setMsg("");
    try {
      const res = await fetch("/api/faucet", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ address: session.address }),
      });
      const body = await res.json().catch(() => ({}));
      setMsg(res.ok ? `Sent. Transaction ${body.tx ?? ""}` : (body.error ?? "The faucet could not send right now."));
    } catch {
      setMsg("The faucet could not be reached.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1 className="page">Get started</h1>
      <p className="lede small">
        A burner wallet lives in this browser only and holds test ADA, which has no value. Export nothing, lose nothing that matters.
      </p>
      {!session ? (
        <button className="btn primary" disabled={!deployment} onClick={() => createBurner()}>
          Create a burner wallet
        </button>
      ) : (
        <section className="card">
          <h2>Your wallet</h2>
          <p className="mono wrap">{session.address}</p>
          <p>
            Balance: <strong>{balance === null ? "checking" : `${ada(balance)} ADA`}</strong>
          </p>
          <div className="row">
            <button className="btn primary" disabled={busy} onClick={faucet}>
              Send me test ADA
            </button>
            <a className="btn" href="https://docs.cardano.org/cardano-testnets/tools/faucet" target="_blank" rel="noreferrer">
              Use the public faucet
            </a>
            <button className="btn" onClick={dropBurner}>
              Forget this wallet
            </button>
          </div>
          {msg && <p className="notice" role="status">{msg}</p>}
          <p className="quiet">
            The public faucet takes the address above on the Preprod network. Funds usually arrive in about a minute.
          </p>
        </section>
      )}
    </>
  );
}

// ---------------------------------------------------------------- proof

type Refusal = { id: string; rule: string; goal: string; refusedBy: string; tx?: string; at?: string };

export function Proof() {
  const { deployment, status } = useApp();
  const [run, setRun] = useState<{ claimedTWAGE: string; steps: { step: string; tx: string }[] } | null>(null);
  const [history, setHistory] = useState<{ feeFromBps?: number; feeToBps?: number; steps: { key: string; what: string; tx: string; at: string }[] } | null>(null);
  const [refusals, setRefusals] = useState<Refusal[] | null>(null);
  const [costs, setCosts] = useState<{ action: string; mem: number; steps: number; fee: number; size: number }[] | null>(null);
  useEffect(() => {
    fetch("/data/preprod-refusals.json").then((r) => (r.ok ? r.json() : [])).then(setRefusals).catch(() => setRefusals([]));
    fetch("/data/preprod-browser-run.json").then((r) => (r.ok ? r.json() : null)).then(setRun).catch(() => setRun(null));
    fetch("/data/preprod-settings.json").then((r) => (r.ok ? r.json() : null)).then(setHistory).catch(() => setHistory(null));
    fetch("/data/costs.json").then((r) => (r.ok ? r.json() : [])).then(setCosts).catch(() => setCosts([]));
  }, []);
  return (
    <>
      <h1 className="page">Proof</h1>
      <p className="lede small">Everything here is public chain data. Open any transaction in the explorer and check it yourself.</p>
      <section className="card">
        <h2>Deployment</h2>
        {deployment ? (
          <dl className="wide">
            <div>
              <dt>Deed script hash</dt>
              <dd className="mono wrap">{deployment.deedHash}</dd>
            </div>
            <div>
              <dt>Market address</dt>
              <dd>
                <a className="mono wrap" href={addrUrl(deployment.marketAddress ?? "")} target="_blank" rel="noreferrer">
                  {deployment.marketAddress}
                </a>
              </dd>
            </div>
            {Object.entries(deployment.txs ?? {}).map(([k, v]) => (
              <div key={k}>
                <dt>{k} transaction</dt>
                <dd>
                  <a className="mono" href={txUrl(v)} target="_blank" rel="noreferrer">
                    {short(v, 12)}
                  </a>
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="quiet">Not deployed yet.</p>
        )}
      </section>
      {history && history.steps.length > 0 && (
        <section className="card">
          <h2>Settings history</h2>
          <p>
            The terms live in one Settings UTxO that only the protocol key can change, in two steps: propose, then apply. The fee went from {history.feeFromBps} to {history.feeToBps} basis points, and the protocol was paused and unpaused. While paused, a buy and a new issue were refused and a seller could still cancel.
          </p>
          <table>
            <thead>
              <tr>
                <th>Step</th>
                <th>When</th>
                <th>Transaction</th>
              </tr>
            </thead>
            <tbody>
              {history.steps.map((x) => (
                <tr key={x.key}>
                  <td>{x.what.replace(/issued [0-9a-f]{56}/, "issued a 10 ADA deed")}</td>
                  <td className="mono">{when(Date.parse(x.at))}</td>
                  <td>
                    <a className="mono" href={txUrl(x.tx)} target="_blank" rel="noreferrer">
                      {short(x.tx, 8)}
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {run && (
        <section className="card">
          <h2>A full run through the browser</h2>
          <p>
            A fresh wallet connected through the CIP-30 interface took test ADA from this site's faucet, bought a listed deed, claimed {Number(run.claimedTWAGE).toLocaleString("en-US")} tWAGE that had vested, and listed the deed again. The lock stayed at the same address throughout.
          </p>
          <table>
            <thead>
              <tr>
                <th>Step</th>
                <th>Transaction</th>
              </tr>
            </thead>
            <tbody>
              {run.steps.map((x) => (
                <tr key={x.step}>
                  <td>{x.step}</td>
                  <td>
                    <a className="mono" href={txUrl(x.tx)} target="_blank" rel="noreferrer">
                      {short(x.tx, 8)}
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {status && (
        <p className="quiet">
          Chain reads for this page come from {status.backend === "koios" ? "Koios" : status.backend === "demeter" ? "Demeter" : status.backend} (preprod), tip {status.ageSeconds ?? "?"} s old.
        </p>
      )}
      <section className="card">
        <h2>Refused transactions</h2>
        <p>Each row is a real attack sent to preprod. The scripts refused it, so the ledger recorded a failed script and took only the collateral.</p>
        {refusals === null ? (
          <Loading />
        ) : refusals.length === 0 ? (
          <p className="quiet">The refusal record is published with the deployment.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Attack</th>
                <th>Rule</th>
                <th>Transaction</th>
              </tr>
            </thead>
            <tbody>
              {refusals.map((r) => (
                <tr key={r.id}>
                  <td>{r.goal}</td>
                  <td className="mono">{r.rule}</td>
                  <td>
                    {r.tx ? (
                      <a className="mono" href={txUrl(r.tx)} target="_blank" rel="noreferrer">
                        {short(r.tx, 8)}
                      </a>
                    ) : (
                      "local only"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section className="card">
        <h2>What each action costs</h2>
        {costs && costs.length > 0 ? (
          <table>
            <thead>
              <tr>
                <th>Action</th>
                <th>Memory</th>
                <th>Steps</th>
                <th>Fee</th>
                <th>Size</th>
              </tr>
            </thead>
            <tbody>
              {costs.map((c) => (
                <tr key={c.action}>
                  <td>{c.action}</td>
                  <td className="mono">{c.mem.toLocaleString("en-US")}</td>
                  <td className="mono">{c.steps.toLocaleString("en-US")}</td>
                  <td className="mono">{ada(c.fee)} ADA</td>
                  <td className="mono">{c.size.toLocaleString("en-US")} B</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="quiet">The cost table is published with the deployment.</p>
        )}
      </section>
    </>
  );
}

// ---------------------------------------------------------------- how

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

export function How() {
  return (
    <>
      <h1 className="page">How it works</h1>
      <Section title="The lock">
        <p>
          The Contracts Library's linear vesting script holds the funds and releases them on a straight line between a start and an end time. It pays one beneficiary. Usance sets that beneficiary to a script, the deed script, and puts a deed name in the stake slot of the lock's address, so every lock has a different address and the library keeps it fixed on every claim.
        </p>
      </Section>
      <Section title="The deed">
        <p>
          A deed is an NFT whose name is the hash of the output the issuer spent to mint it, so no two deeds share a name. To claim, the holder includes the deed in the transaction and the deed script approves with a zero withdrawal. The script checks that every Usance lock in the transaction has its own deed among the inputs. One shared credential would otherwise let a single deed open every lock.
        </p>
      </Section>
      <Section title="The sale">
        <p>
          A listed deed sits at the market script with its price and the seller's address. A buyer pays the seller and the fee in the same transaction, each payment tagged with the listing it settles. The terms (fee, pause, recovery grace, asset cap) live in a library Settings instance. The fee can never exceed 5 percent and pausing never blocks cancelling or claiming.
        </p>
      </Section>
      <Section title="What a buyer must know">
        <p>
          The locker can recover the unvested remainder after the recovery time. Issuing requires that time to sit a grace period after both the vesting end and the moment the deed was created, so a deed cannot be created and recovered at once. Read the date before you buy.
        </p>
      </Section>
    </>
  );
}
