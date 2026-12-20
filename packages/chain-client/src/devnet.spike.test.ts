// Live devnet + MagicBlock ER spike. Enable with DEVNET_SPIKE=1 and FUNDER=<path to devnet keypair json>.
import { readFileSync } from "node:fs";
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction, sendAndConfirmTransaction } from "@solana/web3.js";
import { describe, it } from "vitest";
import { commitMove, randomSalt, slotFor } from "@last-shot/game-rules";
import idl from "../idl/last_shot.json";
import {
  advanceTimeoutIx, commitMoveIx, createMatchIx, decodeMatch, delegateMatchIx, finalizeMatchIx, findMatchPda, joinMatchIx,
  requestRandomnessIx, revealMoveIx, startMatchIx,
} from "./index";

const PID = new PublicKey(idl.address);
const base = new Connection("https://api.devnet.solana.com", "confirmed");
const er = new Connection(process.env.ER_URL ?? "https://devnet-eu.magicblock.app", { commitment: "confirmed" });
import { appendFileSync } from "node:fs";
const log = (...a: unknown[]) => appendFileSync("/tmp/spike.log", a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ") + "\n");

async function send(c: Connection, ixs: TransactionInstruction[], signers: Keypair[], label: string) {
  const t0 = Date.now();
  try {
    const tx = new Transaction().add(...ixs);
    let sig: string;
    if (c === er) {
      // fast path: send, then poll signature status quickly (default confirm polling is slow)
      tx.feePayer = signers[0]!.publicKey;
      tx.recentBlockhash = (await c.getLatestBlockhash()).blockhash;
      tx.sign(...signers);
      sig = await c.sendRawTransaction(tx.serialize(), { skipPreflight: true });
      for (let i = 0; i < 100; i++) {
        const st = (await c.getSignatureStatuses([sig])).value[0];
        if (st) { if (st.err) throw new Error("tx error " + JSON.stringify(st.err)); break; }
        await wait(100);
      }
    } else sig = await sendAndConfirmTransaction(c, tx, signers, { commitment: "confirmed", skipPreflight: true });
    const r = await c.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
    log(label, "OK", Date.now() - t0, "ms", "err=", JSON.stringify(r?.meta?.err), "cu=", r?.meta?.computeUnitsConsumed, sig);
    return { ok: !r?.meta?.err, sig, logs: r?.meta?.logMessages };
  } catch (e) {
    log(label, "FAIL", Date.now() - t0, "ms", String((e as Error).message).slice(0, 400));
    return { ok: false, sig: "", logs: [] as string[] };
  }
}
function wait(ms: number) { return new Promise<void>((r) => setTimeout(r, ms)); }

describe.skipIf(!process.env.DEVNET_SPIKE)("devnet + ER", () => {
  it("create → join → delegate → play on ER → randomness → finalize", async () => {
    const funder = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(process.env.FUNDER!, "utf8"))));
    const a = Keypair.generate(), b = Keypair.generate();
    await send(base, [SystemProgram.transfer({ fromPubkey: funder.publicKey, toPubkey: a.publicKey, lamports: 3e8 }), SystemProgram.transfer({ fromPubkey: funder.publicKey, toPubkey: b.publicKey, lamports: 2e8 })], [funder], "fund");
    const nonce = BigInt(Date.now());
    const [game] = findMatchPda(a.publicKey, nonce, PID);
    log("match", game.toBase58());
    if (!(await send(base, [createMatchIx(PID, a.publicKey, game, nonce, 5)], [a], "create")).ok) return;
    if (!(await send(base, [joinMatchIx(PID, b.publicKey, game)], [b], "join")).ok) return;
    if (!(await send(base, [delegateMatchIx(PID, a.publicKey, game)], [a], "delegate")).ok) return;

    // wait for the ER to see the account
    let seen = false;
    for (let i = 0; i < 30 && !seen; i++) { seen = !!(await er.getAccountInfo(game)); if (!seen) await wait(1000); }
    log("visible on ER:", seen);
    if (!seen) return;
    const phase = async () => decodeMatch((await er.getAccountInfo(game))!.data);
    if (!(await send(er, [startMatchIx(PID, a.publicKey, game)], [a], "ER start")).ok) return;
    const players = [a, b];
    let guard = 0;
    while (guard++ < 40) {
      const g0 = await phase();
      if (g0.phase === 5 || g0.phase === 6) break;
      if (g0.phase !== 2) { log("unexpected phase", g0.phase); break; }
      const kick = g0.kick;
      const shooterIdx = slotFor(kick).shooter === "A" ? 0 : 1;
      const sh = players[shooterIdx]!, kp = players[1 - shooterIdx]!;
      const zs = Math.floor(Math.random() * 5), zk = Math.floor(Math.random() * 5), pw = Math.floor(Math.random() * 3);
      const ZN = ["TL", "TR", "BL", "BR", "C"] as const, PN = ["controlled", "driven", "blasted"] as const;
      const ss = randomSalt(), sk = randomSalt();
      const cS = commitMove(game.toBytes(), kick, { role: "shooter", zone: ZN[zs]!, power: PN[pw]! }, ss);
      const cK = commitMove(game.toBytes(), kick, { role: "keeper", zone: ZN[zk]! }, sk);
      const t = Date.now();
      const c = await Promise.all([send(er, [commitMoveIx(PID, sh.publicKey, game, cS)], [sh], `k${kick} commit S`), send(er, [commitMoveIx(PID, kp.publicKey, game, cK)], [kp], `k${kick} commit K`)]);
      const r = await Promise.all([send(er, [revealMoveIx(PID, sh.publicKey, game, zs, pw, ss)], [sh], `k${kick} reveal S`), send(er, [revealMoveIx(PID, kp.publicKey, game, zk, 0, sk)], [kp], `k${kick} reveal K`)]);
      if (![...c, ...r].every((x) => x.ok)) { log("a move failed; stopping"); break; }
      await send(er, [requestRandomnessIx(PID, sh.publicKey, game)], [sh], `k${kick} vrf`);
      const tv = Date.now();
      for (let w = 0; w < 120; w++) { const g = await phase(); if (g.kick > kick || g.phase >= 5) break; await wait(300); }
      const g = await phase();
      log(`kick ${kick} done: score ${g.score} phase ${g.phase}; vrf wait ${Date.now() - tv} ms; kick total ${Date.now() - t} ms`);
    }
    const gf = await phase();
    log("final on ER", JSON.stringify({ phase: gf.phase, score: gf.score, winner: gf.winner, endReason: gf.endReason }));
    if (gf.phase === 5) {
      await send(er, [finalizeMatchIx(PID, a.publicKey, game)], [a], "ER finalize");
      for (let i = 0; i < 40; i++) {
        const info = await base.getAccountInfo(game);
        if (info && info.owner.equals(PID)) { const m = decodeMatch(info.data); log("back on base layer after", i, "polls", JSON.stringify({ phase: m.phase, score: m.score, winner: m.winner, history: m.history.length })); break; }
        await wait(1000);
      }
    }
  }, 240_000);
});
