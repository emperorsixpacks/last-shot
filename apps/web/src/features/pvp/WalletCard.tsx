"use client";

import { Button } from "@/components/ui/Button";
import { formatUsdc } from "@last-shot/chain-client";
import { sol } from "./chain";
import type { Player } from "./usePlayer";

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

export function WalletCard({ w, need, needUsdc = 0n }: { w: Player; need: number; needUsdc?: bigint }) {
  const address = w.player?.toBase58() ?? "";
  const low = w.lamports !== null && w.lamports < need;
  return (
    <section className="wallet" aria-label="Wallet">
      <div className="wallet__row">
        <span className="wallet__label">
          {w.conn ? `${w.conn.wallet.name} (devnet)` : "Match wallet (devnet only)"}
        </span>
        <span className="wallet__bal">{w.lamports === null ? "…" : `${sol(w.lamports)} SOL`}</span>
      </div>
      <div className="wallet__row">
        <span className="wallet__label">Test USDC (devnet, no value)</span>
        <span className="wallet__bal">{w.usdc === null ? "…" : `${formatUsdc(w.usdc)} USDC`}</span>
      </div>
      <code className="wallet__addr" title={address}>{address ? (w.conn ? short(address) : address) : "creating…"}</code>

      {w.conn ? (
        <div className="wallet__row">
          <Button variant="ghost" onClick={() => navigator.clipboard.writeText(address)}>Copy address</Button>
          <Button variant="ghost" onClick={w.airdrop}>Request airdrop</Button>
          <a className="ls-btn ls-btn--ghost" href="https://faucet.circle.com" target="_blank" rel="noreferrer">Get test USDC</a>
          <a className="ls-btn ls-btn--ghost" href="https://faucet.solana.com" target="_blank" rel="noreferrer">Web faucet</a>
          <Button variant="ghost" onClick={w.disconnect}>Disconnect</Button>
        </div>
      ) : (
        <>
          <div className="wallet__row" role="group" aria-label="Connect a wallet">
            {w.wallets.length > 0 ? (
              w.wallets.map((x) => (
                <Button key={x.name} variant="primary" onClick={() => w.connect(x)}>Connect {x.name}</Button>
              ))
            ) : (
              <span className="wallet__label">No browser wallet found. Install Phantom, Solflare or Backpack to use your own.</span>
            )}
          </div>
          <div className="wallet__row">
            <Button variant="ghost" onClick={() => navigator.clipboard.writeText(address)} disabled={!address}>Copy address</Button>
            <Button variant="ghost" onClick={w.airdrop} disabled={!address}>Request airdrop</Button>
            <a className="ls-btn ls-btn--ghost" href="https://faucet.circle.com" target="_blank" rel="noreferrer">Get test USDC</a>
            <a className="ls-btn ls-btn--ghost" href="https://faucet.solana.com" target="_blank" rel="noreferrer">Web faucet</a>
          </div>
        </>
      )}
      {low && (
        <p className="note" role="status">
          This wallet needs at least {sol(need)} devnet SOL for this step. Send some to the address above.
          {w.conn ? " Make sure your wallet is set to Devnet." : " The match wallet lives in this browser only and has no real value."}
        </p>
      )}
      {needUsdc > 0n && w.usdc !== null && w.usdc < needUsdc && (
        <p className="note" role="status">
          This match needs {formatUsdc(needUsdc)} test USDC. Get free devnet USDC from Circle&apos;s faucet (choose Solana, Devnet, USDC) and paste the address above. It is a test token with no value.
        </p>
      )}
      {w.conn && (
        <p className="note">
          Your wallet signs creating or joining a match and nothing else. A match key kept in this browser plays the kicks, so there are no popups mid-match.
        </p>
      )}
      {w.note && <p className="note">{w.note}</p>}
    </section>
  );
}
