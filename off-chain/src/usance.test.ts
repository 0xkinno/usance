import { serializeData } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { bundledBlueprint, usanceCode } from "./blueprint.js";
import {
  decodeListing,
  deedName,
  listingData,
  lockAddress,
  lockNameOf,
  usanceScripts,
} from "./usance.js";

const SETTINGS = { policyId: "ab".repeat(28), tokenName: "73657474696e6773", address: "addr_test1" };
const SELLER = "addr_test1qqted4wm8ps7zlxq5m7zxktmydqtvq9n3n85fxdt57qzq2yleva4dyrhd4n7jnmal326cua9r7mu2qdypt7yyr7jr2fsptn2pj";

describe("binding", () => {
  // The same vector is asserted on-chain in usance/binding.test.ak. If either side
  // changes how a deed is named, both tests fail together.
  it("names a deed exactly as the on-chain code does", () => {
    expect(deedName({ txHash: "00".repeat(32), outputIndex: 101 })).toBe(
      "9abc4501899d47856336737435c772c869735ddca2a2b4dd162649ba",
    );
  });

  it("gives distinct names to distinct seeds", () => {
    const a = deedName({ txHash: "11".repeat(32), outputIndex: 0 });
    expect(a).toMatch(/^[0-9a-f]{56}$/);
    expect(a).not.toBe(deedName({ txHash: "11".repeat(32), outputIndex: 1 }));
  });

  it("puts the deed name in the lock's stake slot and reads it back", () => {
    const name = deedName({ txHash: "22".repeat(32), outputIndex: 3 });
    const addr = lockAddress("33".repeat(28), name, 0);
    expect(addr.startsWith("addr_test1x")).toBe(true); // script payment, script stake
    const utxo = { input: { txHash: "", outputIndex: 0 }, output: { address: addr, amount: [] } };
    expect(lockNameOf(utxo as never)).toBe(name);
  });
});

describe("listing codec", () => {
  it("round-trips a listing", () => {
    const l = { sellerKeyHash: "44".repeat(28), payTo: SELLER, deed: "55".repeat(28), price: 12_000_000n };
    const cbor = serializeData(listingData(l), "Mesh");
    expect(decodeListing(cbor, 0)).toEqual(l);
  });
});

describe.skipIf(bundledBlueprint === null)("script derivation (needs the blueprint)", () => {
  const scripts = () => usanceScripts(usanceCode(), SETTINGS, 0);

  it("makes the deed policy id the beneficiary hash and ties the market to it", () => {
    const s = scripts();
    expect(s.deedHash).toMatch(/^[0-9a-f]{56}$/);
    expect(s.marketHash).not.toBe(s.deedHash);
    expect(s.marketAddress.startsWith("addr_test1w")).toBe(true);
    expect(s.deedRewardAddress.startsWith("stake_test1")).toBe(true);
  });

  it("is deterministic and bound to the Settings instance", () => {
    expect(scripts().deedHash).toBe(scripts().deedHash);
    const other = usanceScripts(usanceCode(), { ...SETTINGS, policyId: "cd".repeat(28) }, 0);
    expect(other.deedHash).not.toBe(scripts().deedHash);
  });
});
