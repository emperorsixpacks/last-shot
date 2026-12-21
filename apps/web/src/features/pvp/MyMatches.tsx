"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { formatUsdc } from "@last-shot/chain-client";

interface Item { game: string; creator: string; opponent: string; stake: string; score_creator: number; score_opponent: number; winner: number }

/** Recent finished matches for a connected wallet. Renders nothing if there is no database or no history. */
export function MyMatches({ address }: { address: string }) {
  const [items, setItems] = useState<Item[]>([]);
  useEffect(() => {
    let live = true;
    fetch(`/api/players/${address}`)
      .then((r) => (r.ok ? r.json() : { matches: [] }))
      .then((j: { matches?: Item[] }) => live && setItems(j.matches ?? []))
      .catch(() => undefined);
    return () => { live = false; };
  }, [address]);
  if (items.length === 0) return null;
  return (
    <section className="wallet" aria-label="Your recent matches">
      <div className="wallet__row"><span className="wallet__label">Your recent matches</span></div>
      <ul className="history">
        {items.slice(0, 5).map((m) => {
          const mine = m.creator === address ? 0 : 1;
          const result = m.winner === 2 ? "Draw" : m.winner === mine ? "Won" : "Lost";
          const you = mine === 0 ? m.score_creator : m.score_opponent;
          const opp = mine === 0 ? m.score_opponent : m.score_creator;
          return (
            <li key={m.game}>
              <Link href={`/play/${m.game}`}>{result} {you}–{opp}</Link>
              <span className="note">{BigInt(m.stake) > 0n ? `${formatUsdc(BigInt(m.stake))} USDC stake` : "free"}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
