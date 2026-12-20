"use client";

import "./polyfill";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { DEVNET_USDC, createMatchIx, createStakedMatchIx, findAta, findMatchPda, formatUsdc, sendFast } from "@last-shot/chain-client";
import { Button, LinkButton } from "@/components/ui/Button";
import { getChain } from "./chain";
import { useBurner } from "./useBurner";
import { WalletCard } from "./WalletCard";

const CREATE_NEEDS = 30_000_000; // match rent + delegation rent + fees

export function Lobby() {
  const w = useBurner();
  const router = useRouter();
  const [shots, setShots] = useState<5 | 10>(5);
  const [stakeUsdc, setStakeUsdc] = useState(0);
  const stake = BigInt(stakeUsdc) * 1_000_000n;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [link, setLink] = useState("");

  const create = async () => {
    if (!w.kp) return;
    setBusy(true);
    setErr("");
    try {
      const { cfg, base } = getChain();
      const nonce = BigInt(Date.now());
      const [game] = findMatchPda(w.kp.publicKey, nonce, cfg.programId);
      const ix = stake > 0n
        ? createStakedMatchIx(cfg.programId, w.kp.publicKey, game, nonce, shots, stake, DEVNET_USDC, findAta(w.kp.publicKey, DEVNET_USDC))
        : createMatchIx(cfg.programId, w.kp.publicKey, game, nonce, shots);
      await sendFast(base, [ix], [w.kp], { pollMs: 400 });
      router.push(`/play/${game.toBase58()}`);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };

  const join = () => {
    const raw = link.trim().split("/").pop() ?? "";
    try {
      new PublicKey(raw);
      router.push(`/play/${raw}`);
    } catch {
      setErr("That is not a match link or address.");
    }
  };

  return (
    <div className="lobby">
      <div className="sheet">
        <h1 className="sheet__title">Two-player match</h1>
        <p className="sheet__lede">
          Create a match and send the link to a friend, or paste a link you were given. Both players commit their choice
          before either is revealed, and the keeper&apos;s save and the striker&apos;s miss are decided by on-chain randomness.
        </p>
        <WalletCard w={w} need={CREATE_NEEDS} needUsdc={stake} />

        <div className="formats" role="group" aria-label="Match length">
          {([5, 10] as const).map((n) => (
            <button key={n} type="button" className="format" aria-pressed={shots === n} onClick={() => setShots(n)}>
              <span className="format__n">{n}</span>
              <span className="format__t">{n === 5 ? "Quick match" : "Full match"}</span>
              <span className="format__s">{n} kicks each</span>
            </button>
          ))}
        </div>
        <div className="formats" role="group" aria-label="Stake in test USDC">
          {[0, 1, 5, 10].map((n) => (
            <button key={n} type="button" className="format" aria-pressed={stakeUsdc === n} onClick={() => setStakeUsdc(n)}>
              <span className="format__n">{n === 0 ? "Free" : n}</span>
              <span className="format__t">{n === 0 ? "No stake" : "Test USDC each"}</span>
              <span className="format__s">{n === 0 ? "Play for pride" : `Winner takes ${formatUsdc(BigInt(n) * 2_000_000n)}`}</span>
            </button>
          ))}
        </div>
        <div className="actions">
          <Button variant="primary" onClick={create} disabled={busy || !w.kp || (w.lamports ?? 0) < CREATE_NEEDS || (stake > 0n && (w.usdc ?? 0n) < stake)}>
            {busy ? "Creating…" : "Create match"}
          </Button>
          <LinkButton href="/practice" variant="ghost">Practice instead</LinkButton>
        </div>

        <div className="joinrow">
          <input
            className="field"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder="Paste a match link or address"
            aria-label="Match link or address"
          />
          <Button onClick={join} disabled={!link.trim()}>Join</Button>
        </div>
        {err && <p className="note note--err" role="alert">{err}</p>}
        <p className="note">
          Devnet prototype. The wallet is a throwaway key stored in this browser. Stakes use devnet test USDC, which has no value and cannot be cashed out.
        </p>
      </div>
    </div>
  );
}
