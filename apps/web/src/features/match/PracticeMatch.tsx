"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  RULESET_V1,
  ZONES,
  applyKick,
  botDive,
  botShot,
  createMatch,
  deriveKickRandoms,
  forfeitOutcome,
  matchStatus,
  nextSlot,
  randomSeed,
  resolveKick,
  scoreOf,
  type KickRecord,
  type MatchFormat,
  type MatchState,
  type Outcome,
  type Power,
  type Zone,
} from "@last-shot/game-rules";
import type { ArenaHandle } from "@/game/createArena";
import { setMuted, sfx } from "@/game/sfx";
import { Button, LinkButton } from "@/components/ui/Button";
import { Scorebug } from "@/components/ui/Scorebug";
import { TimerRing } from "@/components/ui/TimerRing";
import { PowerPicker } from "@/components/ui/PowerPicker";
import { KEY_TO_ZONE, POWER_LABEL, ZONE_LABEL } from "./zones";

const YOU = "A" as const;
const COMMIT_SECONDS = 8;

type Phase = "setup" | "choosing" | "locked" | "revealing" | "verifying" | "animating" | "result" | "finished";

const PHASE_TEXT: Partial<Record<Phase, string>> = {
  locked: "Locked",
  revealing: "Revealing choices…",
  verifying: "Resolving (practice randomness, not verifiable)…",
  animating: "",
};

