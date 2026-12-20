// Staked-match escrow on a local solana-test-validator with a throwaway SPL mint.
// Run with LOCAL_E2E=1 (validator on 127.0.0.1:8899 with the program loaded).
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, TransactionInstruction, sendAndConfirmTransaction } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { commitMove, randomSalt } from "@last-shot/game-rules";
import idl from "../idl/last_shot.json";
import {
  PHASE, TOKEN_PROGRAM_ID, WINNER, advanceTimeoutIx, cancelStakedIx, commitMoveIx, createMatchIx, createStakedMatchIx, decodeMatch,
  findMatchPda, findVaultPda, joinMatchIx, joinStakedMatchIx, settleMatchIx, startMatchIx,
} from "./index";

const PID = new PublicKey(idl.address);
const conn = new Connection("http://127.0.0.1:8899", "confirmed");
const STAKE = 5_000_000n;

async function send(ixs: TransactionInstruction[], signers: Keypair[]) {
  await sendAndConfirmTransaction(conn, new Transaction().add(...ixs), signers, { commitment: "confirmed" });
}
async function fund(k: Keypair) {
  await conn.confirmTransaction(await conn.requestAirdrop(k.publicKey, 5 * LAMPORTS_PER_SOL), "confirmed");
}
const u64 = (n: bigint) => { const b = Buffer.alloc(8); new DataView(b.buffer, b.byteOffset, 8).setBigUint64(0, n, true); return b; };

async function makeMint(payer: Keypair) {
  const mint = Keypair.generate();
  const rent = await conn.getMinimumBalanceForRentExemption(82);
  await send([
    SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: mint.publicKey, lamports: rent, space: 82, programId: TOKEN_PROGRAM_ID }),
    new TransactionInstruction({ programId: TOKEN_PROGRAM_ID, keys: [{ pubkey: mint.publicKey, isSigner: false, isWritable: true }],
      data: Buffer.concat([Buffer.from([20, 6]), payer.publicKey.toBuffer(), Buffer.from([0])]) }), // InitializeMint2, 6 decimals, no freeze
  ], [payer, mint]);
  return mint;
}
async function makeToken(payer: Keypair, mint: PublicKey, owner: PublicKey, amount: bigint, mintAuth?: Keypair) {
  const acct = Keypair.generate();
  const rent = await conn.getMinimumBalanceForRentExemption(165);
  const ixs = [
    SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: acct.publicKey, lamports: rent, space: 165, programId: TOKEN_PROGRAM_ID }),
    new TransactionInstruction({ programId: TOKEN_PROGRAM_ID, keys: [{ pubkey: acct.publicKey, isSigner: false, isWritable: true }, { pubkey: mint, isSigner: false, isWritable: false }],
      data: Buffer.concat([Buffer.from([18]), owner.toBuffer()]) }), // InitializeAccount3
  ];
  if (amount > 0n) ixs.push(new TransactionInstruction({ programId: TOKEN_PROGRAM_ID,
    keys: [{ pubkey: mint, isSigner: false, isWritable: true }, { pubkey: acct.publicKey, isSigner: false, isWritable: true }, { pubkey: mintAuth!.publicKey, isSigner: true, isWritable: false }],
    data: Buffer.concat([Buffer.from([7]), u64(amount)]) }));
  await send(ixs, [payer, acct, ...(amount > 0n ? [mintAuth!] : [])]);
  return acct.publicKey;
}
const bal = async (a: PublicKey) => BigInt((await conn.getTokenAccountBalance(a)).value.amount);
const state = async (g: PublicKey) => decodeMatch((await conn.getAccountInfo(g))!.data);
const fails = (p: Promise<unknown>, re: RegExp) => expect(p).rejects.toThrow(re);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function setup() {
  const payer = Keypair.generate(), a = Keypair.generate(), b = Keypair.generate();
  await Promise.all([payer, a, b].map(fund));
  const mint = await makeMint(payer);
  const ta = await makeToken(payer, mint.publicKey, a.publicKey, 20_000_000n, payer);
  const tb = await makeToken(payer, mint.publicKey, b.publicKey, 20_000_000n, payer);
  const nonce = BigInt(Date.now()) + BigInt(Math.floor(Math.random() * 1e6));
  const [game] = findMatchPda(a.publicKey, nonce, PID);
  const [vault] = findVaultPda(game, PID);
  return { payer, a, b, mint, ta, tb, nonce, game, vault };
}

