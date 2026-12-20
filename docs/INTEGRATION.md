# Integration contract (LS-006)

Status as of 2026-12-20. Read the **Verified vs not verified** section before trusting anything else here.

## Version matrix

| Component | Version | Source of truth |
|---|---|---|
| `anchor-lang` | `=1.2.2` | Both MagicBlock crates declare `anchor-lang = "1.2.2"`. Anchor `2.0.0-rc.x` exists on crates.io but is not what the SDKs target. |
| `ephemeral-rollups-sdk` (Rust) | `=0.20.1`, features `anchor`, `vrf` | Targets **MagicBlock Validator v2** (SDK README). The 0.17.x line is Validator v1. |
| `ephemeral-vrf-sdk` | 0.20.1 (via the feature above) | |
| `@magicblock-labs/ephemeral-rollups-sdk` (TS) | `0.20.1` | Rust and TS SDKs share version numbers. |
| `@solana/web3.js` | `^1.99` | Required by the TS SDK. |
| Cluster | Solana **Devnet** / localnet only | `packages/chain-client/src/config.ts` refuses everything else. |

## Devnet endpoints (queried 2026-12-20)

| Region | RPC | Validator identity | `getVersion` |
|---|---|---|---|
| EU | `https://devnet-eu.magicblock.app` | `MEUGGrYPxKk17hCr7wpT6s8dtNokZj5U2L57vjYMS8e` | core 2.2.0 |
| US | `https://devnet-us.magicblock.app` | `MUS3hc9TCw4cGC12vHNoYcCGzJG1txjgQLZWVoeNHNd` | core 2.1.3 |
| Asia | `https://devnet-as.magicblock.app` | `MAS1Dt9qreoRMQ14YQuhg8UTZMMzDdKhmkZMECCzk57` | core 2.1.3 |

`curl` total time for `getLatestBlockhash` from the dev machine, including a fresh TLS handshake each call, was 0.5–1.0 s. That shows the endpoints are reachable. It is **not** an in-game latency figure; measure action-to-ER feedback from a browser over a kept-alive connection before quoting numbers.

Fixed addresses used by the client (from the SDK constants): VRF program `Vrf1RNUjXmQGjmQrQLvJHs9SNkvDJEsRVFPkfSQUwGz`, ephemeral oracle queue `5hBR571xnXppuCPveTrctfTU7tJLSN94nq7kv7FRK5Tc`.

## Protocol (one account, `Match`)

```
base layer                          ephemeral rollup
create_match -> join_match -> delegate_match ──► start_match
(cancel_unstarted while waiting)                  │
                                   ┌──────────────┘
                                   ▼
                          commit_move (both)  ── 8 s
                                   ▼
                          reveal_move (both)  ── 4 s
                                   ▼
                          request_randomness (once)
                                   ▼
                          consume_randomness  ◄── VRF callback, 30 s window
                                   ▼   next kick, or
                          finalize_match ──► commit + undelegate to base layer
```

- **Hidden moves (LS-004 decision):** public commit-reveal, `SHA-256(domain ‖ match ‖ kick ‖ role ‖ choice ‖ salt)`. No reveal is accepted until both commitments are on-chain, so neither player can pick after seeing the other. The second revealer can see the first reveal, but is already bound by their commitment; withholding forfeits the kick, which is never better than revealing. This does **not** rely on TEE or private RPC. The MagicBlock private-RPS example was not run.
- **Randomness:** one VRF request per kick, bound to `(match, kick)`. The callback must be signed by the scoped VRF identity PDA (`#[vrf_callback]`). A second or stale callback fails because the phase has moved on. If the oracle does not answer in 30 s the match is **cancelled**; it never rerolls.
- **Timeouts** are permissionless (`advance_timeout`) and use cluster time. Striker inactive: miss. Keeper inactive: goal. Both: match cancelled. Two consecutive inactive kicks by one player forfeit the match.
- **Result:** the winner is whatever the program computed. Clients only animate it.

## Verified vs not verified

Verified by running code in this repo:
- Rust and TypeScript produce identical randomness derivation, kick resolution, commitment hashes and shooter order (`tests/fixtures/vectors.json`, 78 + 375 + 4 + 26 vectors).
- The TS account decoder reads bytes produced by the Rust account serializer (`tests/fixtures/match_account.json`).
- TS instruction discriminators and account counts match the Anchor-generated IDL.
- The program state machine passes 16 host unit tests (commit/reveal rules, replay and stale callback, every timeout path, inactivity forfeit, oracle failure, tiebreak and draw).
- The program type-checks against the real SDK macros and **builds for SBF** (`cargo build-sbf`, platform-tools v1.57): `last_shot.so`, 395 KB, no stack-frame warnings.

