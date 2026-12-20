import type { KickRecord, PlayerId } from "@last-shot/game-rules";

const SYMBOL = { goal: "G", save: "S", miss: "✕" } as const;
const WORD = { goal: "goal", save: "saved", miss: "missed" } as const;

function Row(props: { who: PlayerId; name: string; kicks: KickRecord[]; min: number; score: number; shooting: boolean | null }) {
  const mine = props.kicks.filter((k) => k.shooter === props.who);
  const slots = Math.max(props.min, mine.length);
  return (
    <div className={`bug__row ${props.shooting ? "is-shooting" : ""}`}>
      <span className="bug__name">{props.name}</span>
      <span className="bug__role">{props.shooting === null ? "" : props.shooting ? "shooting" : "keeping"}</span>
      <span className="bug__pips" role="list" aria-label={`${props.name} kicks`}>
        {Array.from({ length: slots }, (_, i) => {
          const k = mine[i];
          return (
            <span
              key={i}
              role="listitem"
              className={`pip ${k ? `pip--${k.outcome}` : ""}`}
              aria-label={`Kick ${i + 1}: ${k ? WORD[k.outcome] : "to come"}`}
            >
              {k ? SYMBOL[k.outcome] : ""}
            </span>
          );
        })}
      </span>
      <span className="bug__n" aria-label={`${props.name} ${props.score}`}>{props.score}</span>
    </div>
  );
}

export function Scorebug(props: {
  kicks: KickRecord[];
  scoreYou: number;
  scoreOpp: number;
  shotsPerPlayer: number;
  youShoot: boolean | null;
  footer: string;
  /** Which seat the viewer holds. Defaults to A (practice). */
  you?: PlayerId;
  oppName?: string;
}) {
  const you = props.you ?? "A";
  const opp: PlayerId = you === "A" ? "B" : "A";
  return (
    <section className="bug" aria-label="Scoreboard">
      <Row who={you} name="You" kicks={props.kicks} min={props.shotsPerPlayer} score={props.scoreYou} shooting={props.youShoot} />
      <Row who={opp} name={props.oppName ?? "Bot"} kicks={props.kicks} min={props.shotsPerPlayer} score={props.scoreOpp} shooting={props.youShoot === null ? null : !props.youShoot} />
      <div className="bug__foot">{props.footer}</div>
    </section>
  );
}
