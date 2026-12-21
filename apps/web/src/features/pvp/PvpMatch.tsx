"use client";

import "./polyfill";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import {
  NO_VALUE,
  PHASE,
  TxError,
  advanceTimeoutIx,
  cancelStakedIx,
  cancelUnstartedIx,
  commitMoveIx,
  DEVNET_USDC,
  findAta,
  findSessionPda,
  formatUsdc,
  isSupportedStakeMint,
  joinStakedMatchIx,
  settleMatchIx,
  decodeMatch,
  delegateMatchIx,
  finalizeMatchIx,
  joinMatchIx,
  requestRandomnessIx,
  revealMoveIx,
  sendFast,
  startMatchIx,
  type MatchAccount,
} from "@last-shot/chain-client";
import {
  POWERS,
  ZONES,
  commitMove,
  randomSalt,
  slotFor,
  type KickRecord,
  type Outcome,
  type PlayerId,
  type Power,
  type Zone,
} from "@last-shot/game-rules";
import type { ArenaHandle } from "@/game/createArena";
import { setMuted, sfx } from "@/game/sfx";
import { Button, LinkButton } from "@/components/ui/Button";
import { Scorebug } from "@/components/ui/Scorebug";
import { TimerRing } from "@/components/ui/TimerRing";
import { PowerPicker } from "@/components/ui/PowerPicker";
import { KEY_TO_ZONE, POWER_LABEL, ZONE_LABEL } from "@/features/match/zones";
import { DELEGATION_PROGRAM, explorer, fromHex, getChain, loadChoice, saveChoice, type Chain } from "./chain";
import { usePlayer } from "./usePlayer";
import { WalletCard } from "./WalletCard";

