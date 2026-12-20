export const ZONES = ["TL", "TR", "BL", "BR", "C"] as const;
export type Zone = (typeof ZONES)[number];

export const POWERS = ["controlled", "driven", "blasted"] as const;
export type Power = (typeof POWERS)[number];

export type Outcome = "goal" | "save" | "miss";
export type PlayerId = "A" | "B";

/** Why a kick had no real choices. `shooter` = striker timed out, `keeper` = keeper timed out. */
export type Forfeit = "shooter" | "keeper";

export interface KickRecord {
  index: number;
  shooter: PlayerId;
  keeper: PlayerId;
  /** null only when the striker forfeited. */
  zone: Zone | null;
  power: Power | null;
  /** null only when the keeper forfeited. */
  keeperZone: Zone | null;
  outcome: Outcome;
  forfeit?: Forfeit;
}

export interface MatchFormat {
  /** Kicks each player takes in regulation. 10 = standard, 5 = quick demo. */
  shotsPerPlayer: 5 | 10;
}
