/**
 * Rebuilds the matches table from the chain. Prints SQL so it can be piped to any Postgres client:
 *
 *   pnpm --filter @last-shot/web exec tsx scripts/backfill.ts | psql "$DATABASE_URL"
 *
 * Finished matches that are back on the base layer are owned by the program; matches still on the
 * rollup are skipped (they are indexed when they finish). Safe to run repeatedly.
 */
import { Connection } from "@solana/web3.js";
import bs58 from "bs58";
import { ACCOUNT_SIZE, MATCH_DISCRIMINATOR, PHASE, decodeMatch, resolveConfig } from "@last-shot/chain-client";

const cfg = resolveConfig({
  NEXT_PUBLIC_SOLANA_CLUSTER: process.env.NEXT_PUBLIC_SOLANA_CLUSTER ?? "devnet",
  NEXT_PUBLIC_SOLANA_RPC_URL: process.env.NEXT_PUBLIC_SOLANA_RPC_URL,
  NEXT_PUBLIC_ER_RPC_URL: process.env.NEXT_PUBLIC_ER_RPC_URL ?? "https://devnet-as.magicblock.app",
  NEXT_PUBLIC_PROGRAM_ID: process.env.NEXT_PUBLIC_PROGRAM_ID ?? "6DYvVTYp5T3v3hcB7r1N4jjQUSMkT5fbCLKXZe9WywjL",
});
const q = (s: string) => `'${s.replace(/'/g, "''")}'`;

async function main() {
  const accounts = await new Connection(cfg.baseRpc, "confirmed").getProgramAccounts(cfg.programId, {
    filters: [{ dataSize: ACCOUNT_SIZE }, { memcmp: { offset: 0, bytes: bs58.encode(MATCH_DISCRIMINATOR) } }],
  });
  let n = 0;
  console.log("begin;");
  for (const { pubkey, account } of accounts) {
    const m = decodeMatch(account.data);
    if (m.phase !== PHASE.Finished) continue;
    n++;
    console.log(
      `insert into matches (game, creator, opponent, shots, stake, mint, score_creator, score_opponent, winner, end_reason, kicks) values (` +
        [q(pubkey.toBase58()), q(m.creator.toBase58()), q(m.opponent.toBase58()), m.shotsPerPlayer, m.stake.toString(),
          m.stake > 0n ? q(m.mint.toBase58()) : "null", m.score[0], m.score[1], m.winner, m.endReason, m.history.length].join(", ") +
        `) on conflict (game) do nothing;`,
    );
  }
  console.log("commit;");
  console.error(`${accounts.length} match accounts on the base layer, ${n} finished`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
