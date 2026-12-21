import { PublicKey } from "@solana/web3.js";
import { NextResponse } from "next/server";
import { db, dbConfigured } from "@/server/db";
import { readFinishedMatch } from "@/server/chain";

export const runtime = "nodejs";

/** Body: { game }. The client only names a match; every stored value is read from the chain here. */
export async function POST(req: Request) {
  if (!dbConfigured()) return NextResponse.json({ error: "database not configured" }, { status: 503 });
  let game: PublicKey;
  try {
    game = new PublicKey(((await req.json()) as { game?: string }).game ?? "");
  } catch {
    return NextResponse.json({ error: "bad match address" }, { status: 400 });
  }
  const pg = await db();
  const known = await pg.query("select 1 from matches where game = $1", [game.toBase58()]);
  if (known.rowCount) return NextResponse.json({ ok: true, stored: false });

  const r = await readFinishedMatch(game);
  if ("error" in r) return NextResponse.json({ error: r.error }, { status: r.error === "not found" ? 404 : 409 });
  const m = r.match;
  await pg.query(
    `insert into matches (game, creator, opponent, shots, stake, mint, score_creator, score_opponent, winner, end_reason, kicks)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) on conflict (game) do nothing`,
    [
      game.toBase58(), m.creator.toBase58(), m.opponent.toBase58(), m.shotsPerPlayer, m.stake.toString(),
      m.stake > 0n ? m.mint.toBase58() : null, m.score[0], m.score[1], m.winner, m.endReason, m.history.length,
    ],
  );
  return NextResponse.json({ ok: true, stored: true });
}
