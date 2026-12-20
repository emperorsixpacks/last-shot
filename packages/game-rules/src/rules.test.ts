import { describe, expect, it } from "vitest";
import {
  POWERS,
  RULESET_V1,
  ZONES,
  applyKick,
  createMatch,
  deriveKickRandoms,
  forfeitOutcome,
  matchStatus,
  nextSlot,
  resolveKick,
  scoreOf,
  seededRng,
  slotFor,
  botShot,
  botDive,
  type KickRecord,
  type MatchState,
  type Outcome,
  type Zone,
} from "./index";

describe("resolveKick", () => {
  it("covers every branch for every power/zone pair", () => {
    for (const power of POWERS) {
      const { missBps, saveBps } = RULESET_V1.powers[power];
      for (const zone of ZONES) {
        for (const keeperZone of ZONES) {
          const input = { zone, power, keeperZone };
          // missRoll below threshold -> miss regardless of keeper
          expect(resolveKick(RULESET_V1, input, { missRoll: missBps - 1, saveRoll: 0 })).toBe("miss");
          // at threshold the shot is valid
          const valid = resolveKick(RULESET_V1, input, { missRoll: missBps, saveRoll: saveBps - 1 });
          expect(valid).toBe(zone === keeperZone ? "save" : "goal");
          // keeper right but save roll fails -> goal
          expect(resolveKick(RULESET_V1, input, { missRoll: missBps, saveRoll: saveBps })).toBe("goal");
        }
      }
    }
  });

  it("rejects out-of-range rolls and unknown inputs", () => {
    const input = { zone: "C", power: "driven", keeperZone: "C" } as const;
    expect(() => resolveKick(RULESET_V1, input, { missRoll: -1, saveRoll: 0 })).toThrow(RangeError);
    expect(() => resolveKick(RULESET_V1, input, { missRoll: 0, saveRoll: 10_000 })).toThrow(RangeError);
    expect(() => resolveKick(RULESET_V1, input, { missRoll: 1.5, saveRoll: 0 })).toThrow(RangeError);
    expect(() => resolveKick(RULESET_V1, { ...input, zone: "X" as Zone }, { missRoll: 0, saveRoll: 0 })).toThrow();
  });
});

describe("deriveKickRandoms", () => {
  const seed = new Uint8Array(32).map((_, i) => i);

  it("is deterministic and in range", () => {
    const a = deriveKickRandoms(seed, 3);
    const b = deriveKickRandoms(seed, 3);
    expect(a).toEqual(b);
    for (const v of [a.missRoll, a.saveRoll]) {
      expect(Number.isInteger(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(10_000);
    }
  });

  it("is domain separated by kick index and by label", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const r = deriveKickRandoms(seed, i);
      seen.add(`${i}:${r.missRoll}:${r.saveRoll}`);
    }
    expect(seen.size).toBe(20);
    const r = deriveKickRandoms(seed, 0);
    expect(r.missRoll === r.saveRoll).toBe(false);
  });

  it("rejects bad seed length", () => {
    expect(() => deriveKickRandoms(new Uint8Array(31), 0)).toThrow(RangeError);
  });

  // Pinned vector: Rust must reproduce exactly this (LS-022/025 cross-language fixture).
  it("matches the pinned cross-language vector", () => {
    expect(deriveKickRandoms(seed, 0)).toMatchInlineSnapshot(`
      {
        "missRoll": 9235,
        "saveRoll": 9410,
      }
    `);
  });
});

describe("simulated rates (sanity only, not a fairness proof)", () => {
  it("is close to the ruleset for exact-zone shots", () => {
    const N = 20_000;
    for (const power of POWERS) {
      const counts: Record<Outcome, number> = { goal: 0, save: 0, miss: 0 };
      for (let i = 0; i < N; i++) {
        const seed = new Uint8Array(32);
        new DataView(seed.buffer).setUint32(0, i, true);
        const rolls = deriveKickRandoms(seed, 0);
        counts[resolveKick(RULESET_V1, { zone: "TL", power, keeperZone: "TL" }, rolls)]++;
      }
      const { missBps, saveBps } = RULESET_V1.powers[power];
      const pMiss = missBps / 10_000;
      const pSave = (1 - pMiss) * (saveBps / 10_000);
      expect(Math.abs(counts.miss / N - pMiss)).toBeLessThan(0.015);
      expect(Math.abs(counts.save / N - pSave)).toBeLessThan(0.015);
    }
  });
});

