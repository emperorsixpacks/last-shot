# Last Shot — implementation backlog
Version 0.1 • 20 December 2026

Use this alongside `LAST_SHOT_GAME_DESIGN.md`. P0 = mandatory playable vertical slice; P1 = approved testnet credit showcase and polish; P2 = deferred. Estimates are rough solo-engineer workdays, not calendar commitments. A task is complete only when its acceptance condition passes. Run integration spikes early; timebox them and revise the schedule if SDK or network compatibility differs.

## Sprint 0 — feasibility + bootstrap (1–2 days)
- [ ] **LS-001 P0 — Bootstrap project.** pnpm workspace, Next.js app, Phaser integration, Anchor workspace, Rust/TS test scripts, CI and `.env.example`. Acceptance: clean install and CI build locally; no secret or mainnet config committed.
- [ ] **LS-002 P0 — MagicBlock delegation spike.** Run current official counter example locally/Devnet. Acceptance: base PDA created, delegated, ER increment observed by two clients, state committed and base ownership verified; record exact SDK versions and transaction IDs.
- [ ] **LS-003 P0 — VRF spike.** Run official roll-dice example with an authenticated callback and test failure paths. Acceptance: sequence observed on the desired environment; record request/callback IDs, measured delay, queue and version; no mock presented as real VRF.
- [ ] **LS-004 P0 — Hidden-move spike.** Review/run official two-player RPS; validate transaction visibility. Acceptance: document whether private data depends on TEE/access control and choose public commit-reveal or tested privacy path.
- [ ] **LS-005 P0 — Session-key spike.** Run current example; validate short-lived scoped authorizations and expiry. Acceptance: player action works without repeat wallet popup, revoked/expired/wrong authority denied. If blocked, use explicit wallet signing until fixed, label limitation.
- [ ] **LS-006 P0 — Decide integration contract.** Freeze version matrix, test cluster and verified config, choose local validator stack, document protocol timing and failure recovery. Acceptance: technical README with reproducible commands and no mainnet route.

## Sprint 1 — local game feel (2–3 days)
- [ ] **LS-010 P0 — Design foundations.** Implement color, typography/spacing tokens, action buttons, focus/disabled states, status labels and touch targets. Acceptance: mobile/desktop component view; contrast and reduced-motion reviewed.
- [ ] **LS-011 P0 — Original arena scene.** Build stadium, goal, pitch, player/keeper and ball placeholders or licensed/original assets. Acceptance: responsive goal and pitch, no clipping or copied assets; original art license manifest.
- [ ] **LS-012 P0 — Shot controls.** 5 goal zones, 3 power settings, aim preview, lock button, role timer, mouse/touch/keyboard. Acceptance: disabled after commit, zone consistent on all sizes.
- [ ] **LS-013 P0 — Keeper controls.** Same zone map with dive preview and lock, hide opponent choices. Acceptance: mobile and desktop inputs work.
- [ ] **LS-014 P0 — Deterministic reference rules.** TypeScript resolver and test vectors with basis-point arithmetic, seeded test randomness. Acceptance: identical inputs equal output; all result branches covered; mock clearly labeled.
- [ ] **LS-015 P0 — Practice match.** Local AI opponent, alternating roles, round markers, scoreboard, final result/restart. Acceptance: complete quick match without wallet; no test-credit requirement.
- [ ] **LS-016 P0 — Animation feedback.** Keeper dives, shot path, miss/save/goal, net ripple and result banner. Acceptance: every visual outcome matches reference resolver; cannot determine result itself.
- [ ] **LS-017 P0 — Sound and accessibility baseline.** Original/licensed cues, mute, reduced motion, keyboard labels. Acceptance: core game usable without audio and with reduced motion.

## Sprint 2 — state machine & multiplayer authority (2–4 days)
- [ ] **LS-020 P0 — Anchor rules state.** Match/round accounts, immutable format/ruleset, score and deadlines. Acceptance: Rust tests verify roles, bounded rounds, paired tiebreak and terminal state.
- [ ] **LS-021 P0 — Room flow.** Create/join room, reject self-join and third player, ready and cancel. Acceptance: two distinct devnet wallets share canonical room and locked config.
- [ ] **LS-022 P0 — Commit-reveal.** Fixed encoding, cryptographic salt, match/kick/role binding, immutable commitments, automatic reveal. Acceptance: TS/Rust hashes match fixtures, no early reveal or replacement; wrong salts rejected.
- [ ] **LS-023 P0 — Deadline transitions.** Explicit timeout and abandonment outcomes; permissionless authorized phase advance with observed chain time. Acceptance: every single/both-player timeout tested; no infinite locked state.
- [ ] **LS-024 P0 — Game delegation.** Delegate only live game accounts; leave optional demo-credit vault on base chain. Acceptance: base state cannot be mutated inconsistently while delegated; two clients can observe ER state.
- [ ] **LS-025 P0 — VRF integration.** Request after both reveals, unique pending request, verified callback, checked deterministic resolution. Acceptance: valid callback advances exactly one kick; spoof/stale/duplicate callback cannot score.
- [ ] **LS-026 P0 — Wallet and chain client.** Typed instruction builders, correct base/ER routing, signer and testnet guards, suspense and transaction failure states. Acceptance: correct routes and no unintended cluster or mint accepted.
- [ ] **LS-027 P0 — Subscribe + reconcile.** Match snapshots via websocket and refetch; monotonic state version, pending action statuses. Acceptance: two browser windows show same score even with missed/out-of-order updates.
- [ ] **LS-028 P0 — Commit final result.** Finalize deterministic result in ER, commit/undelegate, confirm base ownership/state. Acceptance: base explorer signature matches the recorded match and final score; retries do not create conflicting finality.

