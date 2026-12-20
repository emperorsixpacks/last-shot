import { PublicKey } from "@solana/web3.js";
import { sha256 } from "@noble/hashes/sha2.js";

export const PHASE = { Waiting: 0, Joined: 1, Commit: 2, Reveal: 3, Randomness: 4, Finished: 5, Cancelled: 6 } as const;
export const WINNER = { A: 0, B: 1, Draw: 2, None: 255 } as const;
export const END_REASON = { None: 0, Completed: 1, Abandoned: 2, OracleTimeout: 3, Inactivity: 4 } as const;
export const NO_VALUE = 255;
export const MAX_KICKS = 26;
export const ACCOUNT_SIZE = 8 + 32 + 32 + 8 + 5 + 2 + 8 + 64 + 2 + 4 + 2 + 2 + 1 + 2 + MAX_KICKS * 6 + 8 + 32 + 1;

export const MATCH_DISCRIMINATOR = Buffer.from(sha256(new TextEncoder().encode("account:Match")).slice(0, 8));

export interface KickRecord {
  shooter: number;
  zone: number;
  power: number;
  keeperZone: number;
  outcome: number;
  flags: number;
}

export interface MatchAccount {
  creator: PublicKey;
  opponent: PublicKey;
  nonce: bigint;
  bump: number;
  shotsPerPlayer: number;
  ruleset: number;
  phase: number;
  kick: number;
  score: [number, number];
  deadline: bigint;
  commits: [Uint8Array, Uint8Array];
  committed: [boolean, boolean];
  reveals: [[number, number], [number, number]];
  revealed: [boolean, boolean];
  inactiveStreak: [number, number];
  vrfRequested: boolean;
  winner: number;
  endReason: number;
  /** Per-player stake in token base units; 0 = unstaked. */
  stake: bigint;
  mint: PublicKey;
  paid: boolean;
  /** Only the kicks played so far. */
  history: KickRecord[];
}

/** Decodes the `Match` account exactly as Rust serializes it (Borsh, fields in declaration order). */
export function decodeMatch(data: Uint8Array): MatchAccount {
  if (data.length < ACCOUNT_SIZE) throw new RangeError(`account too small: ${data.length} < ${ACCOUNT_SIZE}`);
  const buf = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  if (!buf.subarray(0, 8).equals(MATCH_DISCRIMINATOR)) throw new Error("not a Match account");
  let o = 8;
  const u8 = () => buf[o++]!;
  const bool = () => u8() !== 0;
  const key = () => new PublicKey(buf.subarray((o += 32) - 32, o));
  const bytes = (n: number) => Uint8Array.from(buf.subarray((o += n) - n, o));

  const creator = key();
  const opponent = key();
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const nonce = dv.getBigUint64(o, true); o += 8;
  const bump = u8(), shotsPerPlayer = u8(), ruleset = u8(), phase = u8(), kick = u8();
  const score: [number, number] = [u8(), u8()];
  const deadline = dv.getBigInt64(o, true); o += 8;
  const commits: [Uint8Array, Uint8Array] = [bytes(32), bytes(32)];
  const committed: [boolean, boolean] = [bool(), bool()];
  const reveals: [[number, number], [number, number]] = [[u8(), u8()], [u8(), u8()]];
  const revealed: [boolean, boolean] = [bool(), bool()];
  const inactiveStreak: [number, number] = [u8(), u8()];
  const vrfRequested = bool();
  const winner = u8();
  const endReason = u8();
  const history: KickRecord[] = [];
  for (let i = 0; i < MAX_KICKS; i++) {
    const r = { shooter: u8(), zone: u8(), power: u8(), keeperZone: u8(), outcome: u8(), flags: u8() };
    if (i < kick) history.push(r);
  }
  const stake = dv.getBigUint64(o, true); o += 8;
  const mint = key();
  const paid = bool();
  return { creator, opponent, nonce, bump, shotsPerPlayer, ruleset, phase, kick, score, deadline, commits, committed, reveals, revealed, inactiveStreak, vrfRequested, winner, endReason, stake, mint, paid, history };
}
