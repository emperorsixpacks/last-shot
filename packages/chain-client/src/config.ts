import { PublicKey } from "@solana/web3.js";

/**
 * MagicBlock devnet ephemeral-rollup validators (Validator v2). Identities were read from each
 * endpoint's `getIdentity` on 2026-12-20. Re-verify before relying on them.
 */
export const ER_VALIDATORS = {
  eu: { rpc: "https://devnet-eu.magicblock.app", identity: "MEUGGrYPxKk17hCr7wpT6s8dtNokZj5U2L57vjYMS8e" },
  us: { rpc: "https://devnet-us.magicblock.app", identity: "MUS3hc9TCw4cGC12vHNoYcCGzJG1txjgQLZWVoeNHNd" },
  as: { rpc: "https://devnet-as.magicblock.app", identity: "MAS1Dt9qreoRMQ14YQuhg8UTZMMzDdKhmkZMECCzk57" },
} as const;
export type ErRegion = keyof typeof ER_VALIDATORS;

export interface ChainConfig {
  cluster: "devnet" | "localnet";
  baseRpc: string;
  erRpc: string;
  programId: PublicKey;
  /** Validator the match is delegated to. Both players must use the same ER endpoint. */
  validator?: PublicKey;
}

export class NetworkGuardError extends Error {}

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/;

function host(url: string, what: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    throw new NetworkGuardError(`${what} is not a valid URL: ${url}`);
  }
}

/**
 * Builds config from env-like input and refuses anything that could touch mainnet.
 * This is the testnet guard from the design: no mainnet transaction paths.
 */
export function resolveConfig(env: Record<string, string | undefined>): ChainConfig {
  const cluster = env.NEXT_PUBLIC_SOLANA_CLUSTER ?? "devnet";
  if (cluster !== "devnet" && cluster !== "localnet") {
    throw new NetworkGuardError(`cluster must be devnet or localnet, got "${cluster}"`);
  }
  const baseRpc = env.NEXT_PUBLIC_SOLANA_RPC_URL ?? "https://api.devnet.solana.com";
  const erRpc = env.NEXT_PUBLIC_ER_RPC_URL ?? ER_VALIDATORS.eu.rpc;

  const baseHost = host(baseRpc, "base RPC");
  if (/mainnet/.test(baseHost) || (cluster === "devnet" && !/devnet|testnet/.test(baseHost) && !LOCAL.test(baseHost))) {
    throw new NetworkGuardError(`base RPC host "${baseHost}" is not a devnet endpoint`);
  }
  if (cluster === "localnet" && !LOCAL.test(baseHost)) {
    throw new NetworkGuardError("localnet requires a localhost RPC");
  }
  const erHost = host(erRpc, "ER RPC");
  const erOk = LOCAL.test(erHost) || /^devnet(-[a-z]+)?\.magicblock\.app$/.test(erHost);
  if (!erOk) throw new NetworkGuardError(`ER RPC host "${erHost}" is not a known devnet validator`);

  const id = env.NEXT_PUBLIC_PROGRAM_ID;
  if (!id) throw new NetworkGuardError("NEXT_PUBLIC_PROGRAM_ID is not set");
  let programId: PublicKey;
  try {
    programId = new PublicKey(id);
  } catch {
    throw new NetworkGuardError(`NEXT_PUBLIC_PROGRAM_ID is not a valid address: ${id}`);
  }

  const known = Object.values(ER_VALIDATORS).find((v) => v.rpc === erRpc);
  return { cluster, baseRpc, erRpc, programId, validator: known ? new PublicKey(known.identity) : undefined };
}

/**
 * Circle's devnet USDC test token (6 decimals, no value). Stakes are only ever offered in this mint:
 * the match program accepts any mint, so the client refuses to create or join anything else.
 */
export const DEVNET_USDC = new PublicKey("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");
export const USDC_DECIMALS = 6;

export function isSupportedStakeMint(mint: PublicKey): boolean {
  return mint.equals(DEVNET_USDC);
}

/** Base units -> "12.50". */
export function formatUsdc(units: bigint): string {
  const whole = units / 10n ** BigInt(USDC_DECIMALS);
  const frac = (units % 10n ** BigInt(USDC_DECIMALS)).toString().padStart(USDC_DECIMALS, "0").slice(0, 2);
  return `${whole}.${frac}`;
}