## Sprint 3 — resilience + demo polish (2–3 days)
- [ ] **LS-030 P0 — Reconnect.** Restore current match after refresh or short outage; recover outstanding local commitment secret appropriately. Acceptance: reconnect in each phase and avoid double-send or hidden move leak.
- [ ] **LS-031 P0 — Fault handling.** Oracle timeout, stale RPC, websocket outage, repeated callback and delayed base commit. Acceptance: terminal safe cancellation/refund or bounded recovery; never reroll a known request.
- [ ] **LS-032 P0 — End-to-end test.** Run two-browser quick match, full regulation, tie, forfeit, both-player abandonment. Acceptance: deterministic final result and canonical base-chain state across both clients.
- [ ] **LS-033 P0 — Result screen.** Final score, goal/save/miss history, rematch, settlement status and Devnet explorer link. Acceptance: no false claim of settlement or finality.
- [ ] **LS-034 P0 — Mobile performance.** Profile representative Android/desktop, verify resize, touch and 60fps goal where hardware allows. Acceptance: record actual measurements, avoid major animation stutter, readable score/action.
- [ ] **LS-035 P0 — Deploy Devnet demo.** Host app, verified configuration, user tutorial, faucet instructions and demo script. Acceptance: public/private demo URL works with two separate wallets; no real-value paths.
- [ ] **LS-036 P1 — Scoped session integration.** Apply validated session model only to match actions. Acceptance: no popup on each kick; unauthorized account, expiry and transfer attempts fail.
- [ ] **LS-037 P1 — Fictional credit vault.** Add optional devnet-only test mint/config; explicit mutual funding, match-linked vault, draw/winner/refund, idempotent terminal settlement. Acceptance: base confirmed canonical result authorizes only the intended test-credit transfer; wrong mint/amount/recipient/double-settle rejected; no redemption or purchasing.
- [ ] **LS-038 P1 — Credit recovery and review.** Test pending settlement, abandoned room, oracle/ER failure, failure after delegation, draw and wrong recipient. Acceptance: funds can never be redirected by client or session; unresolved liveness limitations documented and token mode disabled if unsafe.
- [ ] **LS-039 P1 — Verification drawer.** Display ruleset, match PDA, request/callback/settlement references wherever supported, and commit status. Acceptance: links open correct cluster and data; distinguish verifiable randomness from broader trust assumptions.
- [ ] **LS-040 P1 — Art/motion polish.** Improve original goalkeeper sprites, lighting, crowd ambience and animated transitions. Acceptance: consistent art direction; all licenses recorded, no outcome anticipation or credit-related pressure.

## P2 — explicitly not part of MVP
- [ ] Public matchmaking / leaderboard / read-only indexer.
- [ ] Spectator mode and shareable replay.
- [ ] More tactical presets and accessibility/device support.
- [ ] 3D rendering evaluation after the game proves fun.
- Not planned: real-money deposits, cash-out, house odds, payments, mainnet or monetized wagering.

## Developer gates
1. **Playability gate:** local practice is enjoyable for five testers, controls are immediately clear, result branches are visible and responsive. Adjust rules before locking on-chain version.
2. **Protocol gate:** both players can complete one match with correct independent choices and identical results, real ER and VRF tested. No mock as a blockchain proof.
3. **Resilience gate:** safe timeouts, reconnect and finalization proven with faults; no duplicate score/settlement.
4. **Demo gate:** Devnet-only, documented setup, real measured latency, functional game, readable UX and honest status. Optional fictional credit mode may ship only after its separate recovery tests pass.

## Recommended first build order
Today: LS-001 → LS-002/003/004 (integration spikes) → LS-010/011/012 → LS-014/015. Then add real PvP state. Do not start by building a betting dashboard, wallet balance page or large API backend. The arena and trustworthy gameplay are the product.
