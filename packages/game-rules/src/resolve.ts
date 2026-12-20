import { BPS, type Ruleset } from "./ruleset";
import { POWERS, ZONES, type Outcome, type Power, type Zone } from "./types";

export interface KickInput {
  zone: Zone;
  power: Power;
  keeperZone: Zone;
}

/** Two independent uniform integers in [0, 10_000). */
export interface KickRandoms {
  missRoll: number;
  saveRoll: number;
}

function assertRoll(name: string, v: number) {
  if (!Number.isInteger(v) || v < 0 || v >= BPS) {
    throw new RangeError(`${name} must be an integer in [0, ${BPS}), got ${v}`);
  }
}

/**
 * Authoritative kick resolution: miss first, then exact-zone save, otherwise goal.
 * Non-matching keeper zones can never save (MVP rule).
 * The renderer must never decide or alter this result.
 */
export function resolveKick(rules: Ruleset, input: KickInput, rolls: KickRandoms): Outcome {
  if (!ZONES.includes(input.zone)) throw new RangeError(`bad zone ${input.zone}`);
  if (!ZONES.includes(input.keeperZone)) throw new RangeError(`bad keeper zone ${input.keeperZone}`);
  if (!POWERS.includes(input.power)) throw new RangeError(`bad power ${input.power}`);
  assertRoll("missRoll", rolls.missRoll);
  assertRoll("saveRoll", rolls.saveRoll);

  const p = rules.powers[input.power];
  if (rolls.missRoll < p.missBps) return "miss";
  if (input.keeperZone === input.zone && rolls.saveRoll < p.saveBps) return "save";
  return "goal";
}
