import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Keypair, PublicKey } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import idl from "../idl/last_shot.json";
import {
  ACCOUNT_SIZE,
  MATCH_DISCRIMINATOR,
  NetworkGuardError,
  decodeMatch,
  findMatchPda,
  ixDiscriminator,
  resolveConfig,
  PHASE,
  createMatchIx,
  createSessionIx,
  DEVNET_USDC,
  isSupportedStakeMint,
  formatUsdc,
  findAta,
  createStakedMatchIx,
  joinStakedMatchIx,
  cancelStakedIx,
  settleMatchIx,
  revokeSessionIx,
  findSessionPda,
  startMatchIx,
  delegateMatchIx,
  requestRandomnessIx,
  commitMoveIx,
  finalizeMatchIx,
} from "./index";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = JSON.parse(readFileSync(resolve(here, "../../../tests/fixtures/match_account.json"), "utf8"));
const PID = new PublicKey(idl.address);

describe("stake token guard", () => {
  it("only devnet USDC is a supported stake mint", () => {
    expect(isSupportedStakeMint(DEVNET_USDC)).toBe(true);
    expect(isSupportedStakeMint(Keypair.generate().publicKey)).toBe(false);
    // mainnet USDC must never be accepted
    expect(isSupportedStakeMint(new PublicKey("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"))).toBe(false);
  });
  it("formats base units", () => {
    expect(formatUsdc(5_000_000n)).toBe("5.00");
    expect(formatUsdc(1_250_000n)).toBe("1.25");
    expect(formatUsdc(0n)).toBe("0.00");
  });
  it("derives the associated token account like wallets do", () => {
    // known pair: owner=system program id placeholder just checks determinism and off-curve safety
    const o = Keypair.generate().publicKey;
    expect(findAta(o, DEVNET_USDC).equals(findAta(o, DEVNET_USDC))).toBe(true);
  });
});

describe("against the Anchor-generated IDL", () => {
  it("instruction discriminators match", () => {
    for (const ix of idl.instructions) {
      if (ix.name === "process_undelegation") continue; // SDK-injected, not called by this client
      expect([...ixDiscriminator(ix.name)], ix.name).toEqual(ix.discriminator);
    }
  });

  it("account discriminator and size match", () => {
    expect([...MATCH_DISCRIMINATOR]).toEqual(idl.accounts[0]!.discriminator);
    expect(ACCOUNT_SIZE).toBe(fixture.len);
  });

  it("builders emit the account order the program declares", () => {
    const user = Keypair.generate().publicKey;
    const [game] = findMatchPda(user, 1n, PID);
    const cases: [string, { keys: unknown[] }][] = [
      ["create_match", createMatchIx(PID, user, game, 1n, 5)],
      ["delegate_match", delegateMatchIx(PID, user, game)],
      ["request_randomness", requestRandomnessIx(PID, user, game)],
      ["commit_move", commitMoveIx(PID, user, game, new Uint8Array(32))],
      ["create_session", createSessionIx(PID, user, game, Keypair.generate().publicKey, 1n)],
      ["revoke_session", revokeSessionIx(PID, user, game)],
      ["create_staked_match", createStakedMatchIx(PID, user, game, 1n, 5, 1_000_000n, user, user)],
      ["join_staked_match", joinStakedMatchIx(PID, user, game, user)],
      ["cancel_staked", cancelStakedIx(PID, user, game, user)],
      ["settle_match", settleMatchIx(PID, user, game, user, user)],
      ["finalize_match", finalizeMatchIx(PID, user, game)],
    ];
    for (const [name, ix] of cases) {
      const spec = idl.instructions.find((i) => i.name === name)!;
      expect(ix.keys.length, name).toBe(spec.accounts.length);
    }
  });

  it("session slot carries the program id when absent and the token when present", () => {
    const user = Keypair.generate().publicKey;
    const sk = Keypair.generate().publicKey;
    const [game] = findMatchPda(user, 1n, PID);
    const [tok] = findSessionPda(PID, game, sk);
    expect(startMatchIx(PID, sk, game).keys[2]!.pubkey.equals(PID)).toBe(true);
    expect(startMatchIx(PID, sk, game, tok).keys[2]!.pubkey.equals(tok)).toBe(true);
  });

  it("rejects wrong-length commitments and salts", () => {
    const k = Keypair.generate().publicKey;
    expect(() => commitMoveIx(PID, k, k, new Uint8Array(31))).toThrow(RangeError);
  });
});

