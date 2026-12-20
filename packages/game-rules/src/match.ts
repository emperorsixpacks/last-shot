import { RULESET_V1, type Ruleset } from "./ruleset";
import type { Forfeit, KickRecord, MatchFormat, Outcome, PlayerId } from "./types";

export interface MatchState {
  format: MatchFormat;
  rulesetVersion: number;
  kicks: KickRecord[];
}

export interface KickSlot {
  index: number;
  pair: number;
  shooter: PlayerId;
  keeper: PlayerId;
}

export type MatchStatus =
  | { phase: "in_progress"; score: Score; stage: "regulation" | "tiebreak" }
  | { phase: "finished"; score: Score; winner: PlayerId | "draw" };

export interface Score {
  A: number;
  B: number;
}

const other = (p: PlayerId): PlayerId => (p === "A" ? "B" : "A");

export function createMatch(format: MatchFormat, rules: Ruleset = RULESET_V1): MatchState {
  return { format, rulesetVersion: rules.version, kicks: [] };
}

/**
 * Pair p has both players shooting once. The first shooter alternates per pair
 * (A,B / B,A / A,B ...) to reduce ordering advantage.
 */
export function slotFor(index: number): KickSlot {
  const pair = Math.floor(index / 2);
  const first: PlayerId = pair % 2 === 0 ? "A" : "B";
  const shooter = index % 2 === 0 ? first : other(first);
  return { index, pair, shooter, keeper: other(shooter) };
}

export function scoreOf(state: MatchState): Score {
  const s: Score = { A: 0, B: 0 };
  for (const k of state.kicks) if (k.outcome === "goal") s[k.shooter]++;
  return s;
}

export function matchStatus(state: MatchState, rules: Ruleset = RULESET_V1): MatchStatus {
  const score = scoreOf(state);
  const regulation = state.format.shotsPerPlayer * 2;
  const n = state.kicks.length;
  if (n < regulation) return { phase: "in_progress", score, stage: "regulation" };

  // Regulation is always played in full (equal attempts). Then paired sudden-death rounds.
  const tiebreakKicks = n - regulation;
  const completePairs = Math.floor(tiebreakKicks / 2);
  const pairComplete = tiebreakKicks % 2 === 0;

  if (pairComplete && score.A !== score.B) {
    return { phase: "finished", score, winner: score.A > score.B ? "A" : "B" };
  }
  if (pairComplete && completePairs >= rules.maxTiebreakPairs) {
    return { phase: "finished", score, winner: "draw" };
  }
  return { phase: "in_progress", score, stage: "tiebreak" };
}

export function nextSlot(state: MatchState, rules: Ruleset = RULESET_V1): KickSlot | null {
  if (matchStatus(state, rules).phase === "finished") return null;
  return slotFor(state.kicks.length);
}

/** Outcome when a player does not lock a choice before the deadline. */
export function forfeitOutcome(who: Forfeit): Outcome {
  return who === "shooter" ? "miss" : "goal";
}

export function applyKick(state: MatchState, kick: KickRecord, rules: Ruleset = RULESET_V1): MatchState {
  const slot = nextSlot(state, rules);
  if (!slot) throw new Error("match is finished");
  if (kick.index !== slot.index || kick.shooter !== slot.shooter || kick.keeper !== slot.keeper) {
    throw new Error(`kick ${kick.index} does not match expected slot ${slot.index}`);
  }
  return { ...state, kicks: [...state.kicks, kick] };
}