const OUTCOMES: Outcome[] = ["goal", "save", "miss"];
const BANNER: Record<Outcome, { text: string; icon: string }> = {
  goal: { text: "GOAL", icon: "G" },
  save: { text: "SAVED", icon: "S" },
  miss: { text: "MISSED", icon: "✕" },
};
const WINDOW = { [PHASE.Commit]: 8, [PHASE.Reveal]: 4, [PHASE.Randomness]: 30 } as Record<number, number>;
// joining also hands the match to the rollup, which costs the joiner delegation rent
const JOIN_NEEDS = 30_000_000;
const JOIN_NEEDS_WALLET = 40_000_000; // plus the 0.01 SOL top-up for the match key
const usdcOf = (stake: bigint) => `${formatUsdc(stake)} test USDC`;
/** Errors that only mean "someone else got there first". */
const BENIGN = new Set(["TooEarly", "AlreadyRequested", "WrongPhase", "AlreadyCommitted", "AlreadyRevealed"]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const toRecords = (m: MatchAccount): KickRecord[] =>
  m.history.map((h, i) => {
    const slot = slotFor(i);
    return {
      index: i,
      shooter: slot.shooter,
      keeper: slot.keeper,
      zone: h.zone === NO_VALUE ? null : ZONES[h.zone]!,
      power: h.power === NO_VALUE ? null : POWERS[h.power]!,
      keeperZone: h.keeperZone === NO_VALUE ? null : ZONES[h.keeperZone]!,
      outcome: OUTCOMES[h.outcome] ?? "miss",
      forfeit: h.flags & 1 ? "shooter" : h.flags & 2 ? "keeper" : undefined,
    };
  });

const END_NOTE: Record<number, string> = {
  2: "The match was abandoned: neither player acted.",
  3: "The randomness oracle did not answer in time, so the match was cancelled. No kick was re-rolled.",
  4: "A player stopped responding and forfeited the match.",
};

export function PvpMatch({ gameKey }: { gameKey: string }) {
  const w = usePlayer();
  const kp = w.kp; // the browser match key: signs every kick
  const player = w.player; // who the match counts as you: your wallet, or the match key
  const chain = useMemo<Chain | null>(() => {
    try {
      return getChain();
    } catch {
      return null;
    }
  }, []);
  const game = useMemo(() => {
    try {
      return new PublicKey(gameKey);
    } catch {
      return null;
    }
  }, [gameKey]);

  const arenaRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<ArenaHandle | null>(null);
  const [sceneReady, setSceneReady] = useState(false);

  const [acct, setAcct] = useState<MatchAccount | null>(null);
  const [layer, setLayer] = useState<"base" | "er">("base");
  const [missing, setMissing] = useState(false);
  const [settled, setSettled] = useState(false);
  const [err, setErr] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [zone, setZone] = useState<Zone | null>(null);
  const [power, setPower] = useState<Power>("driven");
  const [lockedKick, setLockedKick] = useState(-1);
  const [banner, setBanner] = useState<{ outcome: Outcome | null; text: string } | null>(null);
  const [animBusy, setAnimBusy] = useState(false);
  const [animTick, setAnimTick] = useState(0);
  const [muted, setMutedState] = useState(false);

  const layerRef = useRef<"base" | "er">("base");
  const acctRef = useRef<MatchAccount | null>(null);
  const inflight = useRef(new Set<string>());
  const phaseSince = useRef({ key: "", at: Date.now() });
  const finishedAt = useRef(0);
  const onBaseAt = useRef(0);
  const slotRef = useRef(0);
  const shown = useRef(-1);
  const animRunning = useRef(false);
  const zoneRef = useRef<Zone | null>(null);
  zoneRef.current = zone;

  const me: -1 | 0 | 1 = acct && player ? (acct.creator.equals(player) ? 0 : acct.opponent.equals(player) ? 1 : -1) : -1;
  const session = useMemo(
    () => (w.usesWallet && kp && game && chain ? findSessionPda(chain.cfg.programId, game, kp.publicKey)[0] : undefined),
    [w.usesWallet, kp, game, chain],
  );
  const youId: PlayerId = me === 1 ? "B" : "A";
  const slot = acct && acct.phase >= PHASE.Commit && acct.phase <= PHASE.Randomness ? slotFor(acct.kick) : null;
  const iShoot = slot?.shooter === youId;
  const role = iShoot ? 0 : 1;
  const committedMe = !!acct && me >= 0 && (acct.committed[role] || lockedKick === acct.kick);

  // ---- clock for countdowns and timeout attempts ----
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 400);
    return () => window.clearInterval(id);
  }, []);

  // ---- run a chain action once; allow a retry after a cooldown if it failed ----
  const fire = useCallback((key: string, fn: () => Promise<unknown>) => {
    if (inflight.current.has(key)) return;
    inflight.current.add(key);
    fn().catch((e: unknown) => {
      const name = e instanceof TxError ? e.programError : null;
      if (!name || !BENIGN.has(name)) setErr(e instanceof Error ? e.message : String(e));
      if (name === "TooLate") setLockedKick(-1);
      setTimeout(() => inflight.current.delete(key), 3000);
    });
  }, []);

  // ---- reconcile loop: read the account from whichever layer currently owns it ----
  useEffect(() => {
    if (!chain || !game) return;
    let stop = false;
    const poll = async () => {
      const { base, er, cfg } = chain;
      if (layerRef.current === "base") {
        const info = await base.getAccountInfo(game, "confirmed");
        if (!info) {
          setMissing(true);
          return;
        }
        setMissing(false);
        if (info.owner.equals(cfg.programId)) {
          const m = decodeMatch(info.data);
          acctRef.current = m;
          setAcct(m);
        } else if (info.owner.equals(DELEGATION_PROGRAM)) {
          layerRef.current = "er";
        }
      }
      if (layerRef.current === "er") {
        const res = await er.getAccountInfoAndContext(game, "confirmed");
        const dbg = (window as unknown as { __ls?: Record<string, unknown> }).__ls;
        if (res.value) {
          const m = decodeMatch(res.value.data);
          // never let an older snapshot replace a newer one
          if (res.context.slot >= slotRef.current) {
            slotRef.current = res.context.slot;
            acctRef.current = m;
            setAcct(m);
          }
          if (dbg) Object.assign(dbg, { slot: res.context.slot, maxSlot: slotRef.current, phase: m.phase, kick: m.kick, okAt: Date.now() });
        }
        const a = acctRef.current;
        if (a && a.phase >= PHASE.Finished) {
          const bi = await base.getAccountInfo(game, "confirmed");
          if (bi?.owner.equals(cfg.programId)) {
            layerRef.current = "base";
            const m = decodeMatch(bi.data);
            acctRef.current = m;
            setAcct(m);
            setSettled(true);
          }
        }
      }
      setLayer(layerRef.current);
    };
    (async () => {
      while (!stop) {
        const dbg = ((window as unknown as { __ls?: Record<string, unknown> }).__ls ??= { polls: 0, errs: 0, lastErr: "", startedAt: 0 });
        dbg.startedAt = Date.now();
        try {
          await poll();
          dbg.polls = (dbg.polls as number) + 1;
        } catch (e) {
          dbg.errs = (dbg.errs as number) + 1;
          dbg.lastErr = String(e).slice(0, 200);
        }
        await sleep(layerRef.current === "er" ? 350 : 1500);
      }
    })();
    return () => {
      stop = true;
    };
  }, [chain, game]);

  // ---- diagnostics: record main-thread stalls so a frozen tab can be told apart from a failed sync ----
  useEffect(() => {
    if (typeof PerformanceObserver === "undefined" || !PerformanceObserver.supportedEntryTypes?.includes("longtask")) return;
    const obs = new PerformanceObserver((list) => {
      const dbg = ((window as unknown as { __ls?: Record<string, unknown> }).__ls ??= { polls: 0, errs: 0, lastErr: "", startedAt: 0 });
      const arr = ((dbg.longTasks as { dur: number; at: number }[] | undefined) ?? []).slice(-4);
      for (const e of list.getEntries()) if (e.duration > 1000) arr.push({ dur: Math.round(e.duration), at: Math.round(e.startTime) });
      dbg.longTasks = arr;
    });
    obs.observe({ type: "longtask", buffered: true });
    return () => obs.disconnect();
  }, []);

  // ---- Phaser lifecycle ----
  useEffect(() => {
    let cancelled = false;
    const el = arenaRef.current;
    if (!el) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    void import("@/game/createArena").then(({ createArena }) =>
      createArena(el, { reducedMotion: reduced }).then((h) => {
        if (cancelled) return h.destroy();
        handleRef.current = h;
        setSceneReady(true);
      }),
    );
    const stored = window.localStorage.getItem("ls-muted") === "1";
    setMutedState(stored);
    setMuted(stored);
    return () => {
      cancelled = true;
      handleRef.current?.destroy();
      handleRef.current = null;
      setSceneReady(false);
    };
  }, []);

  // once the result is final on Solana, ask the server to index it (it re-reads the chain itself)
  const reported = useRef(false);
  useEffect(() => {
    if (!settled || reported.current || !acct || acct.phase !== PHASE.Finished) return;
    reported.current = true;
    void fetch("/api/matches/report", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ game: gameKey }),
    }).catch(() => undefined);
  }, [settled, acct, gameKey]);

  // ---- automatic protocol steps, driven by the account ----
  const nowSec = Math.floor(now / 1000);
  useEffect(() => {
    if (!acct || !kp || !player || !chain || !game) return;
    const { base, er, cfg } = chain;
    const pid = cfg.programId;
    const key = `${acct.phase}:${acct.kick}`;
    if (phaseSince.current.key !== key) phaseSince.current = { key, at: Date.now() };
    const since = (Date.now() - phaseSince.current.at) / 1000;
    const k = acct.kick;

    if (acct.phase === PHASE.Joined && layer === "base" && me === 0 && !w.usesWallet) {
      fire("delegate", () => sendFast(base, [delegateMatchIx(pid, kp.publicKey, game)], [kp], { pollMs: 400 }));
    }
    if (me < 0) return;

    if (acct.phase === PHASE.Reveal && !acct.revealed[role]) {
      const saved = loadChoice(game, k);
      if (saved) {
        fire(`reveal${k}`, () =>
          sendFast(er, [revealMoveIx(pid, kp.publicKey, game, saved.zone, saved.power, fromHex(saved.salt), session)], [kp]),
        );
      }
    }
    if (acct.phase === PHASE.Randomness && !acct.vrfRequested && (iShoot || since > 4)) {
      fire(`vrf${k}`, () => sendFast(er, [requestRandomnessIx(pid, kp.publicKey, game)], [kp]));
    }
    if (acct.phase >= PHASE.Commit && acct.phase <= PHASE.Randomness && nowSec > Number(acct.deadline) + 1) {
      fire(`adv${k}:${acct.phase}:${Math.floor(nowSec / 4)}`, () => sendFast(er, [advanceTimeoutIx(pid, kp.publicKey, game)], [kp]));
    }
    if (acct.phase >= PHASE.Finished && layer === "base" && acct.stake > 0n && !acct.paid) {
      if (!onBaseAt.current) onBaseAt.current = Date.now();
      if (me === 0 || Date.now() - onBaseAt.current > 6000) {
        const a = findAta(acct.creator, DEVNET_USDC);
        const b = findAta(acct.opponent, DEVNET_USDC);
        fire("settle", () => sendFast(base, [settleMatchIx(pid, kp.publicKey, game, a, b)], [kp], { pollMs: 400 }));
      }
    }
    if (acct.phase >= PHASE.Finished && layer === "er") {
      if (!finishedAt.current) finishedAt.current = Date.now();
      if (me === 0 || Date.now() - finishedAt.current > 8000) {
        fire("finalize", () => sendFast(er, [finalizeMatchIx(pid, kp.publicKey, game)], [kp]));
      }
    }
  }, [acct, layer, kp, player, session, w.usesWallet, chain, game, me, role, iShoot, nowSec, fire]);

  // reset the pick when a new kick opens
  useEffect(() => {
    setZone(null);
    setLockedKick(-1);
  }, [acct?.kick]);

  // ---- play each new result once, in order ----
  useEffect(() => {
    if (!acct || !sceneReady) return;
    if (shown.current < 0) {
      shown.current = acct.history.length; // joining mid-match: don't replay old kicks
      return;
    }
    if (animRunning.current || acct.history.length <= shown.current) return;
    const rec = toRecords(acct)[shown.current]!;
    shown.current += 1;
    animRunning.current = true;
    setAnimBusy(true);
    (async () => {
      try {
        if (rec.zone && rec.power && handleRef.current) {
          await handleRef.current.scene.playKick({ zone: rec.zone, power: rec.power, keeperZone: rec.keeperZone, outcome: rec.outcome });
        }
        setBanner({
          outcome: rec.outcome,
          text: rec.forfeit ? (rec.forfeit === "shooter" ? "Timed out: no shot" : "Timed out: no dive") : BANNER[rec.outcome].text,
        });
        await sleep(900);
        setBanner(null);
      } finally {
        animRunning.current = false;
        setAnimBusy(false);
        setAnimTick((t) => t + 1);
      }
    })();
  }, [acct, sceneReady, animTick]);

  const picking = !!acct && me >= 0 && acct.phase === PHASE.Commit && !committedMe;

  // ---- scene <-> controls ----
  useEffect(() => {
    const h = handleRef.current;
    if (!h || !sceneReady) return;
    h.scene.onZoneClick = (z) => {
      if (picking) {
        sfx.click();
        setZone(z);
      }
    };
    h.scene.setMode(picking && !animBusy ? (iShoot ? "aim" : "dive") : "none");
    h.scene.setSelection(acct && acct.phase >= PHASE.Commit && acct.phase <= PHASE.Randomness ? zone : null);
  }, [sceneReady, picking, animBusy, iShoot, zone, acct]);

  // ---- lock in a choice: commit now, reveal later with the saved salt ----
  const lock = useCallback(() => {
    if (!acct || !kp || !chain || !game || !zone || !picking) return;
    const k = acct.kick;
    const salt = randomSalt();
    const zi = ZONES.indexOf(zone);
    const pi = iShoot ? POWERS.indexOf(power) : 0;
    const hash = commitMove(game.toBytes(), k, iShoot ? { role: "shooter", zone, power } : { role: "keeper", zone }, salt);
    saveChoice(game, k, { zone: zi, power: pi, salt, role });
    setLockedKick(k);
    sfx.lock();
    fire(`commit${k}`, () => sendFast(chain.er, [commitMoveIx(chain.cfg.programId, kp.publicKey, game, hash, session)], [kp]));
  }, [acct, kp, session, chain, game, zone, power, picking, iShoot, role, fire]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!picking) return;
      const z = KEY_TO_ZONE[e.key];
      if (z) {
        sfx.click();
        setZone(z);
      } else if (e.key === "Enter" && (e.target as HTMLElement | null)?.tagName !== "BUTTON" && zoneRef.current) {
        e.preventDefault();
        lock();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [picking, lock]);

  const toggleMute = () => {
    const next = !muted;
    setMutedState(next);
    setMuted(next);
    window.localStorage.setItem("ls-muted", next ? "1" : "0");
  };

  // ---- one-off buttons ----
  const join = () => {
    if (!kp || !player || !chain || !game) return;
    setErr("");
    const pid = chain.cfg.programId;
    const ix = acct && acct.stake > 0n
      ? joinStakedMatchIx(pid, player, game, findAta(player, DEVNET_USDC))
      : joinMatchIx(pid, player, game);
    // one approval: join, authorise the match key (wallet only), and hand the match to the rollup
    fire("join", () => w.signSend([ix, ...w.sessionIxs(game), delegateMatchIx(pid, player, game)], { pollMs: 400 }));
  };
  const kickOff = () => {
    if (!kp || !chain || !game) return;
    setErr("");
    fire("start", () => sendFast(chain.er, [startMatchIx(chain.cfg.programId, kp.publicKey, game, session)], [kp]));
  };
  const cancel = () => {
    if (!player || !chain || !game) return;
    const ix = acct && acct.stake > 0n
      ? cancelStakedIx(chain.cfg.programId, player, game, findAta(player, DEVNET_USDC))
      : cancelUnstartedIx(chain.cfg.programId, player, game);
    fire("cancel", () => w.signSend([ix], { pollMs: 400 }));
  };

  // ---- derived view ----
  if (!chain || !game) {
    return (
      <div className="lobby"><div className="sheet"><h1 className="sheet__title">Can&apos;t open this match</h1>
        <p className="sheet__lede">{!game ? "That match address is not valid." : "The app is not configured for devnet (missing program id)."}</p>
        <LinkButton href="/play" variant="primary">Back to lobby</LinkButton></div></div>
    );
  }

  const records = acct ? toRecords(acct) : [];
  const phase = acct?.phase ?? -1;
  const playing = phase >= PHASE.Commit && phase <= PHASE.Randomness;
  const finished = phase >= PHASE.Finished;
  const winnerYou = acct ? (acct.winner === 2 ? "draw" : acct.winner === (me === 1 ? 1 : 0) ? "you" : "opp") : "draw";
  const total = acct ? acct.shotsPerPlayer * 2 : 0;
  const staked = !!acct && acct.stake > 0n;
  const badMint = staked && !isSupportedStakeMint(acct.mint);
  const potText = staked ? `Pot ${usdcOf(acct.stake * 2n)}` : "";
  const payoutText = !acct || !staked ? "" : !acct.paid ? "Paying out the pot…"
    : phase === PHASE.Cancelled || acct.winner === 2 ? `Your ${usdcOf(acct.stake)} stake was returned.`
    : me < 0 ? `The winner took ${usdcOf(acct.stake * 2n)}.`
    : winnerYou === "you" ? `You won ${usdcOf(acct.stake * 2n)}.` : `You lost your ${usdcOf(acct.stake)} stake.`;
  const status0 = acct && records.length >= total && playing ? `Sudden death, kick ${acct.kick + 1}` : `Kick ${acct ? Math.min(acct.kick + 1, total) : 1} of ${total}`;
  const status = potText ? `${status0}. ${potText}` : status0;
  const windowTotal = WINDOW[phase] ?? 8;
  const secondsLeft = acct ? Math.max(0, Math.min(windowTotal, Math.ceil(Number(acct.deadline) - now / 1000))) : 0;
  const waitingFor = playing && committedMe && phase === PHASE.Commit;
  const hint = !acct
    ? ""
    : picking
      ? zone
        ? `${ZONE_LABEL[zone]}${iShoot ? `, ${POWER_LABEL[power].toLowerCase()}` : ""}. Ready when you are.`
        : iShoot ? "Pick a corner. The keeper can't see it." : "Pick where to dive. The striker can't see it."
      : waitingFor
        ? "Locked. Waiting for your opponent to lock theirs."
        : phase === PHASE.Reveal
          ? "Both locked. Revealing choices…"
          : phase === PHASE.Randomness
            ? "Choices revealed. Waiting for the oracle's randomness…"
            : "";
  const overlay = acct === null ? (missing ? "missing" : "loading")
    : phase === PHASE.Waiting ? (me === 0 ? "share" : "joinable")
    : phase === PHASE.Joined ? (layer === "base" ? "moving" : me === 0 ? "kickoff" : "hostwait")
    : null;
  const showResult = finished && !animBusy && shown.current >= (acct?.history.length ?? 0);
  const link = typeof window === "undefined" ? "" : window.location.href;

  return (
    <div className="match" data-phase={phase} data-kick={acct?.kick ?? -1} data-layer={layer} data-anim={animBusy ? 1 : 0} data-picking={picking ? 1 : 0}>
      <div className={`stage ${playing || finished ? "" : "stage--solo"}`}>
        <div className="stage__canvas" role="img" aria-label="Penalty arena: goal with five target zones, keeper and ball on the penalty spot">
          <div ref={arenaRef} style={{ width: "100%", height: "100%" }} />
        </div>

        {acct && (playing || finished) && (
          <Scorebug
            kicks={records}
            scoreYou={acct.score[me === 1 ? 1 : 0]}
            scoreOpp={acct.score[me === 1 ? 0 : 1]}
            shotsPerPlayer={acct.shotsPerPlayer}
            youShoot={me < 0 ? null : playing ? !!iShoot : null}
            footer={me < 0 ? `Watching. ${status}` : status}
            you={youId}
            oppName={me < 0 ? "Player B" : "Opponent"}
          />
        )}
        {playing && phase === PHASE.Commit && me >= 0 && !committedMe && (
          <div className="stage__timer"><TimerRing seconds={secondsLeft} total={windowTotal} /></div>
        )}
        {banner?.outcome && (
          <div className={`banner banner--${banner.outcome}`} aria-hidden="true">
            {!banner.text.startsWith("Timed") && <span className="banner__icon">{BANNER[banner.outcome].icon}</span>}
            {banner.text}
          </div>
        )}
        {!sceneReady && <div className="banner">Loading arena…</div>}

        {overlay && (
          <div className="veil" role="dialog" aria-label="Match status">
            <div className="sheet">
              {overlay === "loading" && <h1 className="sheet__title">Loading match…</h1>}
              {overlay === "missing" && (
                <>
                  <h1 className="sheet__title">Match not found</h1>
                  <p className="sheet__lede">Nothing exists at this address on devnet yet. If it was just created, it can take a few seconds to appear.</p>
                  <LinkButton href="/play" variant="ghost">Back to lobby</LinkButton>
                </>
              )}
              {overlay === "share" && (
                <>
                  <h1 className="sheet__title">Waiting for an opponent</h1>
                  <p className="sheet__lede">
                    Send this link to the player you want to face. The match starts as soon as they join.
                    {staked ? ` Your ${usdcOf(acct!.stake)} stake is locked until the match ends, or until you cancel.` : ""}
                  </p>
                  <code className="wallet__addr">{link}</code>
                  <div className="actions">
                    <Button variant="primary" onClick={() => navigator.clipboard.writeText(link)}>Copy link</Button>
                    <Button variant="ghost" onClick={cancel}>Cancel match</Button>
                  </div>
                </>
              )}
              {overlay === "joinable" && (
                <>
                  <h1 className="sheet__title">Join this match</h1>
                  <p className="sheet__lede">
                    {acct?.shotsPerPlayer} kicks each. You will be the second shooter on kick one.{" "}
                    {staked ? `Each player stakes ${usdcOf(acct!.stake)}; the winner takes ${usdcOf(acct!.stake * 2n)}, a draw returns both stakes.` : "No stake."}
                  </p>
                  {badMint && <p className="note note--err" role="alert">This match uses a token other than devnet USDC, so it is not supported here.</p>}
                  <WalletCard w={w} need={w.usesWallet ? JOIN_NEEDS_WALLET : JOIN_NEEDS} needUsdc={staked ? acct!.stake : 0n} />
                  <div className="actions">
                    <Button variant="primary" onClick={join} disabled={!w.usesWallet || (w.lamports ?? 0) < (w.usesWallet ? JOIN_NEEDS_WALLET : JOIN_NEEDS) || badMint || (staked && (w.usdc ?? 0n) < acct!.stake)}>
                      {staked ? `Join and stake ${usdcOf(acct!.stake)}` : "Join match"}
                    </Button>
                    <LinkButton href="/play" variant="ghost">Back</LinkButton>
                  </div>
                </>
              )}
              {overlay === "moving" && (
                <>
                  <h1 className="sheet__title">Opponent joined</h1>
                  <p className="sheet__lede">{me === 0 ? "Moving the match onto the MagicBlock rollup. This takes a few seconds." : "The host is moving the match onto the MagicBlock rollup. This takes a few seconds."}</p>
                </>
              )}
              {overlay === "kickoff" && (
                <>
                  <h1 className="sheet__title">Both players are in</h1>
                  <p className="sheet__lede">The match is on the rollup. When you start, each kick gives both players 8 seconds to lock a choice.</p>
                  <div className="actions"><Button variant="primary" onClick={kickOff}>Kick off</Button></div>
                </>
              )}
              {overlay === "hostwait" && (
                <>
                  <h1 className="sheet__title">Get ready</h1>
                  <p className="sheet__lede">Waiting for the host to kick off. Each kick gives you 8 seconds to lock a choice.</p>
                </>
              )}
              {err && <p className="note note--err" role="alert">{err}</p>}
            </div>
          </div>
        )}

        {showResult && acct && (
          <div className="veil" role="dialog" aria-label="Match result">
            <div className="sheet">
              <p className="sheet__kicker">
                {phase === PHASE.Cancelled
                  ? "Match cancelled"
                  : me < 0 ? "Full time" : winnerYou === "draw" ? "Level after sudden death" : winnerYou === "you" ? "Full time. You win." : "Full time. Your opponent wins."}
              </p>
              <h2 className="sheet__score">{acct.score[me === 1 ? 1 : 0]}<span className="sheet__dash">–</span>{acct.score[me === 1 ? 0 : 1]}</h2>
              {END_NOTE[acct.endReason] && <p className="note">{END_NOTE[acct.endReason]}</p>}
              <ol className="strip" aria-label="Kick history">
                {records.map((k) => (
                  <li key={k.index} className={`strip__k strip__k--${k.outcome}`}>
                    <span className="strip__who">{k.shooter === youId ? "You" : "Opp"}</span>
                    <span className="strip__res">{k.forfeit === "shooter" ? "Timed out" : k.forfeit === "keeper" ? "No dive" : k.outcome === "goal" ? "Goal" : k.outcome === "save" ? "Saved" : "Missed"}</span>
                  </li>
                ))}
              </ol>
              {payoutText && <p className="sheet__kicker" role="status">{payoutText}</p>}
              <p className="note" role="status">
                {settled ? "Result written back to Solana devnet." : "Writing the result back to Solana devnet…"}{" "}
                <a href={explorer("address", game.toBase58())} target="_blank" rel="noreferrer">View match account</a>
              </p>
              <div className="actions">
                <LinkButton href="/play" variant="primary">Play again</LinkButton>
                <LinkButton href="/" variant="ghost">Home</LinkButton>
              </div>
            </div>
          </div>
        )}
      </div>
      <div className="sr-only" aria-live="polite">{banner?.text ?? hint}</div>
      {err && !overlay && <p className="note note--err" role="alert" style={{ textAlign: "center" }}>{err}</p>}

      {playing && me >= 0 && (
        <section className="console" aria-label={iShoot ? "Striker controls" : "Keeper controls"}>
          <div className="console__lead">
            <h2 className="console__role">{iShoot ? "Your shot" : "Your save"}</h2>
            <p className="console__hint" role="status">{hint}</p>
          </div>
          <div className="console__pick">
            <div className="keypad" role="group" aria-label={iShoot ? "Target (keys 1 to 5)" : "Dive zone (keys 1 to 5)"}>
              {ZONES.map((z) => (
                <button key={z} type="button" className={`key key--${z} ${iShoot ? "" : "key--dive"}`} aria-pressed={zone === z}
                  aria-label={ZONE_LABEL[z]} disabled={!picking} onClick={() => { sfx.click(); setZone(z); }}>
                  {Object.entries(KEY_TO_ZONE).find(([, v]) => v === z)?.[0]}
                </button>
              ))}
            </div>
            {iShoot && <PowerPicker value={power} onChange={setPower} disabled={!picking} />}
          </div>
          <div className="console__go">
            <Button variant="primary" className="go" onClick={lock} disabled={!picking || !zone}>
              {iShoot ? "Shoot" : "Commit dive"}
            </Button>
            <Button variant="ghost" onClick={toggleMute} aria-pressed={muted}>{muted ? "Sound off" : "Sound on"}</Button>
          </div>
        </section>
      )}
    </div>
  );
}
