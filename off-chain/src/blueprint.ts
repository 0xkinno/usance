import { bundledBlueprint } from "./blueprint.generated.js";

// The CIP-57 blueprint is the only thing this package knows about the on-chain
// component. It is bundled at build time from ../blueprint/plutus.json and may
// be absent: callers check `hasBundledBlueprint()` and degrade, they do not crash.

/** Plutus language version the validators are compiled to. */
export const LANGUAGE_VERSION = "V3" as const;

/** The fields of plutus.json this package reads. */
export type Blueprint = {
  validators: { title: string; compiledCode: string; [key: string]: unknown }[];
  [key: string]: unknown;
};

export { bundledBlueprint };

export function hasBundledBlueprint(): boolean {
  return bundledBlueprint !== null;
}

/** Compiled code of the validator whose title is, or ends with, `.suffix`. */
export function findValidator(blueprint: Blueprint, suffix: string): string {
  const v = blueprint.validators.find(
    (x) => x.title === suffix || x.title.endsWith(`.${suffix}`),
  );
  if (!v) {
    const known = blueprint.validators.map((x) => x.title).join(", ");
    throw new Error(`Validator "${suffix}" not found in blueprint. Available: ${known}`);
  }
  return v.compiledCode;
}

/** The raw, unparameterised code of the two Usance validators. */
export type UsanceCode = { deed: string; market: string };

export function usanceCode(blueprint: Blueprint | null = bundledBlueprint): UsanceCode {
  if (blueprint === null) {
    throw new Error(
      "No blueprint was bundled into this build. Build the on-chain component " +
        "(its `just build` writes ../blueprint/plutus.json), then run the off-chain build.",
    );
  }
  return {
    deed: findValidator(blueprint, "deed.deed.mint"),
    market: findValidator(blueprint, "market.market.spend"),
  };
}