**Not verified. Do not claim these work:**
- No deployment, no transaction on devnet or on an ephemeral rollup. The program id (`6DYvVTYp5T3v3hcB7r1N4jjQUSMkT5fbCLKXZe9WywjL`) is the address of a keypair `cargo build-sbf` generated in the gitignored `target/deploy/`. Deploying from another machine means generating your own keypair and running `anchor keys sync`.
- Delegation, commit-and-undelegate and the VRF round trip have never executed. Whether the macros behave as documented on the live validator, how long the oracle takes, and what it costs are unknown.
- Session keys (LS-005 / LS-036) are not integrated. Gameplay instructions currently require the player's wallet signature each time.
- No credit vault or settlement (LS-037, P1). The program holds no funds.
- The browser does not yet talk to the chain: the web app only has the practice mode.
- 8 s / 4 s / 30 s windows are guesses; real ER and oracle latency may make them too tight.
- Compute-unit cost per instruction. The SBF build only shows the program compiles and links; nothing has executed on a validator, so CU use (SHA-256 in `reveal`, the callback budget the oracle grants) is unmeasured.

## Failure handling

| Failure | Behaviour |
|---|---|
| Opponent never locks a move | `advance_timeout` forfeits that role for the kick |
| Opponent locks but never reveals | same, only the non-revealer forfeits |
| Both silent | match cancelled |
| Oracle silent 30 s | match cancelled, no reroll |
| Duplicate/spoofed callback | rejected: wrong phase, or missing identity signer |
| Player misses 2 kicks in a row | forfeits the match |
| Lost salt after refresh | that kick is forfeited at reveal timeout (client must persist the salt for the active kick) |

## Local validator test (verified 2026-12-20)

`LOCAL_E2E=1 pnpm --filter @last-shot/chain-client exec vitest run src/local.e2e.test.ts` against
`solana-test-validator --bpf-program <id> target/deploy/last_shot.so` passes (2 tests): create → join →
session create (non-player and >6h expiry refused) → start/commit/reveal driven by a session key →
stranger refused → duplicate commit, early reveal and wrong salt refused → session revoke closes the token →
a silent opponent can only be timed out after the window (`TooEarly` before it).
Not covered locally: delegation, VRF request/callback, commit-and-undelegate (need MagicBlock programs on devnet).
Compute units per instruction were not recorded.

### Local run with MagicBlock programs cloned from devnet (2026-12-20)

Start: `solana-test-validator --url devnet --clone-upgradeable-program DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh --clone-upgradeable-program Vrf1RNUjXmQGjmQrQLvJHs9SNkvDJEsRVFPkfSQUwGz --clone 5hBR571xnXppuCPveTrctfTU7tJLSN94nq7kv7FRK5Tc --bpf-program <id> target/deploy/last_shot.so`

- **Verified:** `delegate_match` succeeds locally (refused before JOINED; afterwards the match account is owned by the delegation program).
- **Finding:** the devnet ephemeral oracle queue is *owned by the delegation program* (it is delegated into the ER). On a base-layer validator the VRF program rejects it ("Invalid account owner"), so `request_randomness` must be sent to an ER. That test is `it.skip`'d.
- **Still needs devnet + an ER:** the VRF request/callback, ER-side commit/reveal, commit-and-undelegate.

## Live devnet + ER run (verified 2026-12-20)

Program `6DYvVTYp5T3v3hcB7r1N4jjQUSMkT5fbCLKXZe9WywjL` deployed to devnet (upgradeable; authority is the throwaway wallet
`AeFdNPAwVUYJygRWqtyoF3AA4JTWUu45KRDRTm8yY2UM`). Script: `packages/chain-client/src/devnet.spike.test.ts`
(`ER_URL=https://devnet-as.magicblock.app DEVNET_SPIKE=1 FUNDER=<keypair> pnpm exec vitest run src/devnet.spike.test.ts`; results are appended to `/tmp/spike.log`).

Full match, two fresh wallets: create → join → delegate (base) → start/commit/reveal/VRF request ×16 kicks (ER) → finalize (commit + undelegate).
Result: 6–6 after regulation + 3 sudden-death pairs → draw (`winner=2`, `endReason=Completed`), 16 history records, account back on base layer owned by the program on the first poll after finalize.

Measured from this machine (one sandbox, one network path; indicative only):
- VRF request → callback applied: ~0.62–0.65 s on every kick.
- One kick (parallel commits, parallel reveals, VRF request, callback): ~4.5–5.4 s wall, dominated by 3 sequential round trips.
- Compute units: create 18k, join 13k, delegate 78k, start 13k, commit 13k, reveal 27k, request randomness 44k, finalize 46k.

