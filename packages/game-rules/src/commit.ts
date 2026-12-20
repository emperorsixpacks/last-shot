import { sha256 } from "@noble/hashes/sha2.js";
import { POWERS, ZONES, type Power, type Zone } from "./types";

/** Role byte used in commitments. Must match the Rust crate. */
export const ROLE_SHOOTER = 0;
export const ROLE_KEEPER = 1;

const DOMAIN = new TextEncoder().encode("last-shot/v1/commit");

export const zoneIndex = (z: Zone): number => ZONES.indexOf(z);
export const powerIndex = (p: Power): number => POWERS.indexOf(p);

export type Choice =
  | { role: "shooter"; zone: Zone; power: Power }
  | { role: "keeper"; zone: Zone };

/** Fixed-width 2-byte canonical encoding: shooter = [zone, power], keeper = [zone, 0]. */
export function encodeChoice(c: Choice): Uint8Array {
  return Uint8Array.of(zoneIndex(c.zone), c.role === "shooter" ? powerIndex(c.power) : 0);
}

/**
 * SHA-256(domain || match_pubkey(32) || kick_index u32 LE || role u8 || choice(2) || salt(32)).
 * Binding match, kick and role means a commitment cannot be replayed elsewhere.
 */
export function commitMove(match: Uint8Array, kickIndex: number, choice: Choice, salt: Uint8Array): Uint8Array {
  if (match.length !== 32) throw new RangeError("match pubkey must be 32 bytes");
  if (salt.length !== 32) throw new RangeError("salt must be 32 bytes");
  const idx = new Uint8Array(4);
  new DataView(idx.buffer).setUint32(0, kickIndex >>> 0, true);
  const parts = [DOMAIN, match, idx, Uint8Array.of(choice.role === "shooter" ? ROLE_SHOOTER : ROLE_KEEPER), encodeChoice(choice), salt];
  const buf = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    buf.set(p, o);
    o += p.length;
  }
  return sha256(buf);
}

export function randomSalt(): Uint8Array {
  const s = new Uint8Array(32);
  globalThis.crypto.getRandomValues(s);
  return s;
}
