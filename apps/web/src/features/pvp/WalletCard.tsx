"use client";

import { Button } from "@/components/ui/Button";
import { formatUsdc } from "@last-shot/chain-client";
import { sol } from "./chain";
import type { Player } from "./usePlayer";

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

export function WalletCard({ w, need, needUsdc = 0n }: { w: Player; need: number; needUsdc?: bigint }) {
  const address = w.player?.toBase58() ?? "";
  const low = w.lamports !== null && w.lamports < need;
  if (!w.usesWallet) {
    return (
      <section className="wallet" aria-label="Wallet">
        <div className="wallet__row">
          <Button variant="primary" onClick={w.connect}>Connect wallet</Button>
        </div>
        <p className="note">
          Connect a Solana wallet set to Devnet to play. It signs creating or joining a match, and a key kept in this browser plays the kicks, so there are no popups mid-match. Devnet test tokens only.
        </p>
        {w.note && <p className="note">{w.note}</p>}
      </section>
    );
  }
  return (
    <section className="wallet" aria-label="Wallet">
      <div className="wallet__row">
        <span className="wallet__label">{w.walletName} (devnet)</span>
        <span className="wallet__bal">{w.lamports === null ? "…" : `${sol(w.lamports)} SOL`}</span>
      </div>
      <div className="wallet__row">
        <span className="wallet__label">Test USDC (devnet, no value)</span>
        <span className="wallet__bal">{w.usdc === null ? "…" : `${formatUsdc(w.usdc)} USDC`}</span>
      </div>
      <code className="wallet__addr" title={address}>{short(address)}</code>
      <div className="wallet__row">
        <Button variant="ghost" onClick={() => navigator.clipboard.writeText(address)}>Copy address</Button>
        <Button variant="ghost" onClick={w.airdrop}>Request airdrop</Button>
        <a className="ls-btn ls-btn--ghost" href="https://faucet.circle.com" target="_blank" rel="noreferrer">Get test USDC</a>
        <a className="ls-btn ls-btn--ghost" href="https://faucet.solana.com" target="_blank" rel="noreferrer">Web faucet</a>
        <Button variant="ghost" onClick={w.disconnect}>Disconnect</Button>
      </div>
      {low && (
        <p className="note" role="status">
          Your wallet needs at least {sol(need)} devnet SOL for this step. Send some to the address above and make sure the wallet is set to Devnet.
        </p>
      )}
      {needUsdc > 0n && w.usdc !== null && w.usdc < needUsdc && (
        <p className="note" role="status">
          This match needs {formatUsdc(needUsdc)} test USDC. Get free devnet USDC from Circle&apos;s faucet (choose Solana, Devnet, USDC) and send it to the address above. It is a test token with no value.
        </p>
      )}
      {w.note && <p className="note">{w.note}</p>}
    </section>
  );
}
