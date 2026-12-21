import { PublicKey } from "@solana/web3.js";
import { NextResponse } from "next/server";
import { db, dbConfigured } from "@/server/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ address: string }> }) {
  if (!dbConfigured()) return NextResponse.json({ error: "database not configured" }, { status: 503 });
  let who: string;
  try {
    who = new PublicKey((await params).address).toBase58();
  } catch {
    return NextResponse.json({ error: "bad address" }, { status: 400 });
  }
  const { rows } = await (await db()).query(
    `select game, creator, opponent, shots, stake::text, score_creator, score_opponent, winner, end_reason, indexed_at
     from matches where creator = $1 or opponent = $1 order by indexed_at desc limit 20`,
    [who],
  );
  return NextResponse.json({ matches: rows });
}