describe.skipIf(!process.env.LOCAL_E2E)("staked escrow on local validator", () => {
  it("locks both stakes, blocks unpaid joins, and refunds a cancelled match once", async () => {
    const { a, b, mint, ta, tb, nonce, game, vault } = await setup();
    await send([createStakedMatchIx(PID, a.publicKey, game, nonce, 5, STAKE, mint.publicKey, ta)], [a]);
    expect(await bal(vault)).toBe(STAKE);
    expect(await bal(ta)).toBe(15_000_000n);
    const g0 = await state(game);
    expect(g0.stake).toBe(STAKE);
    expect(g0.mint.equals(mint.publicKey)).toBe(true);

    await fails(send([joinMatchIx(PID, b.publicKey, game)], [b]), /0x|StakeRequired/); // cannot skip paying
    await fails(send([joinStakedMatchIx(PID, b.publicKey, game, ta)], [b]), /0x|owner|Constraint/); // someone else's token account
    await send([joinStakedMatchIx(PID, b.publicKey, game, tb)], [b]);
    expect(await bal(vault)).toBe(STAKE * 2n);
    expect(await bal(tb)).toBe(15_000_000n);
    expect((await state(game)).phase).toBe(PHASE.Joined);

    await fails(send([settleMatchIx(PID, a.publicKey, game, ta, tb)], [a]), /0x|NotFinished/); // not over
    await send([startMatchIx(PID, a.publicKey, game)], [a]);
    await wait(9500); // neither player acts: the match cancels
    await send([advanceTimeoutIx(PID, a.publicKey, game)], [a]);
    const g1 = await state(game);
    expect(g1.phase).toBe(PHASE.Cancelled);

    await fails(send([settleMatchIx(PID, a.publicKey, game, tb, ta)], [a]), /0x|Constraint|owner/); // swapped accounts refused
    await send([settleMatchIx(PID, a.publicKey, game, ta, tb)], [a]);
    expect(await bal(ta)).toBe(20_000_000n);
    expect(await bal(tb)).toBe(20_000_000n);
    expect(await bal(vault)).toBe(0n);
    expect((await state(game)).paid).toBe(true);
    await fails(send([settleMatchIx(PID, b.publicKey, game, ta, tb)], [b]), /0x|AlreadyPaid/);
  }, 90_000);

  it("pays the whole pot to the player whose opponent goes silent", async () => {
    const { a, b, mint, ta, tb, nonce, game, vault } = await setup();
    await send([createStakedMatchIx(PID, a.publicKey, game, nonce, 5, STAKE, mint.publicKey, ta)], [a]);
    await send([joinStakedMatchIx(PID, b.publicKey, game, tb)], [b]);
    await send([startMatchIx(PID, a.publicKey, game)], [a]);
    // A plays; B never commits. Two missed kicks in a row forfeit B.
    for (let i = 0; i < 6; i++) {
      const g = await state(game);
      if (g.phase >= PHASE.Finished) break;
      if (g.phase === PHASE.Commit && !g.committed[g.kick % 2 === 0 ? 0 : 1] && false) break;
      const slotShooterA = (Math.floor(g.kick / 2) % 2 === 0 ? g.kick % 2 === 0 : g.kick % 2 === 1);
      const role = slotShooterA ? 0 : 1;
      if (g.phase === PHASE.Commit && !g.committed[role]) {
        const choice = slotShooterA ? ({ role: "shooter", zone: "TL", power: "driven" } as const) : ({ role: "keeper", zone: "C" } as const);
        await send([commitMoveIx(PID, a.publicKey, game, commitMove(game.toBytes(), g.kick, choice, randomSalt()))], [a]);
      }
      await wait(9000);
      await send([advanceTimeoutIx(PID, a.publicKey, game)], [a]).catch(() => {});
    }
    const g = await state(game);
    expect(g.phase).toBe(PHASE.Finished);
    expect(g.winner).toBe(WINNER.A);
    await send([settleMatchIx(PID, b.publicKey, game, ta, tb)], [b]);
    expect(await bal(ta)).toBe(25_000_000n); // 15 left after staking + 10 pot
    expect(await bal(tb)).toBe(15_000_000n);
    expect(await bal(vault)).toBe(0n);
  }, 120_000);

  it("returns the stake when an unjoined staked match is cancelled", async () => {
    const { a, mint, ta, nonce, game, vault } = await setup();
    await send([createStakedMatchIx(PID, a.publicKey, game, nonce, 10, STAKE, mint.publicKey, ta)], [a]);
    await fails(send([createMatchIx(PID, a.publicKey, game, nonce, 5)], [a]), /already in use|0x/);
    await send([cancelStakedIx(PID, a.publicKey, game, ta)], [a]);
    expect(await bal(ta)).toBe(20_000_000n);
    expect(await conn.getAccountInfo(game)).toBeNull();
    expect(await conn.getAccountInfo(vault)).toBeNull();
  }, 60_000);
});
