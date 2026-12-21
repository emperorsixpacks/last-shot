# Last Shot

**A head-to-head penalty shootout for the browser, settled on Solana.**

Two players pick a corner and a dive in secret. The rules, the match account and the result live on **Solana Devnet**. Live play runs on a **MagicBlock Ephemeral Rollup**, and every save and miss is decided by **MagicBlock VRF** randomness, so neither player nor a game server can rig a kick. Phaser draws the arena and never decides a result.

> **Devnet only. Test tokens only. Nothing is redeemable and there is no mainnet path.**

![Solana Devnet](https://img.shields.io/badge/Solana-Devnet-14F195?logo=solana&logoColor=white)
![MagicBlock](https://img.shields.io/badge/MagicBlock-Ephemeral%20Rollups%20%2B%20VRF-2dd4bf)
![Anchor](https://img.shields.io/badge/Anchor-1.2.2-blue)
![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=nextdotjs)
![Phaser](https://img.shields.io/badge/Phaser-4-8b5cf6)

| | |
|---|---|
| **Play** | https://play-lastshot.vercel.app (backup: https://last-shot-k9mq.onrender.com) |
| **Demo video** | _add link here_ |
| **Program** | [`6DYvVTYp5T3v3hcB7r1N4jjQUSMkT5fbCLKXZe9WywjL`](https://explorer.solana.com/address/6DYvVTYp5T3v3hcB7r1N4jjQUSMkT5fbCLKXZe9WywjL?cluster=devnet) on Solana Devnet |
| **Docs** | [Design](docs/LAST_SHOT_GAME_DESIGN.md) · [Backlog](docs/LAST_SHOT_BACKLOG.md) · [Integration contract and honest status](docs/INTEGRATION.md) |

![A kick in progress](docs/img/pick.jpg)

## Contents

- [Try it in two minutes](#try-it-in-two-minutes)
- [Deployed addresses](#deployed-addresses-solana-devnet)
- [Verify it on chain](#verify-it-on-chain)
- [How a match works](#how-a-match-works)
- [Game rules](#game-rules)
- [Architecture](#architecture)
- [On-chain program reference](#on-chain-program-reference)
- [Wallets and session keys](#wallets-and-session-keys)
- [Test-USDC stakes](#test-usdc-stakes)
- [Match history and leaderboard](#match-history-and-leaderboard)
- [Run it locally](#run-it-locally)
- [Tests](#tests)
- [Deploying](#deploying)
- [Repository layout](#repository-layout)
- [Status and known limits](#status-and-known-limits)

## Try it in two minutes

You need two browsers (or two people), a Solana wallet set to **Devnet**, and a little devnet SOL in each.

1. Get devnet SOL at https://faucet.solana.com (about 0.05 SOL per wallet is enough). For staked matches, get test USDC at https://faucet.circle.com.
2. Open https://play-lastshot.vercel.app and choose **Play a friend**. The page wakes the server and checks both chains first; on the free host this can take up to about 30 seconds.
3. **Player 1:** connect a wallet, choose a match length and stake, then **Create match**. Approve once. Copy the link.
4. **Player 2:** paste the link in the lobby (or open it), connect a wallet, **Join match**. Approve once.
5. **Player 1** presses **Kick off**. Each kick, pick a zone (buttons or keys 1 to 5) and **Shoot** or **Commit dive** before the timer runs out. Shooters also pick a power.
6. When the match ends, the result is written back to Solana and the **View match account** link opens it on Solana Explorer.

Want to try it alone first? **Practice** (`/practice`) plays you against a bot with local randomness, with no wallet. Practice results are not verifiable.

| Home | Lobby |
|---|---|
| ![Home](docs/img/home.jpg) | ![Lobby with a connected wallet](docs/img/lobby.jpg) |
| **Join a match** | **Result** |
| ![Join page](docs/img/join.jpg) | ![Final score](docs/img/result.jpg) |

(The screenshots use a test wallet standing in for Phantom or Solflare.)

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

Each match is its own account, a PDA of the program with seeds `["match", creator, nonce]`. Open any match on Solana Explorer to see both players and the final score.

## Verify it on chain

These are real devnet transactions from one finished match (a 5–4 Quick match played by two browsers; the match account is `3ytScvh9vjgWFU5vPvJFDk48Rt7HNXEombNc6s5QtCsx`). Open any of them on Solana Explorer.

**Solana Devnet (base layer)**

| Step | Link |
|---|---|
| The match account (owned by the program, final score stored in it) | [`3ytScv…QCsx`](https://explorer.solana.com/address/3ytScvh9vjgWFU5vPvJFDk48Rt7HNXEombNc6s5QtCsx?cluster=devnet) |
| Create match + authorise the match key (one wallet signature) | [`3x2QCa…2EV5`](https://explorer.solana.com/tx/3x2QCag7xFomLqD7MW7dnWnLEdoWqQkoWXTP8ubGJe7kZCmyaHw6eQshM8eNSsZ6ZZEiVwfThpRirXA4DFX82EV5?cluster=devnet) |
| Join + authorise the match key + delegate to the rollup (one wallet signature) | [`3Ebf1e…bYF6`](https://explorer.solana.com/tx/3Ebf1eNvjxkqmpyEBgN8xx1ZVYZD88ybWstszv2aZv8t6SL5iJMTq5BZCCPu4R5QzhVY5SoQXpjDtw7EjTBxbYF6?cluster=devnet) |
| Result committed back to Solana (undelegation) | [`3kVZC8…SmSSpT`](https://explorer.solana.com/tx/3kVZC8RDwhyeSHHAoMdaF8pSP43MQFnDB8yW1v8ZkpYr6eQTZBAaYLS6cPzwigJwTctF6b3v4qHrtEvK4gCmSSpT?cluster=devnet) |

**MagicBlock rollup (the 74 kick transactions of that match)**

Rollup transactions are not on the public devnet ledger, so these open with Explorer pointed at the rollup RPC (`https://devnet-as.magicblock.app`). If a page does not load, query the same signature with `getTransaction` against that endpoint.

| Step | Link |
|---|---|
| Start match | [`3wzvQt…xCEVD`](https://explorer.solana.com/tx/3wzvQtMA6phrtTf4UuZPu8EgLBv77tBbua95sueWyBMGCVzvmAYMRSVneMhiwYvFKCtndmtnAaMQwXJx6FzxCEVD?cluster=custom&customUrl=https%3A%2F%2Fdevnet-as.magicblock.app) |
| Commit move (hash only) | [`ge3nPz…yGS`](https://explorer.solana.com/tx/ge3nPzwoizWxVyLG38XrepkC7PLtvAtdGwkHnSoEDrdKX5v37iJ1CHv1oe1eh8XTQZ4mzeF5DxazoDqiNQYyGS?cluster=custom&customUrl=https%3A%2F%2Fdevnet-as.magicblock.app) |
| Reveal move (checked against the hash) | [`5HJszd…XnN`](https://explorer.solana.com/tx/5HJszdZyGbDaXRKEVFEK9CPBJ6oExwkYnG2Qxcnh25dk2aZkmupeYf1zXnyr6rWoy4QUv759Eap9CKcjfJX5vXnN?cluster=custom&customUrl=https%3A%2F%2Fdevnet-as.magicblock.app) |
| Request VRF randomness | [`2Rpp5a…Fc28`](https://explorer.solana.com/tx/2Rpp5ayKFFu5LJMCbfSpE3Sf7PZ5UiAQsGJM16c3YLxxoF9PgA2G63SyUMEB5b7vh2ijKUkt6oDJGq9MB3NrFc28?cluster=custom&customUrl=https%3A%2F%2Fdevnet-as.magicblock.app) |
| VRF oracle callback delivers the randomness | [`2WczQg…i7SQ`](https://explorer.solana.com/tx/2WczQgsTAiDUYATK8PomY2EihiD2NtTGhLHeB5cLRzw2rz2FKiFZhh1vgoFW6G5D9XnJw1m2mJeurztUyGB1i7SQ?cluster=custom&customUrl=https%3A%2F%2Fdevnet-as.magicblock.app) |
| Finalize match | [`4G2kTP…L36qbD`](https://explorer.solana.com/tx/4G2kTPw8osas3etR7NZ4N3s3fvYCRPQeSzKjvfssX345EB1pAaTCSbiMYi2DgkJaCuNMxKpfJGBeY7KXvEL36qbD?cluster=custom&customUrl=https%3A%2F%2Fdevnet-as.magicblock.app) |

**Test-USDC escrow payouts (devnet)**

| What happened | Link |
|---|---|
| Staked match paid out: the vault sent the 2 USDC pot to the winner | [`jSCp6z…NaAhw`](https://explorer.solana.com/tx/jSCp6zyVjwfmFb3bktWw1LAL4CFu696N6yAwTqpS7Z2eazKSuNzaAVQJVWFuhoZx5XnTLsVMxqv5tQXAj1NaAhw?cluster=devnet) |
| Staked match refunded: both players got their 1 USDC back | [`5fDGiL…nVwHC`](https://explorer.solana.com/tx/5fDGiL7uBFHQNCNkLpF31ibw65oSqMD8stWTCWf7Qj5vgjyr5JbntsyDGoQiF4kxLoBfDRbCsPEjwQDqaqMHnwVC?cluster=devnet) |
| Every escrow transaction, as one list | [Escrow authority `4Xe1ta…hhS`](https://explorer.solana.com/address/4Xe1tat6VDrUWr62ikPA7ZHxJv9Wp4PzYhicKGnQ4hhS?cluster=devnet) |

All program activity: [https://explorer.solana.com/address/6DYvVTYp5T3v3hcB7r1N4jjQUSMkT5fbCLKXZe9WywjL?cluster=devnet](https://explorer.solana.com/address/6DYvVTYp5T3v3hcB7r1N4jjQUSMkT5fbCLKXZe9WywjL?cluster=devnet)

## How a match works

```mermaid
sequenceDiagram
    autonumber
    participant P1 as Player 1
    participant P2 as Player 2
    participant L1 as Solana Devnet
    participant ER as MagicBlock rollup

    P1->>L1: create_match + create_session (one wallet approval)
    P2->>L1: join_match + create_session + delegate_match (one approval)
    L1-->>ER: match account delegated to the rollup
    loop every kick
        P1->>ER: commit_move (hash of zone, power, salt)
        P2->>ER: commit_move (hash of dive zone, salt)
        P1->>ER: reveal_move
        P2->>ER: reveal_move
        ER->>ER: request_randomness, VRF oracle calls consume_randomness
        ER->>ER: program resolves goal, save or miss
    end
    ER->>L1: finalize_match (result committed back)
    L1->>L1: settle_match (pays the winner of a staked match)
```

1. **Create.** Player 1 connects a wallet and creates a match (5 or 10 kicks each, optional test-USDC stake held in escrow). The same approval authorises a short-lived match key.
2. **Join.** Player 2 opens the link and joins with one approval. Joining also hands the match account to the MagicBlock rollup.
3. **Commit.** Each kick, striker and keeper pick a zone in secret before the timer ends. Only a hash of the choice plus a random salt is sent, so nobody can react to the other.
4. **Reveal.** Both reveal. The program checks each reveal against its hash.
5. **Randomness.** MagicBlock VRF decides whether a good guess becomes a save and whether a shot goes wide.
6. **Repeat.** Roles swap every kick. The program ends the match as soon as the rules say it is decided.
7. **Settle.** The result is committed back to Solana, a staked match pays the winner from escrow, and the server stores the verified result for history and the leaderboard.

The match key signs every kick, so there are no wallet popups during play. The wallet signs create, join and cancel only.

## Game rules

- **Targets:** five zones: top left, top right, bottom left, bottom right, centre (keys 1 to 5). Keepers dive to one of the same five zones.
- **Power:** shooters also choose a power that trades accuracy against how hard the shot is to save.

  | Power | Saved if the keeper guesses the zone | Goes off target |
  |---|---|---|
  | Controlled | 85% | 2% |
  | Driven | 70% | 8% |
  | Blasted | 50% | 18% |

  A keeper who guesses the wrong zone never saves the shot. These are playtest targets (ruleset v1), not validated balance; the table is versioned and changes only with a new version.
- **Length:** Quick match is 5 kicks each, Full match is 10. Roles swap every kick.
- **Tie:** a level score after all kicks goes to sudden death, in pairs of kicks, for up to 3 pairs. Still level after that, the match is a draw.
- **Timers (enforced on chain):** 8 seconds to commit, 4 seconds to reveal, 30 seconds for the randomness oracle. Anyone can call `advance_timeout` after a deadline.
- **Inactivity:** missing 2 kicks in a row forfeits the match. If both players disappear the match ends as abandoned and stakes are refunded.
- **One rule set, two languages:** the TypeScript reference (`packages/game-rules`) and the Rust rules (`crates/last-shot-rules`) are proven identical by shared test vectors.

## Architecture

```mermaid
flowchart LR
    subgraph Browser
      UI[Next.js + Phaser arena]
      W[Wallet via Reown AppKit]
      K[Match key in localStorage]
    end
    subgraph Solana Devnet
      PRG[Last Shot program]
      ESC[Test-USDC escrow vault]
      DEL[MagicBlock delegation program]
    end
    subgraph MagicBlock
      ER[Ephemeral Rollup validator]
      VRF[VRF oracle]
    end
    subgraph Server
      API[Next.js API routes]
      DB[(Postgres on Neon)]
    end

    UI --> W
    W -- create, join, cancel --> PRG
    K -- commit, reveal, advance, finalize --> ER
    PRG <--> DEL
    DEL <--> ER
    ER <--> VRF
    PRG --- ESC
    UI -- report finished match address --> API
    API -- reads and verifies account --> PRG
    API --> DB
    UI -- history and leaderboard --> API
```

- **The program is the referee.** The browser only renders. Results, timers, scores and payouts are decided by the program.
- **The server is a read model.** It never decides anything. It verifies a finished match from the chain before storing it, and the table can be dropped and rebuilt from the chain.
- **The hidden match key** is a browser keypair that a wallet authorises once per match. It can only play kicks for that match and expires.

## On-chain program reference

| Instruction | Who calls it | What it does |
|---|---|---|
| `create_match` / `create_staked_match` | Player 1 wallet | Creates the match account (and the escrow vault for a staked match) |
| `join_match` / `join_staked_match` | Player 2 wallet | Adds the opponent (and locks their stake) |
| `cancel_unstarted` / `cancel_staked` | Player 1 wallet | Cancels a match nobody joined and refunds any stake |
| `create_session` / `revoke_session` | Player wallet | Authorises or revokes a match key (max 6 hours on chain; the app asks for 3) |
| `delegate_match` | Player wallet | Hands the match account to the MagicBlock rollup |
| `start_match` | Player or match key | Starts the shootout once both players are in |
| `commit_move` | Player or match key | Locks a hashed choice for the current kick |
| `reveal_move` | Player or match key | Reveals the choice; checked against the hash |
| `request_randomness` / `consume_randomness` | Anyone (pays the oracle fee) / VRF oracle | Requests and receives the VRF result for the kick |
| `advance_timeout` | Anyone | Moves the match forward after a missed deadline |
| `finalize_match` | Anyone, once the match is over | Commits the result back to Solana and returns the account to the base layer |
| `settle_match` | Anyone | Pays out a finished staked match (winner takes the pot; a draw or a cancelled match refunds both) |

Match phases: waiting, joined, commit, reveal, randomness, then finished (or cancelled). The state machine and its errors are in `programs/last-shot/src`.

## Wallets and session keys

The lobby uses [Reown AppKit](https://reown.com/appkit) (browser extensions via Wallet Standard, plus WalletConnect for mobile wallets), devnet only. A connected wallet is the player: it signs creating or joining a match (including the stake) and nothing else. That same approval authorises the browser's match key as a session key, so kicks play with no popups, and the join also hands the match to the rollup. Winnings are paid to the wallet's own token account. The app never asks for a seed phrase and refuses non-devnet hosts.

Set `NEXT_PUBLIC_REOWN_PROJECT_ID` (free at https://dashboard.reown.com, and add your site's domain there). The built-in fallback ID only works on localhost.

## Test-USDC stakes

A match can carry an optional stake of 1, 5 or 10 devnet test USDC each (the program allows up to 100). Both stakes are held in an escrow vault owned by the program. The winner takes the pot, a draw refunds both, and cancel and abandoned paths refund too. The stake token is Circle's devnet USDC (`4zMMC9…ncDU`), which has no value and cannot be cashed out.

## Match history and leaderboard

Optional Postgres (Neon works well; set `DATABASE_URL`). It is a read model only: when a match finishes and is back on the base layer, the client calls `POST /api/matches/report` with just the match address, and the server reads and verifies the account from Solana before storing it. Nothing the client sends is trusted, and the table can be dropped and rebuilt. Tables are created on first use (`apps/web/db/schema.sql`). It serves `/leaderboard`, `GET /api/leaderboard` and `GET /api/players/<address>`. Without `DATABASE_URL` these return 503 and the game works as before.

![Leaderboard](docs/img/leaderboard.jpg)

To rebuild or backfill the table from the chain (prints SQL; safe to repeat):

```bash
pnpm --filter @last-shot/web exec tsx scripts/backfill.ts | psql "$DATABASE_URL"
```

## Run it locally

You need Node 24 and pnpm. The Rust toolchain and Solana CLI are only needed to build or deploy the program.

```bash
git clone https://github.com/emperorsixpacks/last-shot.git
cd last-shot
cp .env.example apps/web/.env.local     # fill in NEXT_PUBLIC_REOWN_PROJECT_ID; DATABASE_URL is optional
pnpm install
pnpm dev                                # http://localhost:3000 (try /practice, no wallet needed)
```

Environment variables (see `.env.example`):

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_SOLANA_CLUSTER` | Must be `devnet`. The app refuses mainnet hosts |
| `NEXT_PUBLIC_SOLANA_RPC_URL` | Devnet RPC. The public one is rate limited; use a dedicated URL for heavy use |
| `NEXT_PUBLIC_ER_RPC_URL` | MagicBlock devnet rollup validator (`devnet-as`, `devnet-eu` or `devnet-us`). It must match the validator the match was delegated to |
| `NEXT_PUBLIC_PROGRAM_ID` | The deployed program id |
| `NEXT_PUBLIC_REOWN_PROJECT_ID` | Reown AppKit project id |
| `DATABASE_URL` | Optional Postgres for history and leaderboard |

## Tests

```bash
pnpm test                # TypeScript: rules (16) and chain client (14, plus 8 live-devnet tests skipped by default)
pnpm typecheck && pnpm build
cargo test --workspace   # Rust: rules (8) and program state machine (23)
```

Regenerate cross-language fixtures after changing a rule (TypeScript is the reference):

```bash
UPDATE_FIXTURES=1 pnpm --filter @last-shot/game-rules test
UPDATE_FIXTURES=1 cargo test -p last-shot --lib account_layout
cargo test --workspace     # Rust must now agree with the new vectors
```

The live checks were also run with two real browsers playing full matches against devnet (see [docs/INTEGRATION.md](docs/INTEGRATION.md)).

## Deploying

Build and upgrade the program (needs the Solana CLI toolchain):

```bash
cargo build-sbf --manifest-path programs/last-shot/Cargo.toml   # -> target/deploy/last_shot.so
solana -u devnet program deploy target/deploy/last_shot.so \
  --program-id target/deploy/last_shot-keypair.json \
  --keypair <upgrade-authority-keypair> --upgrade-authority <upgrade-authority-keypair>
```

Regenerate the IDL (needs no Anchor CLI):

```bash
cargo test -p last-shot --features idl-build --lib -- --nocapture __anchor_private_print_idl_program
```

The web app deploys on Vercel (project root `apps/web`) and Render. The `allowBuilds` list in `pnpm-workspace.yaml` declares which dependencies may run install scripts, which pnpm requires in CI.

## Repository layout

```
apps/web/               Next.js shell + Phaser arena (renderer only, never decides results)
packages/game-rules/    TS reference rules, commitments, tests, fixture generator
packages/chain-client/  PDAs, instruction builders, account decoder, devnet guard
crates/last-shot-rules/ Rust rules, checked against the shared fixtures
programs/last-shot/     Anchor program (anchor-lang 1.2.2, MagicBlock SDK 0.20.1)
tests/fixtures/         Vectors that bind TS and Rust together
docs/                   Design, backlog, integration contract, screenshots
```

## Status and known limits

| Area | State |
|---|---|
| Practice match vs a bot | Playable on desktop and mobile. Uses local randomness, so results are not verifiable |
| Rules (TS and Rust) | Identical, proven by shared fixtures |
| Anchor program | State machine tested on host; deployed to devnet; run through full matches on a MagicBlock rollup |
| Two-player play | Create and join by link with a connected wallet, hidden commit-reveal, VRF, finalize, session keys. Verified with two real browsers, one wallet approval per player per match |
| Test-USDC stakes | Escrow verified live on devnet (winner received the pot); refund paths (cancel, abandoned) verified live |
| Leaderboard and history | Live, verified against the chain before storing |

**Not yet verified:** real wallet apps (Phantom, Solflare, WalletConnect on mobile), a staked match through a connected wallet in the browser, many concurrent matches, and Reown social and email logins on Solana devnet. The balance table is a playtest target. The free Render host sleeps when idle, so the first load can take about 30 seconds (the lobby shows a loading screen while it wakes). The program is upgradeable and the upgrade authority is a throwaway devnet key, which is fine for devnet and would not be for anything with value.
