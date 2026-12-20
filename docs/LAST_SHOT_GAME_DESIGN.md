# LAST SHOT
## Game design, visual system and technical architecture
Version 0.1 • 20 December 2026 • Devnet prototype

### 1. Product thesis
Last Shot is an original, head-to-head competitive football penalty shootout for the browser. Two players alternate between striker and goalkeeper, reading each other's choices and trying to win a short match. MagicBlock powers the authoritative multiplayer state; Solana records the match and settles demonstration-only credits. The sport-inspired aesthetic is original, not a copy of an existing betting or football game.

**Player promise:** choose your target, read your opponent, make the decisive save, and inspect the match's verifiable result.

**Prototype boundaries:** Solana Devnet only; free, fictional, nonredeemable test credits with no real monetary value, cash-out, purchases, mainnet endpoints, deposit addresses or external exchange integration. For a real deployment, substantially different regulatory, security and player-protection work would be required. A testnet demonstration is not approval to offer wagering.

**Success criteria:** two independent browser sessions can create/join a match, play every kick, reconnect after interruption, receive the same result, and inspect the committed base-chain state. The game must also be fun in no-wallet practice mode.

### 2. Research findings and decisions
| Source / primitive | Implication for Last Shot |
|---|---|
| MagicBlock Engine examples: delegated counter, dice VRF, RPS with hidden moves, session keys, magic actions | Run four separate integration spikes before composing the game. The hidden-move example is a useful reference; do not blindly reuse its trust model. |
| MagicBlock Validator and engine | Keep authoritative gameplay state in delegated Solana accounts, submit actions to the ER RPC, subscribe to updates, commit back to base chain. Distinguish ER acceptance from Solana settlement. |
| MagicBlock Solana VRF | Request verified randomness only after choices are locked; authenticate callback and bind it to a single pending kick. Oracle proof verification does not solve liveness, front-running or gameplay authorization on its own. |
| MagicBlock Session Keys | Reduce approvals for gameplay actions; explicitly scope actions to current match and player and enforce expiry/revocation. No authority to transfer test credits or settle a match. |
| Solana / Anchor | Implement constraints and state transitions in Rust, test locally before devnet and reject unauthorized accounts and actions. |
| Phaser | Browser-first 2D game engine with unified mouse/touch inputs. Use a 2.5D perspective, original art, animation and sound; avoid building a full 3D physics engine initially. |

### 3. Game design
**Genre:** arcade sports, tactical PvP. **Camera:** facing goal from the penalty spot, with slight perspective. **Platform:** web mobile + desktop. **Match format:** 10 shots per player (20 kicks) in standard mode; 5 per player in an explicitly labeled quick demo. Both participants lock the format before starting. Each pair of kicks gives both players the striker role once. No early termination until both have an equal number of attempts. If regulation ends tied, play up to three additional paired rounds; if still tied, record a draw and return test credits. Alternate which player shoots first per pair to reduce ordering advantages; VRF chooses the initial order if the integration supports it, otherwise use a fixed transparent rule with subsequent alternation.

#### Core loop
1. Create or join room by shareable invitation; choose a name locally and agree to format.
2. Enter a short practice/tutorial shot if needed; indicate wallet/network and connection state clearly.
3. Players ready up. Optional demonstration credits are locked only on Devnet, not required for practice.
4. Striker selects a target and power; goalkeeper independently selects a dive target. Both selections must be hidden until locked.
5. Reveal choices, request randomness, and resolve the kick in the program. The client animates the authoritative result.
6. Update score and kick markers; swap roles. Repeat until regulation/tiebreak completes.
7. Show final score and replayable kick log; confirm Solana result and any test-credit settlement as separate states.