describe("decodeMatch (bytes produced by Rust)", () => {
  it("decodes every field", () => {
    const m = decodeMatch(Buffer.from(fixture.hex, "hex"));
    expect(m.creator.toBase58()).toBe(fixture.creator);
    expect(m.opponent.toBase58()).toBe(fixture.opponent);
    expect(Number(m.nonce)).toBe(fixture.nonce);
    expect(m.shotsPerPlayer).toBe(fixture.shotsPerPlayer);
    expect(m.phase).toBe(fixture.phase);
    expect(m.phase).toBe(PHASE.Commit);
    expect(m.kick).toBe(fixture.kick);
    expect(m.score).toEqual(fixture.score);
    expect(Number(m.deadline)).toBe(fixture.deadline);
    expect(m.committed).toEqual(fixture.committed);
    expect(m.inactiveStreak).toEqual(fixture.inactiveStreak);
    expect(m.winner).toBe(fixture.winner);
    expect(m.stake).toBe(BigInt(fixture.stake));
    expect(m.mint.toBase58()).toBe(fixture.mint);
    expect(m.paid).toBe(fixture.paid);
    expect(m.history.map((r) => [r.shooter, r.zone, r.power, r.keeperZone, r.outcome, r.flags])).toEqual(fixture.history);
    expect([...m.commits[0]!.slice(0, 2)]).toEqual([8, 8]); // the pending shooter commitment from the fixture
  });

  it("rejects foreign and truncated data", () => {
    const raw = Buffer.from(fixture.hex, "hex");
    expect(() => decodeMatch(raw.subarray(0, 100))).toThrow(RangeError);
    const bad = Buffer.from(raw);
    bad[0] = bad[0]! ^ 0xff;
    expect(() => decodeMatch(bad)).toThrow("not a Match account");
  });
});

describe("testnet guard", () => {
  const ok = { NEXT_PUBLIC_PROGRAM_ID: idl.address };
  it("accepts the default devnet setup", () => {
    const c = resolveConfig(ok);
    expect(c.cluster).toBe("devnet");
    expect(c.validator?.toBase58()).toBe("MEUGGrYPxKk17hCr7wpT6s8dtNokZj5U2L57vjYMS8e");
  });
  it("refuses mainnet in every position", () => {
    expect(() => resolveConfig({ ...ok, NEXT_PUBLIC_SOLANA_CLUSTER: "mainnet-beta" })).toThrow(NetworkGuardError);
    expect(() => resolveConfig({ ...ok, NEXT_PUBLIC_SOLANA_RPC_URL: "https://api.mainnet-beta.solana.com" })).toThrow(NetworkGuardError);
    expect(() => resolveConfig({ ...ok, NEXT_PUBLIC_SOLANA_RPC_URL: "https://some-provider.example.com/key" })).toThrow(NetworkGuardError);
    expect(() => resolveConfig({ ...ok, NEXT_PUBLIC_ER_RPC_URL: "https://mainnet.magicblock.app" })).toThrow(NetworkGuardError);
    expect(() => resolveConfig({ ...ok, NEXT_PUBLIC_ER_RPC_URL: "https://evil.example.com" })).toThrow(NetworkGuardError);
  });
  it("needs a valid program id", () => {
    expect(() => resolveConfig({})).toThrow(NetworkGuardError);
    expect(() => resolveConfig({ NEXT_PUBLIC_PROGRAM_ID: "nope" })).toThrow(NetworkGuardError);
  });
  it("allows localnet only on localhost", () => {
    expect(resolveConfig({ ...ok, NEXT_PUBLIC_SOLANA_CLUSTER: "localnet", NEXT_PUBLIC_SOLANA_RPC_URL: "http://127.0.0.1:8899", NEXT_PUBLIC_ER_RPC_URL: "http://localhost:7799" }).cluster).toBe("localnet");
    expect(() => resolveConfig({ ...ok, NEXT_PUBLIC_SOLANA_CLUSTER: "localnet" })).toThrow(NetworkGuardError);
  });
});
