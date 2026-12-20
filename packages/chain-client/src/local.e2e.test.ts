// Runs the compiled SBF program on a local solana-test-validator.
// Enable with LOCAL_E2E=1 (the validator must be running on 127.0.0.1:8899 with the program loaded).
import { Connection, Keypair, PublicKey, Transaction, TransactionInstruction, sendAndConfirmTransaction, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { commitMove, randomSalt } from "@last-shot/game-rules";
import idl from "../idl/last_shot.json";
import {
  PHASE, advanceTimeoutIx, delegateMatchIx, requestRandomnessIx, commitMoveIx, createMatchIx, createSessionIx, decodeMatch, findMatchPda, findSessionPda,
  joinMatchIx, revealMoveIx, revokeSessionIx, startMatchIx,
} from "./index";

const PID = new PublicKey(idl.address);
const conn = new Connection("http://127.0.0.1:8899", "confirmed");

async function fund(k: Keypair) {
  const sig = await conn.requestAirdrop(k.publicKey, 5 * LAMPORTS_PER_SOL);
  await conn.confirmTransaction(sig, "confirmed");
}
async function send(ixs: TransactionInstruction[], signers: Keypair[]) {
  const sig = await sendAndConfirmTransaction(conn, new Transaction().add(...ixs), signers, { commitment: "confirmed" });
  const tx = await conn.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  return tx?.meta?.computeUnitsConsumed ?? -1;
}
const state = async (g: PublicKey) => decodeMatch((await conn.getAccountInfo(g))!.data);
async function expectFail(p: Promise<unknown>, code: string) {
  await expect(p).rejects.toThrow(new RegExp(code));
}

describe.skipIf(!process.env.LOCAL_E2E)("program on local validator", () => {
  it("plays commit/reveal with a session key, enforces rules, and times out", async () => {
    const a = Keypair.generate(), b = Keypair.generate(), sess = Keypair.generate(), stranger = Keypair.generate();
    await Promise.all([a, b, sess, stranger].map(fund));
    const nonce = BigInt(Date.now());
    const [game] = findMatchPda(a.publicKey, nonce, PID);
    const cu: Record<string, number> = {};

    cu.create = await send([createMatchIx(PID, a.publicKey, game, nonce, 5)], [a]);
    expect((await state(game)).phase).toBe(PHASE.Waiting);
    cu.join = await send([joinMatchIx(PID, b.publicKey, game)], [b]);
    expect((await state(game)).phase).toBe(PHASE.Joined);

    // session: only a player may authorise, and its power is bounded
    const now = Math.floor(Date.now() / 1000);
    await expectFail(send([createSessionIx(PID, stranger.publicKey, game, sess.publicKey, BigInt(now + 600))], [stranger]), "NotAPlayer|0x");
    await expectFail(send([createSessionIx(PID, a.publicKey, game, sess.publicKey, BigInt(now + 7 * 3600))], [a]), "BadSessionExpiry|0x");
    cu.session = await send([createSessionIx(PID, a.publicKey, game, sess.publicKey, BigInt(now + 3600))], [a]);
    const [tok] = findSessionPda(PID, game, sess.publicKey);

    // a stranger cannot act, even naming the session token
    await expectFail(send([startMatchIx(PID, stranger.publicKey, game)], [stranger]), "NotAPlayer|0x");
    await expectFail(send([startMatchIx(PID, stranger.publicKey, game, tok)], [stranger]), "BadSession|Constraint|0x");

    cu.start = await send([startMatchIx(PID, sess.publicKey, game, tok)], [sess, ]);
    const g1 = await state(game);
    expect(g1.phase).toBe(PHASE.Commit);

    // kick 0: A shoots, B keeps. A commits through the session key.
    const sa = randomSalt(), sb = randomSalt();
    const ca = commitMove(game.toBytes(), 0, { role: "shooter", zone: "TL", power: "driven" }, sa);
    const cb = commitMove(game.toBytes(), 0, { role: "keeper", zone: "BR" }, sb);
    cu.commitA = await send([commitMoveIx(PID, sess.publicKey, game, ca, tok)], [sess]);
    await expectFail(send([commitMoveIx(PID, a.publicKey, game, ca)], [a]), "AlreadyCommitted|0x");
    // revealing before both have committed is refused
    await expectFail(send([revealMoveIx(PID, a.publicKey, game, 0, 1, sa)], [a]), "WrongPhase|0x");
    cu.commitB = await send([commitMoveIx(PID, b.publicKey, game, cb)], [b]);
    expect((await state(game)).phase).toBe(PHASE.Reveal);

    // wrong salt is rejected; right values accepted
    await expectFail(send([revealMoveIx(PID, b.publicKey, game, 3, 0, sa)], [b]), "CommitmentMismatch|0x");
    cu.revealA = await send([revealMoveIx(PID, sess.publicKey, game, 0, 1, sa, tok)], [sess]);
    cu.revealB = await send([revealMoveIx(PID, b.publicKey, game, 3, 0, sb)], [b]);
    expect((await state(game)).phase).toBe(PHASE.Randomness);

    // revoke closes the token; the key can no longer act
    await send([revokeSessionIx(PID, a.publicKey, tok)], [a]);
    expect(await conn.getAccountInfo(tok)).toBeNull();
    console.log("compute units:", cu);
  }, 60_000);

  it("a silent opponent forfeits after the commit window", async () => {
    const a = Keypair.generate(), b = Keypair.generate();
    await Promise.all([a, b].map(fund));
    const nonce = BigInt(Date.now()) + 1n;
    const [game] = findMatchPda(a.publicKey, nonce, PID);
    await send([createMatchIx(PID, a.publicKey, game, nonce, 5)], [a]);
    await send([joinMatchIx(PID, b.publicKey, game)], [b]);
    await send([startMatchIx(PID, a.publicKey, game)], [a]);
    const sa = randomSalt();
    await send([commitMoveIx(PID, a.publicKey, game, commitMove(game.toBytes(), 0, { role: "shooter", zone: "C", power: "blasted" }, sa))], [a]);
    await expectFail(send([advanceTimeoutIx(PID, a.publicKey, game)], [a]), "TooEarly|0x");
    await new Promise((r) => setTimeout(r, 10_000));
    await send([advanceTimeoutIx(PID, a.publicKey, game)], [a]);
    const g = await state(game);
    expect(g.kick + g.history.length).toBeGreaterThan(0);
  }, 60_000);

  it("delegation moves the match account to the delegation program (needs cloned DLP)", async () => {
    const a = Keypair.generate(), b = Keypair.generate();
    await Promise.all([a, b].map(fund));
    const nonce = BigInt(Date.now()) + 2n;
    const [game] = findMatchPda(a.publicKey, nonce, PID);
    await send([createMatchIx(PID, a.publicKey, game, nonce, 5)], [a]);
    await expectFail(send([delegateMatchIx(PID, a.publicKey, game)], [a]), "WrongPhase|0x"); // not joined yet
    await send([joinMatchIx(PID, b.publicKey, game)], [b]);
    const cu = await send([delegateMatchIx(PID, a.publicKey, game)], [a]);
    const info = (await conn.getAccountInfo(game))!;
    expect(info.owner.toBase58()).toBe("DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh");
    console.log("delegate CU:", cu);
  }, 60_000);

  // The ephemeral oracle queue is owned by the delegation program on devnet (it is delegated into the ER),
  // so the VRF program rejects it on a base-layer validator ("Invalid account owner"). This request can only
  // be exercised against an ER. Kept as the script to run there.
  it.skip("requests VRF randomness once, and refuses a second request (ER only)", async () => {
    const a = Keypair.generate(), b = Keypair.generate();
    await Promise.all([a, b].map(fund));
    const nonce = BigInt(Date.now()) + 3n;
    const [game] = findMatchPda(a.publicKey, nonce, PID);
    await send([createMatchIx(PID, a.publicKey, game, nonce, 5)], [a]);
    await send([joinMatchIx(PID, b.publicKey, game)], [b]);
    await send([startMatchIx(PID, a.publicKey, game)], [a]);
    await expectFail(send([requestRandomnessIx(PID, a.publicKey, game)], [a]), "WrongPhase|0x");
    const sa = randomSalt(), sb = randomSalt();
    await send([commitMoveIx(PID, a.publicKey, game, commitMove(game.toBytes(), 0, { role: "shooter", zone: "TL", power: "driven" }, sa))], [a]);
    await send([commitMoveIx(PID, b.publicKey, game, commitMove(game.toBytes(), 0, { role: "keeper", zone: "BR" }, sb))], [b]);
    await send([revealMoveIx(PID, a.publicKey, game, 0, 1, sa)], [a]);
    await send([revealMoveIx(PID, b.publicKey, game, 3, 0, sb)], [b]);
    const cu = await send([requestRandomnessIx(PID, a.publicKey, game)], [a]);
    expect((await state(game)).vrfRequested).toBe(true);
    await expectFail(send([requestRandomnessIx(PID, a.publicKey, game)], [a]), "AlreadyRequested|0x");
    console.log("request CU:", cu);
  }, 60_000);
});