#### Controls and strategy
- Five target areas: top left, top right, bottom left, bottom right, center. Use the same coordinate system for both players.
- Shooter: aim by tapping/clicking a target; select controlled, driven or blasted power; press Shoot to lock choice. Goalkeeper: choose dive target and press Commit dive. Keyboard shortcuts 1–5 and Enter with visible accessible equivalents; simple buttons on mobile.
- Goalkeeper sees a run-up animation, not the striker's selected target/power before lock. Striker sees only that the keeper has or has not locked.
- Aiming reticle and charge animation are expressive. Client-reported reaction time, drag speed, physics collisions, or FPS never decide the authoritative outcome.
- **Prototype rules to playtest, not empirically validated:** derive independent uniform integers from verified randomness using domain-separated hashing/rejection sampling. The following table is a starting balance configuration, embedded in a versioned ruleset, identical for each participant.

| Power | Miss probability | Save if keeper chooses exact zone, conditional on valid shot | Design intent |
|---|---:|---:|---|
| Controlled | 2% | 85% | Accurate but easier to stop |
| Driven | 8% | 70% | Balanced |
| Blasted | 18% | 50% | Difficult to save, easier to miss |

For MVP, nonmatching keeper zones cannot save. Resolve miss first, then exact-zone save, otherwise goal. Use integer basis points and checked arithmetic; maintain shared vectors across Rust and TS. No paid boosts, odds feeds, jackpots or monetization. Rebalance only through a new ruleset version, never during a game. This is tactical prediction/choice plus randomized uncertainty, not a claim of physics skill or a guaranteed fairness model.

#### States and timing (initial playtest targets)
- Lobby/ready: configurable join deadline, proposed 120 s for a live invitation, cancel possible before both ready.
- Commit choices: 8 s from authoritative phase start, visible countdown.
- Reveal: 4 s deadline; honest clients automatically reveal from local secrets after both commits.
- Oracle pending: show verifying status; no fresh random request after a valid request has been accepted. Retry transport only. Use an explicit bounded recovery window, initially 30 s, and cancel/refund demo credits on confirmed unrecoverable oracle/ER failure rather than reroll a known result.
- Animation: ~1.2–1.8 s total, no wallet popup. Result overlay ~0.6 s. Next kick automatically begins when protocol state permits.
- Non-submission by one participant before commitment/reveal deadline counts the inactive player as having forfeited that kick (striker inactive = no goal; keeper inactive = goal); if both are inactive, abandon/cancel the match with demo-credit refund. Define consecutive inactivity cap (proposed 2 kicks) and test outcomes for both roles. Timeouts must be based on verified phase state/time, not a browser countdown. No client or admin unilateral score mutation.
- Reconnect: show current snapshot and pending commitment/reveal, restore secret from session-scoped storage when possible, re-subscribe, and avoid replaying already accepted actions. Explain that losing local reveal secret can forfeit that kick.

### 4. Visual design system
**Art direction: Floodlight Noir.** Dark night stadium, rich grass, cool teal/icy highlights, warm amber details, crisp sports-broadcast HUD. Original kits, badges, and illustrations. Avoid using branded team crests, athlete likenesses, another game's artwork or another betting app's exact interfaces.

#### Design tokens (CSS variables)
| Token | Value | Use |
|---|---|---|
| --bg | #07120F | App shell |
| --surface | #10231E | Cards and HUD |
| --surface-raised | #18362E | Active panel |
| --border | #315047 | Panel outline |
| --fg | #F3F8F5 | Main text |
| --muted | #B0C4BC | Supporting text |
| --accent | #68F5C2 | Primary controls, active role, aim |
| --accent-ink | #07120F | Text on bright accent |
| --warning | #FFC66D | Waiting/timeout warning |
| --danger | #FF8290 | Error, missed shot |
| --info | #9DCCFF | Verification and network |
| --goal | #62E8A4 | Goal marker + G label/icon |
| --save | #FFD078 | Save marker + glove/icon |
| --miss | #FF8290 | Miss marker + X |
| --radius-sm | 8px | Input |
| --radius-md | 12px | Panel |
| --radius-lg | 20px | Arena frame/card |
| --space | 4px baseline | 4, 8, 12, 16, 24, 32, 48 |

