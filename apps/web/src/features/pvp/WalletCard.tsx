"use client";

import { Button } from "@/components/ui/Button";
import { formatUsdc } from "@last-shot/chain-client";
import { sol } from "./chain";
import type { useBurner } from "./useBurner";

export function WalletCard({ w, need, needUsdc = 0n }: { w: ReturnType<typeof useBurner>; need: number; needUsdc?: bigint }) {
  const address = w.kp?.publicKey.toBase58() ?? "";
  const low = w.lamports !== null && w.lamports < need;
  return (
    <section className="wallet" aria-label="Match wallet">
      <div className="wallet__row">
        <span className="wallet__label">Match wallet (devnet only)</span>
        <span className="wallet__bal">{w.lamports === null ? "…" : `${sol(w.lamports)} SOL`}</span>
      </div>
      <div className="wallet__row">
        <span className="wallet__label">Test USDC (devnet, no value)</span>
        <span className="wallet__bal">{w.usdc === null ? "…" : `${formatUsdc(w.usdc)} USDC`}</span>
      </div>
      <code className="wallet__addr">{address || "creating…"}</code>
      <div className="wallet__row">
        <Button variant="ghost" onClick={() => navigator.clipboard.writeText(address)} disabled={!address}>Copy address</Button>
        <Button variant="ghost" onClick={w.airdrop} disabled={!address}>Request airdrop</Button>
        <a className="ls-btn ls-btn--ghost" href="https://faucet.circle.com" target="_blank" rel="noreferrer">Get test USDC</a>
        <a className="ls-btn ls-btn--ghost" href="https://faucet.solana.com" target="_blank" rel="noreferrer">Web faucet</a>
      </div>
      {low && (
        <p className="note" role="status">
          This wallet needs at least {sol(need)} devnet SOL to start. Send some to the address above. The wallet lives in this browser only and has no real value.
        </p>
      )}
      {needUsdc > 0n && w.usdc !== null && w.usdc < needUsdc && (
        <p className="note" role="status">
          This match needs {formatUsdc(needUsdc)} test USDC. Get free devnet USDC from Circle&apos;s faucet (choose Solana, Devnet, USDC) and paste the address above. It is a test token with no value.
        </p>
      )}
      {w.note && <p className="note">{w.note}</p>}
    </section>
  );
}
