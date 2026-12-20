import { POWERS, RULESET_V1, type Power } from "@last-shot/game-rules";
import { POWER_LABEL } from "@/features/match/zones";

const BLURB: Record<Power, string> = {
  controlled: "Placed, but keepers read it",
  driven: "The balanced option",
  blasted: "Hard to stop, easy to sail wide",
};

/** Odds come straight from the active ruleset so the UI can never drift from the rules. */
export function PowerPicker(props: { value: Power; onChange: (p: Power) => void; disabled: boolean }) {
  return (
    <div className="powers" role="group" aria-label="Shot power">
      {POWERS.map((p) => {
        const { missBps, saveBps } = RULESET_V1.powers[p];
        const save = saveBps / 100;
        const miss = missBps / 100;
        return (
          <button
            key={p}
            type="button"
            className="power"
            aria-pressed={props.value === p}
            disabled={props.disabled}
            onClick={() => props.onChange(p)}
          >
            <span className="power__name">{POWER_LABEL[p]}</span>
            <span className="power__blurb">{BLURB[p]}</span>
            <span className="meter meter--save">
              <span className="meter__label">Saved if guessed</span>
              <span className="meter__bar"><span className="meter__fill" style={{ width: `${save}%` }} /></span>
              <span className="meter__val">{save}%</span>
            </span>
            <span className="meter meter--miss">
              <span className="meter__label">Off target</span>
              <span className="meter__bar"><span className="meter__fill" style={{ width: `${Math.max(miss, 1.5)}%` }} /></span>
              <span className="meter__val">{miss}%</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