Typography: Space Grotesk (headings and score), Inter (body and controls), with system fallbacks. Score uses tabular figures. Scale: 12px secondary, 14px metadata, 16px body/control, 20px section, 28px heading, 40px–64px scoreboard. Avoid tiny text, color-only information, checkerboard of cards, decorative badges and unnecessary copy. Validate contrast, large touch targets (44px minimum), focus and reduced-motion behavior before shipping. Status uses both an icon/text and color.

#### Screen map
| Screen | Layout, actions and states |
|---|---|
| Home | Small wordmark; Practice / Create match / Join match; recent results only if available; prominent Devnet & fictional credits label. |
| Practice | Same goal, shooter/keeper controls and animation as PvP. Local opponent, clearly labeled. No wallet requirement. |
| Connect | Wallet connect; wrong-network warning, Devnet status and insufficient faucet SOL guidance. Never request seed phrase. |
| Lobby | Room ID/share link, player cards, readiness, locked rules, demo credits if enabled; waiting/join/ready/cancel states. |
| Arena | Goal and pitch as hero, player avatars/score, kick markers, role, phase countdown, role-specific action surface; small network indicator and reconnect overlay. No persistent sidebar over play area. |
| Result | Winner/draw, final score, kick history, Rematch / Back to lobby; Result committed versus credits settled; explorer transaction link with correct Devnet cluster. |
| Verification | Ruleset version, match address, phase/round, outcome log, request/callback refs and confirmed settlement signature when available. No blanket 'provably fair' badge. |

**Arena desktop wireframe**
```
  LAST SHOT                  DEVNET • connected
  YOU    3   [G G S G]      2    OPPONENT [G M G S]
                  KICK 9/20 • YOUR SHOT • 08s
  ┌───────────────────────────────────────────────────────┐
  │               Night stadium / floodlights              │
  │         ╔═══════ GOAL / NET ═════════╗                  │
  │         ║  TL                    TR  ║                  │
  │         ║              C             ║                  │
  │         ║  BL       KEEPER        BR ║                  │
  │         ╚════════════════════════════╝                  │
  │                       ⚽                                │
  └───────────────────────────────────────────────────────┘
   Aim at a zone     Controlled | Driven | Blasted
                     [ SHOOT ]
  Opponent choosing…
```
Mobile: keep score compact, use a portrait arena with the goal centered above touch controls; fix the main action in a safe-area-aware bottom panel without covering the ball or goal; keyboard controls available on desktop. Respect browser resizing and reduced motion. Match scene and dashboard use the same tokens.

#### Reusable components
Button (primary, secondary, destructive, disabled, pending), player badge, scoreboard, round markers (pending/goal/save/miss), phase timer, goal-zone control, power selector, ready card, transaction status, reconnect/timeout panel, result summary, verification drawer, toast. State-dependent labels: Selecting → Locked → Revealing → Verifying → Goal/Save/Miss; do not display an outcome until confirmed by game state.

#### Scene assets and motion
- Original stadium backdrop (layered sky/crowd/floodlights), field texture and goal/net foreground; keep clear contrast behind HUD.
- Original goalkeeper: idle, dive left/right (high/low), center block, recovery. Striker: idle, approach, kick. Ball: sprite/mesh with shadow; goal net ripple after goal.
- Sound: original/appropriately licensed kick, crowd ambience, net hit, glove save, referee cue and subtle UI feedback; mute control. Sound should reinforce state, not fake crowd intensity around credit amounts.
- Use sprite sheets/atlases; lazy-load details. Animate shot trajectory and save based on resolved zone/outcome; no authoritative physics in renderer. Target 60 FPS on supported devices and smooth fallback; measure on representative Android and desktop devices, not assume.

