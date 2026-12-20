import { ZONES, type Power, type Zone } from "./types";

/** Injectable uniform [0,1) source so tests stay deterministic. */
export type Rng = () => number;

function pickWeighted<T extends string>(rng: Rng, weights: Record<T, number>): T {
  const entries = Object.entries(weights) as [T, number][];
  const total = entries.reduce((n, [, w]) => n + w, 0);
  let r = rng() * total;
  for (const [k, w] of entries) {
    r -= w;
    if (r < 0) return k;
  }
  return entries[entries.length - 1]![0];
}

/** Practice opponent. Not authoritative, only the choice policy. Mildly corner-biased. */
export function botShot(rng: Rng): { zone: Zone; power: Power } {
  const zone = pickWeighted<Zone>(rng, { TL: 24, TR: 24, BL: 22, BR: 22, C: 8 });
  const power = pickWeighted<Power>(rng, { controlled: 30, driven: 50, blasted: 20 });
  return { zone, power };
}

export function botDive(rng: Rng): Zone {
  return pickWeighted<Zone>(rng, { TL: 21, TR: 21, BL: 21, BR: 21, C: 16 });
}

/** mulberry32: tiny seeded PRNG for tests and replays of practice bot choices. */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const ALL_ZONES = ZONES;
