# Last Shot

A head-to-head penalty shootout for the browser. The rules, the match account and the result live on **Solana Devnet**. Live play runs on a **MagicBlock Ephemeral Rollup**, and saves and misses are decided by **MagicBlock VRF** randomness, so neither player nor a game server can rig a kick. Phaser draws the arena and never decides a result.

**Devnet only. Test tokens only. Nothing is redeemable and there is no mainnet path.**

- Play: https://play-lastshot.vercel.app (backup: https://last-shot-k9mq.onrender.com)
- Demo video: _add link here_
- Design: [docs/LAST_SHOT_GAME_DESIGN.md](docs/LAST_SHOT_GAME_DESIGN.md)
- Backlog: [docs/LAST_SHOT_BACKLOG.md](docs/LAST_SHOT_BACKLOG.md)
- Integration contract and honest status: [docs/INTEGRATION.md](docs/INTEGRATION.md)

## Deployed addresses (Solana Devnet)

| What | Address |
|---|---|
| Last Shot program (upgradeable) | [`6DYvVTYp5T3v3hcB7r1N4jjQUSMkT5fbCLKXZe9WywjL`](https://explorer.solana.com/address/6DYvVTYp5T3v3hcB7r1N4jjQUSMkT5fbCLKXZe9WywjL?cluster=devnet) |
| Upgrade authority (throwaway devnet wallet) | [`AeFdNPAwVUYJygRWqtyoF3AA4JTWUu45KRDRTm8yY2UM`](https://explorer.solana.com/address/AeFdNPAwVUYJygRWqtyoF3AA4JTWUu45KRDRTm8yY2UM?cluster=devnet) |
| Stake token: Circle devnet USDC (6 decimals, no value) | [`4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`](https://explorer.solana.com/address/4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU?cluster=devnet) |
| MagicBlock delegation program | `DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh` |
| MagicBlock VRF program | `Vrf1RNUjXmQGjmQrQLvJHs9SNkvDJEsRVFPkfSQUwGz` |
| MagicBlock VRF oracle queue | `5hBR571xnXppuCPveTrctfTU7tJLSN94nq7kv7FRK5Tc` |
| Rollup endpoint (Asia devnet validator) | `https://devnet-as.magicblock.app` |

Each match is its own account, a PDA of the program. Open any finished match on Solana Explorer to see the players and final score. The "View match account" link on the result screen does this.

## How a match works

1. **Create.** Player 1 connects a wallet and creates a match (5 or 10 kicks each, optional test-USDC stake held in escrow). One wallet approval; the same transaction authorises a short-lived match key.
2. **Join.** Player 2 opens the link, connects a wallet and joins with one approval. Joining also delegates the match account to the MagicBlock rollup.
3. **Commit.** Each kick, striker and keeper pick a zone in secret before a timer ends. Only a hash of the choice plus a random salt goes on chain.
4. **Reveal.** Both reveal. The program checks each reveal against its hash.
5. **Randomness.** MagicBlock VRF decides the save chance and the striker's miss chance. A power choice trades accuracy against how easy the shot is to save.
6. **Repeat.** Roles swap every kick. A tie after all kicks goes to sudden death. Timeouts let one player finish the match if the other stops responding.
7. **Settle.** The result is committed back to Solana, a staked match pays the winner from escrow, and the server stores the verified result for history and the leaderboard.

The match key signs every kick, so there are no wallet popups during play. The wallet signs create, join and cancel only.

## Tech stack

- **Program:** Rust, Anchor 1.2.2, MagicBlock Ephemeral Rollups SDK 0.20.1 (delegation and VRF)
- **Rules:** one rule set in TypeScript (`packages/game-rules`) and Rust (`crates/last-shot-rules`), tied together by shared test vectors
- **Client:** Next.js 16, React 19, Phaser 4, TypeScript, `@solana/web3.js`
- **Wallets:** Reown AppKit (browser extensions and WalletConnect), devnet only
- **History and leaderboard:** Postgres (Neon), a read model rebuilt from the chain
- **Hosting:** Vercel and Render

## What works today

| Area | State |
|---|---|
| Practice match vs a bot (`/practice`) | Playable, desktop and mobile, keyboard and touch. Uses local randomness, so results are not verifiable |
| Rules (TS and Rust) | Identical, proven by shared fixtures |
| Anchor program | State machine tested on host (23 program tests, 8 rules tests); deployed to devnet and run through full matches on a MagicBlock rollup |
| Chain client (`packages/chain-client`) | Checked against the IDL and Rust bytes; used by the two-player UI |
| Two-player play (`/play`) | Create and join by link with a connected wallet, hidden commit-reveal, VRF, finalize, session keys. Verified with two real browsers, one wallet approval per player per match |
| Test-USDC stakes | Escrow program and UI; verified live on devnet (winner received the pot); refund paths (cancel, abandoned) verified live |
| Leaderboard and match history | Live, verified against the chain before storing |

**Not yet verified:** real wallet apps (Phantom, Solflare, WalletConnect on mobile), a staked match through a connected wallet in the browser, load with many concurrent matches, and Reown social and email logins on Solana devnet. The public devnet RPC is rate limited, so a dedicated RPC URL is recommended for heavy use.

## Run it locally

You need Node 24, pnpm and, for the program, Rust and the Solana CLI toolchain.

```bash
cp .env.example apps/web/.env.local   # then fill in NEXT_PUBLIC_REOWN_PROJECT_ID (and DATABASE_URL, optional)
pnpm install
pnpm dev                 # http://localhost:3000, try /practice
```

You need a few devnet SOL per wallet to play two-player (the faucet is closed to scripts; use https://faucet.solana.com). For staked matches, get test USDC at https://faucet.circle.com.

## Commands

```bash
pnpm test                # TypeScript tests
pnpm typecheck && pnpm build
cargo test --workspace   # Rust rules + program state machine
```

Regenerating cross-language fixtures after changing a rule (TypeScript is the reference):

```bash
UPDATE_FIXTURES=1 pnpm --filter @last-shot/game-rules test
UPDATE_FIXTURES=1 cargo test -p last-shot --lib account_layout
cargo test --workspace     # Rust must now agree with the new vectors
```

Build the deployable program (needs the Solana CLI toolchain, `agave-install`):

```bash
cargo build-sbf --manifest-path programs/last-shot/Cargo.toml   # -> target/deploy/last_shot.so
```

Regenerate the IDL (needs no Anchor CLI):

```bash
cargo test -p last-shot --features idl-build --lib -- --nocapture __anchor_private_print_idl_program
```

## Layout

```
apps/web/               Next.js shell + Phaser arena (renderer only, never decides results)
packages/game-rules/    TS reference rules, commitments, tests, fixture generator
packages/chain-client/  PDAs, instruction builders, account decoder, devnet guard
crates/last-shot-rules/ Rust rules, checked against the shared fixtures
programs/last-shot/     Anchor program (anchor-lang 1.2.2, MagicBlock SDK 0.20.1)
tests/fixtures/         Vectors that bind TS and Rust together
docs/                   Design, backlog, integration contract
```

## Live deployments (devnet, test tokens only)

- Vercel: https://play-lastshot.vercel.app
- Render: https://last-shot-k9mq.onrender.com

## Connecting your own wallet

The two-player lobby uses [Reown AppKit](https://reown.com/appkit) (browser extensions via Wallet Standard, plus WalletConnect for mobile wallets), devnet only. A connected wallet is the player: it signs creating or joining a match (including the test-USDC stake) and nothing else. The same approval authorises the browser's match key as a session key, so kicks play with no popups, and the join also hands the match to the rollup. Winnings are paid to the wallet's own token account.

Set `NEXT_PUBLIC_REOWN_PROJECT_ID` (free at https://dashboard.reown.com, and add your site's domain there). The built-in fallback ID only works on localhost. Verified live on devnet with a mock Wallet Standard wallet through the Reown modal (unstaked); real wallet apps and staked wallet matches are not yet verified.

## Database (match history and leaderboard)

Optional Postgres (Neon works well; set `DATABASE_URL`). It is a read model only: when a match finishes and is back on the base layer, the client calls `POST /api/matches/report` with just the match address, and the server reads and verifies the account from Solana before storing it. Nothing the client sends is trusted, and the table can be dropped and rebuilt. Tables are created on first use (`apps/web/db/schema.sql`). Serves `/leaderboard`, `GET /api/leaderboard` and `GET /api/players/<address>`. Without `DATABASE_URL` these return 503 and the game works as before.

To rebuild or backfill the table from the chain (prints SQL; safe to repeat):

```bash
pnpm --filter @last-shot/web exec tsx scripts/backfill.ts | psql "$DATABASE_URL"
```