### 5. System architecture
```
Browser (Next.js shell + Phaser scene + wallet + session signer)
        |  Devnet RPC + websocket: create/join/ready/settle
        |  ER RPC + websocket: commit/reveal/resolve game moves
        v
Anchor program | Base chain match registry + demo-credit vault
        | delegate only game state / relevant round state
        v
MagicBlock Ephemeral Rollup | authoritative live state
        | request verified randomness after choices locked
        v
MagicBlock VRF callback --> resolve current kick exactly once
        | commit + undelegate final state and verify base result
        v
Solana Devnet settlement | draw/refund or award fictional credits
```

**Do not stream 60 FPS movements on-chain.** Visual client runs locally; authoritative submissions concern discrete game decisions and phase transitions. A server is optional for room discovery, analytics and relay/crank liveness, never the trusted winner calculator. Start with share links plus RPC, no database. Add Postgres / read-only indexer only if querying lobby history becomes necessary.

#### Accounts (proposed, validate constraints in spike)
- MatchConfig PDA `["match", creator, nonce]`: player keys, match ID, ruleset version, format, initial roles, immutable demo-credit parameters, phase and expiry. Keep reserved mutable fields or use separate state.
- MatchState PDA `["state", match]`: active phase, pair/kick index, role, score A/B, kick history or bounded summary, phase deadlines, result, pending randomness identity, last applied sequence number; delegate to ER. Must be canonically linked to registry.
- KickState PDA or bounded fields in MatchState: round/kick ID, shooter/keeper commitments, reveal payloads, pending request identity, fulfillment flag, result. No public reveals until both commits. Model fixed-size storage and account rent.
- Optional demo-credit vault PDA/ATA: fixed allowlisted test mint only; base-chain authority controlled by program PDA, no user or session signer as vault authority. Record funding status, max amounts and settled flag; prefer zero-economic-value game credits for demo and disable token mode entirely when no mint is configured.

#### Program interface (conceptual, not SDK-verified signatures)
Base: `create_match`, `join_match`, `ready`, `cancel_unstarted`, `fund_demo_credits` (optional), `delegate_game`, `settle_demo_credits`, `refund_demo_credits`.
ER: `commit_move`, `reveal_move`, `request_kick_randomness`, `consume_randomness`, `advance_phase`, `resolve_timeout`, `finalize_match`, `commit_and_undelegate`.
Potential permissionless crank for deadlines and finalize. Each instruction validates signer/authorized session, ownership, PDA derivation, expected match, phase, kick ID, deadline and sequence. Session cannot authorize transfers, match funding, policy updates or force wins. Verify VRF callback signer, queue/request linkage and expected kick, and make callback idempotent or explicitly reject repeats. No raw `set_score` endpoint.

#### Hidden-move protocol
Each player chooses once per kick and generates a fresh cryptographically secure random salt. Commit `SHA-256(domain || match_pubkey || kick_index_le || role || choice_canonical_bytes || salt_32)`, with fixed-width encoding, explicit version, and documented cross-language test vectors. Program records exactly one commitment per role. Reject early reveal until both commitments recorded; compare hash against reveal. Although public transaction observability can leak reveals, neither player may replace a locked commitment. If a party refuses to reveal, apply explicit deadline rule. Use HTTPS/browser secure randomness. Store secrets only as needed for current match; clear after resolution. Evaluate MagicBlock private RPS example as alternative, but do not assume private visibility without verifying its model and limitations.

**VRF sequence:** both commitments → both valid reveals → unique pending VRF request → authenticated callback → deterministic outcome → score/kick resolution. Do not let caller choose favorable request seeds or reroll after a callback. Use domain-separated derived random values, versioned rules and bounded integer math. Reconcile base-chain state only once final state has committed and delegated ownership is restored as required by selected SDK. If ER execution succeeds but base-chain write is delayed, show pending finalization; check canonical state before any retry. Treat commit, undelegation and payout as separate confirmation boundaries unless the chosen SDK's tested atomic path proves otherwise.

