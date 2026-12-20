import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { POWERS, RULESET_V1, ZONES, commitMove, deriveKickRandoms, resolveKick, slotFor, zoneIndex, powerIndex } from "./index";

const FILE = resolve(dirname(fileURLToPath(import.meta.url)), "../../../tests/fixtures/vectors.json");
const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");

function build() {
  const seeds = [
    Uint8Array.from({ length: 32 }, (_, i) => i),
    new Uint8Array(32),
    new Uint8Array(32).fill(0xff),
  ];
  const randoms = seeds.flatMap((seed) =>
    Array.from({ length: 26 }, (_, kick) => ({ seed: hex(seed), kick, ...deriveKickRandoms(seed, kick) })),
  );

  const resolve_ = [] as { zone: number; power: number; keeper: number; missRoll: number; saveRoll: number; outcome: number }[];
  const OUT = { goal: 0, save: 1, miss: 2 } as const;
  for (const power of POWERS) {
    const { missBps, saveBps } = RULESET_V1.powers[power];
    const rolls = [
      [0, 0], [missBps - 1, 0], [missBps, saveBps - 1], [missBps, saveBps], [9999, 9999],
    ] as const;
    for (const zone of ZONES) for (const keeper of ZONES) for (const [missRoll, saveRoll] of rolls) {
      resolve_.push({
        zone: zoneIndex(zone), power: powerIndex(power), keeper: zoneIndex(keeper), missRoll, saveRoll,
        outcome: OUT[resolveKick(RULESET_V1, { zone, power, keeperZone: keeper }, { missRoll, saveRoll })],
      });
    }
  }

  const match = Uint8Array.from({ length: 32 }, (_, i) => 255 - i);
  const salt = Uint8Array.from({ length: 32 }, (_, i) => (i * 7 + 3) & 0xff);
  const commitments = [
    { kick: 0, role: 0, zone: 0, power: 0 },
    { kick: 0, role: 1, zone: 4, power: 0 },
    { kick: 7, role: 0, zone: 3, power: 2 },
    { kick: 25, role: 1, zone: 2, power: 0 },
  ].map((c) => ({
    match: hex(match), salt: hex(salt), ...c,
    hash: hex(
      commitMove(
        match, c.kick,
        c.role === 0 ? { role: "shooter", zone: ZONES[c.zone]!, power: POWERS[c.power]! } : { role: "keeper", zone: ZONES[c.zone]! },
        salt,
      ),
    ),
  }));

  const slots = Array.from({ length: 26 }, (_, i) => ({ index: i, shooter: slotFor(i).shooter === "A" ? 0 : 1 }));
  return { ruleset: 1, randoms, resolve: resolve_, commitments, slots };
}

describe("cross-language fixtures", () => {
  it("match the committed vectors.json (set UPDATE_FIXTURES=1 to regenerate)", () => {
    const next = JSON.stringify(build(), null, 1) + "\n";
    if (process.env.UPDATE_FIXTURES === "1" || !existsSync(FILE)) {
      mkdirSync(dirname(FILE), { recursive: true });
      writeFileSync(FILE, next);
    }
    expect(readFileSync(FILE, "utf8")).toBe(next);
  });

  it("commitments differ when any bound field differs", () => {
    const m = new Uint8Array(32), s = new Uint8Array(32);
    const base = hex(commitMove(m, 0, { role: "keeper", zone: "C" }, s));
    expect(hex(commitMove(m, 1, { role: "keeper", zone: "C" }, s))).not.toBe(base);
    expect(hex(commitMove(m, 0, { role: "keeper", zone: "TL" }, s))).not.toBe(base);
    expect(hex(commitMove(new Uint8Array(32).fill(1), 0, { role: "keeper", zone: "C" }, s))).not.toBe(base);
    expect(hex(commitMove(m, 0, { role: "keeper", zone: "C" }, new Uint8Array(32).fill(1)))).not.toBe(base);
    expect(() => commitMove(m, 0, { role: "keeper", zone: "C" }, new Uint8Array(5))).toThrow(RangeError);
  });
});
