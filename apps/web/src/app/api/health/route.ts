import { NextResponse } from "next/server";
import { db, dbConfigured } from "@/server/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Check = "ok" | "fail" | "off";

const timed = <T,>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);

async function rpc(url: string | undefined): Promise<Check> {
  if (!url) return "fail";
  try {
    const r = await timed(
      fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getSlot" }) }),
      6000,
    );
    const j = (await r.json()) as { result?: number };
    return typeof j.result === "number" ? "ok" : "fail";
  } catch {
    return "fail";
  }
}

/**
 * Wakes this server (and a paused database) and reports whether the game can run.
 * `ok` needs the Solana base RPC and the rollup RPC; the database only powers the leaderboard.
 */
export async function GET() {
  const t0 = Date.now();
  const [base, er, database] = await Promise.all([
    rpc(process.env.NEXT_PUBLIC_SOLANA_RPC_URL ?? "https://api.devnet.solana.com"),
    rpc(process.env.NEXT_PUBLIC_ER_RPC_URL),
    (async (): Promise<Check> => {
      if (!dbConfigured()) return "off";
      try {
        await timed((await db()).query("select 1"), 10_000);
        return "ok";
      } catch {
        return "fail";
      }
    })(),
  ]);
  const ok = base === "ok" && er === "ok";
  return NextResponse.json({ ok, checks: { base, er, database }, ms: Date.now() - t0 }, { status: ok ? 200 : 503, headers: { "cache-control": "no-store" } });
}
