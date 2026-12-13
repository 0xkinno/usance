# Judge guide

Everything here can be checked in about ten minutes without installing anything.

0. **Watch the demo (2:50):** https://youtu.be/AOd1vgFhnrY
1. **Open the live app:** https://usance-green.vercel.app. The Board lists real deeds read from preprod.
2. **Look at the proof:** the Proof page lists 15 attacks. Each links to a preprod transaction the ledger recorded as a script failure, next to the honest sale and claim that passed.
3. **Try it:** choose Get started, create a burner wallet, and use the public faucet link on that page for test ADA. Then Issue a deed, or open a deed on the Board and buy it.
4. **Read the rules:** [spec/usance.md](spec/usance.md) lists the invariants U1 to U9 and the checks each validator makes.
5. **Check the claims:** `docs/FACTS.json` holds every number the README quotes, produced by `node scripts/facts.mjs` from the deployment records in `deployments/`.

Run it yourself: `just build && just test`, then see the README for the devnet scenario and the preprod seed command.
