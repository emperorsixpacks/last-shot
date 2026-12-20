import { sha256 } from "@noble/hashes/sha2.js";
import { BPS } from "./ruleset";
import type { KickRandoms } from "./resolve";

const DOMAIN = new TextEncoder().encode("last-shot/v1/kick-randomness");

function u32le(n: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n >>> 0, true);
  return b;
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** Largest multiple of BPS that fits in 2^32: words at or above it are rejected (no modulo bias). */
const LIMIT = Math.floor(2 ** 32 / BPS) * BPS;

/**
 * Domain-separated uniform integer in [0, 10_000) from a 32-byte seed.
 * `seed` is verified randomness on-chain; in practice mode it is a local CSPRNG value
 * and the match is labelled as practice (not verifiable).
 */
function uniformBps(seed: Uint8Array, kickIndex: number, label: string): number {
  const labelBytes = new TextEncoder().encode(label);
  for (let counter = 0; ; counter++) {
    const digest = sha256(concat(DOMAIN, seed, u32le(kickIndex), labelBytes, u32le(counter)));
    for (let w = 0; w + 4 <= digest.length; w += 4) {
      const word = new DataView(digest.buffer, digest.byteOffset + w, 4).getUint32(0, true);
      if (word < LIMIT) return word % BPS;
    }
  }
}

export function deriveKickRandoms(seed: Uint8Array, kickIndex: number): KickRandoms {
  if (seed.length !== 32) throw new RangeError("seed must be 32 bytes");
  return {
    missRoll: uniformBps(seed, kickIndex, "miss"),
    saveRoll: uniformBps(seed, kickIndex, "save"),
  };
}

/** Browser/Node CSPRNG seed for practice matches only. */
export function randomSeed(): Uint8Array {
  const seed = new Uint8Array(32);
  globalThis.crypto.getRandomValues(seed);
  return seed;
}
