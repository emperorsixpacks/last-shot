import type { Power, Zone } from "@last-shot/game-rules";

export const ZONE_LABEL: Record<Zone, string> = {
  TL: "Top left",
  TR: "Top right",
  BL: "Bottom left",
  BR: "Bottom right",
  C: "Centre",
};

/** Keyboard 1-5 follows ZONES order. */
export const KEY_TO_ZONE: Record<string, Zone> = { "1": "TL", "2": "TR", "3": "BL", "4": "BR", "5": "C" };

export const POWER_LABEL: Record<Power, string> = {
  controlled: "Controlled",
  driven: "Driven",
  blasted: "Blasted",
};
