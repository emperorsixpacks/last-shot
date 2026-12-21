import { Connection, PublicKey } from "@solana/web3.js";
import { PHASE, decodeMatch, resolveConfig } from "@last-shot/chain-client";

/** Reads a match from the base layer and returns it only if it is finished and final (not on the rollup). */
export async function readFinishedMatch(game: PublicKey) {
  const cfg = resolveConfig({
    NEXT_PUBLIC_SOLANA_CLUSTER: process.env.NEXT_PUBLIC_SOLANA_CLUSTER,
    NEXT_PUBLIC_SOLANA_RPC_URL: process.env.NEXT_PUBLIC_SOLANA_RPC_URL,
    NEXT_PUBLIC_ER_RPC_URL: process.env.NEXT_PUBLIC_ER_RPC_URL,
    NEXT_PUBLIC_PROGRAM_ID: process.env.NEXT_PUBLIC_PROGRAM_ID,
  });
  const info = await new Connection(cfg.baseRpc, "confirmed").getAccountInfo(game, "confirmed");
  if (!info) return { error: "not found" as const };
  if (!info.owner.equals(cfg.programId)) return { error: "not final" as const }; // still delegated to the rollup
  const m = decodeMatch(info.data);
  if (m.phase !== PHASE.Finished) return { error: "not finished" as const };
  return { match: m };
}
