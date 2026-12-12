import { serializeData } from "@meshsdk/core";
import { settingsDatumToData } from "@contracts-library/meshjs";
import { describe, expect, it } from "vitest";

import {
  decodeSettings,
  type SettingsDeployment,
  settingsRefFor,
} from "./settings.js";
import { type Terms, termsData } from "./usance.js";

// Offline: Settings script derivation and datum encoding are pure.
const DEPLOYMENT: SettingsDeployment = {
  seedUtxo: {
    txHash: "0000000000000000000000000000000000000000000000000000000000000000",
    outputIndex: 0,
  },
  authKeyHash: "00000000000000000000000000000000000000000000000000000000",
  applyDelay: 0,
};

const TERMS: Terms = {
  feeBps: 100,
  feeAddress: "addr_test1qqted4wm8ps7zlxq5m7zxktmydqtvq9n3n85fxdt57qzq2yleva4dyrhd4n7jnmal326cua9r7mu2qdypt7yyr7jr2fsptn2pj",
  paused: false,
  minRecoveryGraceMs: 600_000,
  maxAssets: 4,
};

describe("Settings off-chain", () => {
  it("derives the settings NFT and address from a deployment", () => {
    const ref = settingsRefFor(DEPLOYMENT, 0);
    expect(ref.policyId).toMatch(/^[0-9a-f]{56}$/);
    expect(ref.tokenName).toBe("73657474696e6773"); // "settings"
    expect(ref.address.startsWith("addr_test")).toBe(true);
  });

  it("binds the instance to its seed UTxO", () => {
    const other = { ...DEPLOYMENT, seedUtxo: { ...DEPLOYMENT.seedUtxo, outputIndex: 1 } };
    expect(settingsRefFor(other, 0).policyId).not.toBe(settingsRefFor(DEPLOYMENT, 0).policyId);
  });

  it("round-trips the terms and a pending proposal through the datum", () => {
    const next: Terms = { ...TERMS, paused: true, feeBps: 250 };
    const cbor = serializeData(
      settingsDatumToData({
        current: termsData(TERMS),
        next: termsData(next),
        nextApply: 1_700_000_000_000,
      }),
      "Mesh",
    );
    expect(decodeSettings(cbor, 0).state).toEqual({
      terms: TERMS,
      pending: { terms: next, applyAfter: 1_700_000_000_000 },
    });
  });

  it("decodes a datum with no pending proposal", () => {
    const cbor = serializeData(
      settingsDatumToData({ current: termsData(TERMS), next: null, nextApply: null }),
      "Mesh",
    );
    expect(decodeSettings(cbor, 0).state).toEqual({ terms: TERMS, pending: null });
  });
});
