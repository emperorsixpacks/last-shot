import type { Power } from "./types";

/**
 * Versioned balance table. Probabilities are integer basis points (1/10_000).
 * These are playtest targets, not validated balance. Change only via a new version.
 */
export interface Ruleset {
  version: number;
  powers: Record<Power, { missBps: number; saveBps: number }>;
  maxTiebreakPairs: number;
}

export const RULESET_V1: Ruleset = {
  version: 1,
  powers: {
    controlled: { missBps: 200, saveBps: 8500 },
    driven: { missBps: 800, saveBps: 7000 },
    blasted: { missBps: 1800, saveBps: 5000 },
  },
  maxTiebreakPairs: 3,
};

export const BPS = 10_000;
