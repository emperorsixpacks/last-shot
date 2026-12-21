"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { formatUsdc } from "@last-shot/chain-client";

interface Row { wallet: string; played: number; wins: number; draws: number; losses: number; net_stake: string }

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const signed = (n: bigint) => `${n > 0n ? "+" : n < 0n ? "-" : ""}${formatUsdc(n < 0n ? -n : n)}`;

export function Leaderboard() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    fetch("/api/leaderboard")
      .then(async (r) => {
        const j = (await r.json()) as { players?: Row[]; error?: string };
        if (!r.ok) throw new Error(j.error ?? "request failed");
        setRows(j.players ?? []);
      })
      .catch((e: Error) => setErr(e.message));
  }, []);

  return (
    <div className="lobby">
      <div className="sheet">
        <h1 className="sheet__title">Leaderboard</h1>
        <p className="sheet__lede">
          Finished two-player matches on Solana devnet, read from the chain. Net is test USDC won minus lost in staked matches.
        </p>
        {err && <p className="note note--err" role="alert">The leaderboard is unavailable: {err}.</p>}
        {!err && rows === null && <p className="note">Loading…</p>}
        {rows && rows.length === 0 && (
          <p className="note">No finished matches yet. <Link href="/play">Play one</Link> and it will appear here.</p>
        )}
        {rows && rows.length > 0 && (
          <div className="board" role="table" aria-label="Leaderboard">
            <div className="board__row board__head" role="row">
              <span role="columnheader">#</span><span role="columnheader">Wallet</span>
              <span role="columnheader">W</span><span role="columnheader">D</span><span role="columnheader">L</span>
              <span role="columnheader">Net USDC</span>
            </div>
            {rows.map((r, i) => (
              <div className="board__row" role="row" key={r.wallet}>
                <span role="cell">{i + 1}</span>
                <a role="cell" href={`https://explorer.solana.com/address/${r.wallet}?cluster=devnet`} target="_blank" rel="noreferrer">{short(r.wallet)}</a>
                <span role="cell">{r.wins}</span><span role="cell">{r.draws}</span><span role="cell">{r.losses}</span>
                <span role="cell">{signed(BigInt(r.net_stake))}</span>
              </div>
            ))}
          </div>
        )}
        <div className="actions"><Link className="ls-btn ls-btn--primary" href="/play">Play a friend</Link></div>
      </div>
    </div>
  );
}
