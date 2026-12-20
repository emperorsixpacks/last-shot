import type { Zone } from "@last-shot/game-rules";

export const W = 900;
export const H = 640;

export const GOAL = { left: 270, right: 630, top: 190, bottom: 340 } as const;

/** Single coordinate system shared by shooter and keeper: viewer's left/right, facing the goal. */
export const ZONE_CENTER: Record<Zone, { x: number; y: number }> = {
  TL: { x: 335, y: 232 },
  TR: { x: 565, y: 232 },
  BL: { x: 335, y: 306 },
  BR: { x: 565, y: 306 },
  C: { x: 450, y: 268 },
};

export const ZONE_RADIUS = 54;
export const BALL_SPOT = { x: 450, y: 545 } as const;

export const COLORS = {
  bg: 0x07120f,
  surface: 0x10231e,
  accent: 0x68f5c2,
  info: 0x9dccff,
  goal: 0x62e8a4,
  save: 0xffd078,
  miss: 0xff8290,
  fg: 0xf3f8f5,
} as const;