Findings:
1. **Delegation picks the validator.** With `DelegateConfig::default()` the match was assigned to the Asia validator (`MAS1…`), not the EU one. Sending to another ER makes the account read-only (`Account is immutable`). The client must send to the validator named in the delegation record, or the program should pass an explicit validator. Not yet done: `.env.example` now defaults to the Asia endpoint.
2. **The 8 s commit window is tight** for a client that waits for default confirmation polling (a slow client got `TooLate` — the on-chain deadline works). Fast signature polling (100 ms) is required.
3. The oracle queue lives in the ER, so VRF requests only work there.

Not verified: other regions' latency from players' networks, behaviour with real browsers, forfeit/timeouts on the ER, VRF failure/oracle-silent path, session keys on the ER.

## Two-player web flow (verified 2026-12-20)

`/play` (lobby) and `/play/<match address>` (match). Burner keypair in `localStorage` (`ls-burner-v1`, devnet only, shown with its address
so it can be funded); salts in `sessionStorage` so a reload can still reveal. The browser reconciles by polling the account (350 ms on the
rollup, 1.5 s on the base layer), so a missed update is corrected on the next poll. Anyone's client may call `advance_timeout` once the
on-chain deadline plus one second has passed, so a missing player cannot freeze the match.

Verified with two separate headless Chrome processes against devnet (script was in the session scratchpad, not committed): create → share link →
join → delegate → host kick-off → full matches played by two randomised bots → finalize → both browsers show the mirrored final score and
"Result written back to Solana devnet". One run reached sudden death. Forfeit behaviour was seen incidentally when a test bot was too slow
(`No dive` / `Timed out`; two missed kicks in a row forfeits the match).

Known issues:
- Earlier runs showed one player "going stale" and forfeiting (~3 of 11 runs). Diagnostics added to the app (poll counters, account slot, long-task monitor,
  never applying an older account snapshot) showed zero poll errors and no main-thread stalls; the stall was in my test bot, which waited up to 30 s to click
  a button hidden behind the result banner, so it missed its 8 s window. After capping the bot's click timeouts, every completed run (including 14-kick
  sudden death) had no forfeits. Treated as a test-harness artifact, not proven impossible on a slow real device: a tab that is frozen for 16 s would still
  forfeit (two missed kicks in a row ends the match by design).
- Needs devnet SOL in each browser wallet (about 0.03 for the creator, 0.005 for the joiner). The devnet faucet RPC is closed to scripts.
- Clock skew between a player's machine and the rollup shifts the countdown ring and when a client attempts a timeout.
- The 0.01 SOL left in the project's throwaway funder wallet is not enough for more test runs.
- Not verified: real phones, other regions, sessions keys on the rollup, wallet-adapter wallets, concurrent matches.

## Test-USDC stakes (built 2026-12-20)

Devnet only. The stake token is Circle's devnet USDC `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU` (6 decimals, valueless). The program accepts
any SPL mint; the web client only ever creates or joins matches in that mint (`isSupportedStakeMint`), and shows "not supported" otherwise.
Real (mainnet) USDC is deliberately unsupported: no mainnet paths, no cash-out.

Program (`create_staked_match`, `join_staked_match`, `cancel_staked`, `settle_match`; `Match` gained `stake`, `mint`, `paid`):
- Creator's stake is locked in a per-match vault token account (`["vault", match]`, authority PDA `["vault-auth"]`) in the same transaction that creates the match.
- The plain `join_match` and `cancel_unstarted` refuse staked matches, so nobody can be in a staked match without paying, and cancelling always refunds.
- After `finalize_match` returns the account to the base layer, anyone can call `settle_match`: winner takes the pot; draws, cancellations
  (oracle silent, both idle) refund both; a forfeit pays the other player. `paid` makes it single-use. Token accounts must belong to the players.
- Vault accounts are left open (empty) after settling; rent stays in them. Stake is capped at 100 USDC per player.

Verified: 23 host tests (payout rules, bounds, layout fixture) and, on a local validator with a throwaway mint, create → unpaid join refused →
wrong token account refused → staked join → settle before the end refused → cancelled match refunds both once → second settle refused;
a silent opponent forfeits and the other player receives the whole pot; unjoined staked cancel refunds and closes both accounts.
Upgraded the devnet program in place (same address); an unstaked 10-kick match still ran end to end after the layout change.
Live (2026-12-20, devnet, real Circle devnet USDC, two browsers): 1 USDC stake each. The match ended by forfeit (one browser stopped acting, see the stale-view
issue above); the winner's browser received the pot and on-chain balances matched exactly (winner 3 → 4, loser 3 → 2, vault empty). Both result screens said so.
Live refunds (devnet USDC, two browsers): cancelling an unjoined staked match returned the stake (0.5 → 1.5); a joined match where nobody played was cancelled by the program and both stakes returned (1.5 / 1.5), result screen "Your 1.00 test USDC stake was returned".
Not verified live: a drawn match refund (same code path as cancel refund, verified locally); settle while the match is delegated is correctly impossible but untested live.