const BANNER: Record<Outcome, { text: string; icon: string }> = {
  goal: { text: "GOAL", icon: "G" },
  save: { text: "SAVED", icon: "S" },
  miss: { text: "MISSED", icon: "✕" },
};

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function PracticeMatch() {
  const arenaRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<ArenaHandle | null>(null);
  const [sceneReady, setSceneReady] = useState(false);

  const [phase, setPhase] = useState<Phase>("setup");
  const [format, setFormat] = useState<MatchFormat>({ shotsPerPlayer: 5 });
  const [match, setMatch] = useState<MatchState>(() => createMatch({ shotsPerPlayer: 5 }));
  const [zone, setZone] = useState<Zone | null>(null);
  const [power, setPower] = useState<Power>("driven");
  const [secondsLeft, setSecondsLeft] = useState(COMMIT_SECONDS);
  const [banner, setBanner] = useState<{ outcome: Outcome | null; text: string } | null>(null);
  const [muted, setMutedState] = useState(false);

  const matchRef = useRef(match);
  const seedRef = useRef<Uint8Array>(randomSeed());
  const choiceRef = useRef<{ zone: Zone | null; power: Power }>({ zone: null, power: "driven" });
  const lockingRef = useRef(false);
  const phaseRef = useRef<Phase>("setup");
  phaseRef.current = phase;
  choiceRef.current = { zone, power };

  const slot = useMemo(() => nextSlot(match), [match]);
  const youShoot = slot?.shooter === YOU;
  const score = scoreOf(match);

  // ---- Phaser lifecycle ----
  useEffect(() => {
    let cancelled = false;
    const el = arenaRef.current;
    if (!el) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    void import("@/game/createArena").then(({ createArena }) =>
      createArena(el, { reducedMotion: reduced }).then((h) => {
        if (cancelled) {
          h.destroy();
          return;
        }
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

  // ---- scene <-> controls sync ----
  useEffect(() => {
    const h = handleRef.current;
    if (!h || !sceneReady) return;
    h.scene.onZoneClick = (z) => {
      if (phaseRef.current === "choosing") {
        sfx.click();
        setZone(z);
      }
    };
    h.scene.setMode(phase === "choosing" ? (youShoot ? "aim" : "dive") : "none");
    h.scene.setSelection(phase === "choosing" || phase === "locked" || phase === "revealing" || phase === "verifying" ? zone : null);
  }, [sceneReady, phase, youShoot, zone]);

  // ---- the kick pipeline: lock -> reveal -> resolve -> animate -> record ----
  const runKick = useCallback(async (forfeit: boolean) => {
    if (lockingRef.current) return;
    lockingRef.current = true;
    try {
      const m = matchRef.current;
      const s = nextSlot(m);
      if (!s) return;
      const humanShoots = s.shooter === YOU;
      const { zone: z, power: p } = choiceRef.current;

      setPhase("locked");
      if (!forfeit) sfx.lock();
      await sleep(450);
      setPhase("revealing");
      await sleep(450);
      setPhase("verifying");
      await sleep(400);

      let rec: KickRecord;
      let animate: { zone: Zone; power: Power; keeperZone: Zone | null; outcome: Outcome } | null = null;

      if (forfeit && humanShoots) {
        // striker inactive: no goal, nothing to animate
        rec = { index: s.index, shooter: s.shooter, keeper: s.keeper, zone: null, power: null, keeperZone: botDive(Math.random), outcome: forfeitOutcome("shooter"), forfeit: "shooter" };
      } else {
        const bot = humanShoots ? { zone: botDive(Math.random) } : botShot(Math.random);
        const shotZone = humanShoots ? z! : (bot as { zone: Zone; power: Power }).zone;
        const shotPower = humanShoots ? p : (bot as { zone: Zone; power: Power }).power;
        if (forfeit) {
          // keeper inactive: concedes. Keeper stays frozen.
          const outcome = forfeitOutcome("keeper");
          rec = { index: s.index, shooter: s.shooter, keeper: s.keeper, zone: shotZone, power: shotPower, keeperZone: null, outcome, forfeit: "keeper" };
        } else {
          const keeperZone = humanShoots ? (bot as { zone: Zone }).zone : z!;
          const outcome = resolveKick(RULESET_V1, { zone: shotZone, power: shotPower, keeperZone }, deriveKickRandoms(seedRef.current, s.index));
          rec = { index: s.index, shooter: s.shooter, keeper: s.keeper, zone: shotZone, power: shotPower, keeperZone, outcome };
        }
        animate = { zone: shotZone, power: shotPower, keeperZone: rec.keeperZone, outcome: rec.outcome };
      }

      setPhase("animating");
      if (animate && handleRef.current) await handleRef.current.scene.playKick(animate);

      const next = applyKick(m, rec);
      matchRef.current = next;
      setMatch(next);
      setBanner({
        outcome: rec.outcome,
        text: rec.forfeit ? (rec.forfeit === "shooter" ? "Timed out: no shot" : "Timed out: no dive") : BANNER[rec.outcome].text,
      });
      setPhase("result");
      await sleep(1000);
      setBanner(null);

      if (matchStatus(next).phase === "finished") {
        sfx.whistle();
        setPhase("finished");
      } else {
        setZone(null);
        setSecondsLeft(COMMIT_SECONDS);
        setPhase("choosing");
      }
    } finally {
      lockingRef.current = false;
    }
  }, []);

  // ---- commit countdown (practice only; on-chain this must come from verified phase state) ----
  useEffect(() => {
    if (phase !== "choosing") return;
    const deadline = Date.now() + COMMIT_SECONDS * 1000;
    setSecondsLeft(COMMIT_SECONDS);
    const id = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setSecondsLeft(left);
      if (left === 0) {
        window.clearInterval(id);
        void runKick(true);
      }
    }, 200);
    return () => window.clearInterval(id);
  }, [phase, match.kicks.length, runKick]);

  const canLock = phase === "choosing" && zone !== null && (!youShoot || power !== null);

  const lock = useCallback(() => {
    if (canLock) void runKick(false);
  }, [canLock, runKick]);

  // ---- keyboard: 1-5 pick a zone, Enter locks ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (phaseRef.current !== "choosing") return;
      const target = e.target as HTMLElement | null;
      const z = KEY_TO_ZONE[e.key];
      if (z) {
        sfx.click();
        setZone(z);
      } else if (e.key === "Enter" && target?.tagName !== "BUTTON") {
        e.preventDefault();
        if (choiceRef.current.zone) void runKick(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [runKick]);

  const start = (f: MatchFormat) => {
    seedRef.current = randomSeed();
    const fresh = createMatch(f);
    matchRef.current = fresh;
    setFormat(f);
    setMatch(fresh);
    setZone(null);
    setPower("driven");
    setBanner(null);
    setPhase("choosing");
    sfx.whistle();
  };

  const toggleMute = () => {
    const next = !muted;
    setMutedState(next);
    setMuted(next);
    window.localStorage.setItem("ls-muted", next ? "1" : "0");
  };

  const status = matchStatus(match);
  const total = format.shotsPerPlayer * 2;
  const kickNo = match.kicks.length + 1;
  const inTiebreak = status.phase === "in_progress" && status.stage === "tiebreak";
  const playing = phase !== "setup" && phase !== "finished";
  const footer = phase === "setup" ? "Practice" : inTiebreak ? `Sudden death, kick ${kickNo}` : `Kick ${Math.min(kickNo, total)} of ${total}`;
  const working = phase === "choosing";
  const hint = !working
    ? PHASE_TEXT[phase] || banner?.text || ""
    : zone
      ? `${ZONE_LABEL[zone]}${youShoot ? `, ${POWER_LABEL[power].toLowerCase()}` : ""}. Ready when you are.`
      : youShoot
        ? "Pick a corner. The keeper can't see it."
        : "Pick where to dive. The striker can't see it.";
  const announce = banner?.text ?? (working ? (youShoot ? "Choose a target and power." : "Choose where to dive.") : (PHASE_TEXT[phase] ?? ""));

  return (
    <div className="match">
      <div className={`stage ${playing ? "" : "stage--solo"}`}>
        <div className="stage__canvas" role="img" aria-label="Penalty arena: goal with five target zones, keeper and ball on the penalty spot">
          <div ref={arenaRef} style={{ width: "100%", height: "100%" }} />
        </div>

        <Scorebug
          kicks={match.kicks}
          scoreYou={score.A}
          scoreOpp={score.B}
          shotsPerPlayer={format.shotsPerPlayer}
          youShoot={playing ? !!youShoot : null}
          footer={footer}
        />
        {working && <div className="stage__timer"><TimerRing seconds={secondsLeft} total={COMMIT_SECONDS} /></div>}

        {banner?.outcome && (
          <div className={`banner banner--${banner.outcome}`} aria-hidden="true">
            {!banner.text.startsWith("Timed") && <span className="banner__icon">{BANNER[banner.outcome].icon}</span>}
            {banner.text}
          </div>
        )}
        {!sceneReady && <div className="banner">Loading arena…</div>}

        {phase === "setup" && (
          <div className="veil" role="dialog" aria-label="Match setup">
            <div className="sheet">
              <h1 className="sheet__title">Practice shootout</h1>
              <p className="sheet__lede">Take every kick as striker and as keeper against the practice bot. Nothing is on-chain.</p>
              <div className="formats" role="group" aria-label="Match length">
                {([5, 10] as const).map((n) => (
                  <button key={n} type="button" className="format" aria-pressed={format.shotsPerPlayer === n} onClick={() => setFormat({ shotsPerPlayer: n })}>
                    <span className="format__n">{n}</span>
                    <span className="format__t">{n === 5 ? "Quick demo" : "Full match"}</span>
                    <span className="format__s">{n} kicks each, {n * 2} in total</span>
                  </button>
                ))}
              </div>
              <div className="actions">
                <Button variant="primary" onClick={() => start(format)} disabled={!sceneReady}>Kick off</Button>
                <LinkButton href="/" variant="ghost">Back</LinkButton>
              </div>
              <p className="note">Practice uses local randomness. Results here are not verifiable.</p>
            </div>
          </div>
        )}

        {phase === "finished" && status.phase === "finished" && (
          <div className="veil" role="dialog" aria-label="Match result">
            <div className="sheet">
              <p className="sheet__kicker">{status.winner === "draw" ? "Level after sudden death" : status.winner === YOU ? "Full time. You win." : "Full time. The bot wins."}</p>
              <h2 className="sheet__score">
                {status.score.A}<span className="sheet__dash">–</span>{status.score.B}
              </h2>
              <ol className="strip" aria-label="Kick history">
                {match.kicks.map((k) => (
                  <li key={k.index} className={`strip__k strip__k--${k.outcome}`}>
                    <span className="strip__who">{k.shooter === YOU ? "You" : "Bot"}</span>
                    <span className="strip__res">{k.forfeit === "shooter" ? "Timed out" : k.forfeit === "keeper" ? "No dive" : k.outcome === "goal" ? "Goal" : k.outcome === "save" ? "Saved" : "Missed"}</span>
                  </li>
                ))}
              </ol>
              <div className="actions">
                <Button variant="primary" onClick={() => start(format)}>Rematch</Button>
                <Button onClick={() => setPhase("setup")}>Change length</Button>
                <LinkButton href="/" variant="ghost">Home</LinkButton>
              </div>
              <p className="note">Practice result. Not committed on-chain.</p>
            </div>
          </div>
        )}
      </div>
      <div className="sr-only" aria-live="polite">{announce}</div>

      {playing && (
        <section className="console" aria-label={youShoot ? "Striker controls" : "Keeper controls"}>
          <div className="console__lead">
            <h2 className="console__role">{youShoot ? "Your shot" : "Your save"}</h2>
            <p className="console__hint" role="status">{hint}</p>
          </div>

          <div className="console__pick">
            <div className="keypad" role="group" aria-label={youShoot ? "Target (keys 1 to 5)" : "Dive zone (keys 1 to 5)"}>
              {ZONES.map((z) => (
                <button
                  key={z}
                  type="button"
                  className={`key key--${z} ${youShoot ? "" : "key--dive"}`}
                  aria-pressed={zone === z}
                  aria-label={ZONE_LABEL[z]}
                  disabled={!working}
                  onClick={() => {
                    sfx.click();
                    setZone(z);
                  }}
                >
                  {Object.entries(KEY_TO_ZONE).find(([, v]) => v === z)?.[0]}
                </button>
              ))}
            </div>
            {youShoot && <PowerPicker value={power} onChange={setPower} disabled={!working} />}
          </div>

          <div className="console__go">
            <Button variant="primary" className="go" onClick={lock} disabled={!canLock}>
              {youShoot ? "Shoot" : "Commit dive"}
            </Button>
            <Button variant="ghost" onClick={toggleMute} aria-pressed={muted}>
              {muted ? "Sound off" : "Sound on"}
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
