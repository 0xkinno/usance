import { mint, output, resolveNativeScriptHash, stringToHex, type NativeScript } from "@meshsdk/core";

// The demo token. The preprod seed run mints it once from the deploy key so that the deeds
// on the board vest a token grant, which is the story Usance is for. The policy is open to
// the deploy key only (a one signature native script); the demo tokens have no value.

export const TOKEN_NAME = "tWAGE";
export const TOKEN_NAME_HEX = stringToHex(TOKEN_NAME);

export const wageScript = (keyHash: string): NativeScript => ({ type: "sig", keyHash });
export const wagePolicy = (keyHash: string): string => resolveNativeScriptHash(wageScript(keyHash));

export async function mintWageParts(input: {
  keyHash: string;
  address: string;
  amount: bigint;
}) {
  return [
    mint.native({ script: wageScript(input.keyHash), assets: { [TOKEN_NAME_HEX]: input.amount } }),
    output({ address: input.address, value: { lovelace: 2_000_000n, [wagePolicy(input.keyHash) + TOKEN_NAME_HEX]: input.amount } }),
  ];
}