function kick(state: MatchState, outcome: Outcome): MatchState {
  const slot = nextSlot(state)!;
  const rec: KickRecord = {
    index: slot.index,
    shooter: slot.shooter,
    keeper: slot.keeper,
    zone: "C",
    power: "driven",
    keeperZone: "TL",
    outcome,
  };
  return applyKick(state, rec);
}

describe("match state machine", () => {
  it("gives each player the shooter role once per pair and alternates the first shooter", () => {
    const order = Array.from({ length: 8 }, (_, i) => slotFor(i).shooter).join("");
    expect(order).toBe("ABBAABBA");
    for (let p = 0; p < 10; p++) {
      const s = [slotFor(p * 2).shooter, slotFor(p * 2 + 1).shooter].sort().join("");
      expect(s).toBe("AB");
    }
  });

  it("plays full regulation with no early finish, equal attempts", () => {
    let m = createMatch({ shotsPerPlayer: 5 });
    // A scores everything and B nothing: still must play all 10 kicks.
    for (let i = 0; i < 10; i++) {
      expect(matchStatus(m).phase).toBe("in_progress");
      m = kick(m, nextSlot(m)!.shooter === "A" ? "goal" : "save");
    }
    const st = matchStatus(m);
    expect(st.phase).toBe("finished");
    if (st.phase === "finished") {
      expect(st.winner).toBe("A");
      expect(st.score).toEqual({ A: 5, B: 0 });
    }
    expect(nextSlot(m)).toBeNull();
    expect(() => kick(m, "goal")).toThrow();
  });

  it("goes to paired tiebreak and ends on the first unequal pair", () => {
    let m = createMatch({ shotsPerPlayer: 5 });
    for (let i = 0; i < 10; i++) m = kick(m, "goal");
    expect(matchStatus(m)).toMatchObject({ phase: "in_progress", stage: "tiebreak" });
    // tiebreak pair 1: both score -> continue
    m = kick(m, "goal");
    expect(matchStatus(m).phase).toBe("in_progress"); // mid-pair: never finish early
    m = kick(m, "goal");
    expect(matchStatus(m).phase).toBe("in_progress");
    // pair 2: first shooter scores, second misses -> finished after the pair
    const first = nextSlot(m)!.shooter;
    m = kick(m, "goal");
    expect(matchStatus(m).phase).toBe("in_progress");
    m = kick(m, "save");
    const st = matchStatus(m);
    expect(st.phase).toBe("finished");
    if (st.phase === "finished") expect(st.winner).toBe(first);
  });

  it("records a draw after the max number of tied tiebreak pairs", () => {
    let m = createMatch({ shotsPerPlayer: 5 });
    for (let i = 0; i < 10; i++) m = kick(m, "goal");
    for (let i = 0; i < RULESET_V1.maxTiebreakPairs * 2; i++) m = kick(m, "goal");
    const st = matchStatus(m);
    expect(st).toMatchObject({ phase: "finished", winner: "draw" });
    expect(scoreOf(m).A).toBe(scoreOf(m).B);
  });

  it("rejects kicks for the wrong slot", () => {
    const m = createMatch({ shotsPerPlayer: 5 });
    expect(() =>
      applyKick(m, { index: 1, shooter: "B", keeper: "A", zone: "C", power: "driven", keeperZone: "C", outcome: "goal" }),
    ).toThrow();
  });

  it("forfeit outcomes: inactive striker scores nothing, inactive keeper concedes", () => {
    expect(forfeitOutcome("shooter")).toBe("miss");
    expect(forfeitOutcome("keeper")).toBe("goal");
  });
});

describe("bot", () => {
  it("is deterministic under a seeded rng and returns valid choices", () => {
    const a = seededRng(42);
    const b = seededRng(42);
    for (let i = 0; i < 50; i++) {
      expect(botShot(a)).toEqual(botShot(b));
      expect(ZONES).toContain(botDive(a));
      botDive(b);
    }
  });
});