#### Client organization
```
last-shot/
  apps/web/                 # Next.js shell, lobby, result
    src/components/ui/      # themed design-system primitives
    src/features/match/     # room + authoritative UI state
    src/features/wallet/    # base/ER clients, sessions
    src/game/               # Phaser scenes, input, render adapters
    src/styles/tokens.css
  programs/last-shot/       # Anchor Rust state, instructions, rules
  packages/game-rules/      # TS reference rules + shared fixtures
  packages/chain-client/    # IDL, RPC routes, typed instruction builders
  tests/                    # cross-language, integration, E2E
  assets/                   # original sprites, sound, license manifest
  docs/                     # GDD, architecture, decisions, backlog
```

### 6. Verification and acceptance criteria
- Deterministic replays: same choices and verified randomness always produce same result in Rust and TS. Exhaustively test zones/powers and simulate rates; not a fairness certification.
- Protocol: invalid signers, role swap, premature/duplicate commit/reveal, invalid salts, late moves, wrong match/round, spoofed callback, duplicate callback, unknown mint, account substitution, insufficient test balance, invalid settlement and overflow all rejected.
- Equality: both players get identical opportunities; tie after paired rounds only; no score changes after finalization.
- Recovery: refresh browser before/after commitment, reveal, ER update, callback, final commit, and settlement. Simulate oracle unavailable, websocket disconnect, ER unavailable, RPC transaction accepted but response lost, and loss of session secret. Confirm no duplicate requests or transfers; define terminal state when recovery not possible.
- Wallet/signing: one normal session authorization where compatible; only scoped gameplay uses session signer; expired/revoked session fails; explicitly authorize optional demo-credit funding.
- Testnet guard: validate cluster ID/config/program IDs/test mint; no mainnet transaction or real payment paths; fictional credit labels everywhere amounts occur.
- UX: desktop/mobile; touch and keyboard; readable score, clear phase, no opponent move leak before lock, responsive reconnect/waiting, result never shown prematurely; mute and reduced motion; measured frame time, action-to-ER feedback and ER-to-base settlement timings logged without secrets.

### 7. Scope and sequencing
**P0 playable vertical slice:** original arena, local practice with shot/dive, deterministic resolver, two-browser shared match, explicit hidden moves, ER + VRF, state recovery, final score commit, and Devnet guard. **P1:** scoped sessions, optional fictional credit vault with tested settle/refund, verification drawer and polish. Keep the multiplayer game working independently of credits.

Defer full 3D models, live sports data, NFTs, tournaments, player marketplace, house odds, paid items, public matchmaking, chat, mainnet and any real-money feature. Build only what makes the actual demo compelling.

### 8. Research links (checked 20 December 2026)
- MagicBlock source integration examples (counter, private RPS, roll dice, sessions, SPL tokens): https://github.com/magicblock-labs/magicblock-engine-examples
- MagicBlock Validator: https://github.com/magicblock-labs/magicblock-validator
- MagicBlock VRF + request/callback example: https://github.com/magicblock-labs/solana-vrf
- MagicBlock Session Keys repository: https://github.com/magicblock-labs/session-keys
- MagicBlock official developer resources: https://www.magicblock.xyz/
- Phaser guides and versioned API: https://phaser.io/oss/docs
- Phaser input: https://phaser.io/oss/docs/phaser/concepts/input
- Solana Anchor program quickstart: https://solana.com/developers/docs/programs/build-first-program
- Solana token devnet quickstart: https://solana.com/developers/docs/tokens/quickstart
- Solana security programs/address validation: https://solana.com/developers/docs/tools/security

Open questions: exact SDK/Anchor compatibility, Devnet ER endpoints and availability, VRF latency and economics, session authorization semantics, recovery/finalization behavior, and timings must be verified with running integration spikes. No live contracts, game, RPC benchmarks or audits were performed for this design. Art direction and rules are proposed design decisions requiring approval/playtesting.
