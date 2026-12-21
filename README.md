# Last Shot

Head-to-head penalty shootout for the browser. Solana Devnet + MagicBlock Ephemeral Rollups for the multiplayer match, Phaser for the arena. **Devnet only, fictional credits, nothing redeemable.**

- Design: [docs/LAST_SHOT_GAME_DESIGN.md](docs/LAST_SHOT_GAME_DESIGN.md)
- Backlog: [docs/LAST_SHOT_BACKLOG.md](docs/LAST_SHOT_BACKLOG.md)
- Integration contract and honest status: [docs/INTEGRATION.md](docs/INTEGRATION.md)

## What works today

| Area | State |
|---|---|
| Practice match vs a bot (`/practice`) | Playable, desktop and mobile, keyboard and touch |
| Rules (TS `packages/game-rules`, Rust `crates/last-shot-rules`) | Identical, proven by shared fixtures |
| Anchor program (`programs/last-shot`) | State machine tested on host; **deployed to devnet** (upgradeable) and run through full matches on a MagicBlock rollup, with session keys on the base layer only |
| Chain client (`packages/chain-client`) | Checked against the IDL and Rust bytes; used by the two-player UI |
| Two-player play (`/play`) | Create/join by link, throwaway devnet browser wallet, hidden commit-reveal, VRF, finalize. Verified with two real browsers (see `docs/INTEGRATION.md`). Needs a few devnet SOL per wallet (faucet is closed to scripts) |
| Test-USDC stakes | Escrow program + UI; verified locally and live on devnet with real devnet USDC (winner received the pot). Refund paths (cancel, abandoned) verified live too |
| Session keys in the UI, reconnect polish | Not built |

## Commands

```bash
pnpm install
pnpm dev                 # http://localhost:3000, try /practice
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

- Vercel: https://last-shot-eight.vercel.app
- Render: https://last-shot-k9mq.onrender.com

## Connecting your own wallet

The two-player lobby uses [Reown AppKit](https://reown.com/appkit) (browser extensions via Wallet Standard, plus WalletConnect for mobile wallets), devnet only. A connected wallet is the player: it signs creating or joining a match (including the test-USDC stake) and nothing else. The same approval authorises the browser's match key as a session key, so kicks play with no popups, and the join also hands the match to the rollup. Winnings are paid to the wallet's own token account. Without a wallet you can still play with the throwaway match wallet.

Set `NEXT_PUBLIC_REOWN_PROJECT_ID` (free at https://dashboard.reown.com, and add your site's domain there). The built-in fallback ID only works on localhost. Verified live on devnet with a mock Wallet Standard wallet through the Reown modal (unstaked); real wallet apps and staked wallet matches are not yet verified.

## Database (match history and leaderboard)

Optional Postgres (Neon works well; set `DATABASE_URL`). It is a read model only: when a match finishes and is back on the base layer, the client calls `POST /api/matches/report` with just the match address, and the server reads and verifies the account from Solana before storing it. Nothing the client sends is trusted, and the table can be dropped and rebuilt. Tables are created on first use (`apps/web/db/schema.sql`). Serves `/leaderboard`, `GET /api/leaderboard` and `GET /api/players/<address>`. Without `DATABASE_URL` these return 503 and the game works as before.

To rebuild or backfill the table from the chain (prints SQL; safe to repeat):

```bash
pnpm --filter @last-shot/web exec tsx scripts/backfill.ts | psql "$DATABASE_URL"
```
