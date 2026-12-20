export function TimerRing({ seconds, total }: { seconds: number; total: number }) {
  const r = 20;
  const c = 2 * Math.PI * r;
  const low = seconds <= 3;
  return (
    <div className={`ring ${low ? "ring--low" : ""}`} role="timer" aria-label={`${seconds} seconds left`}>
      <svg viewBox="0 0 48 48" width="56" height="56" aria-hidden="true">
        <circle cx="24" cy="24" r={r} className="ring__track" />
        <circle
          cx="24"
          cy="24"
          r={r}
          className="ring__arc"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - seconds / total)}
          transform="rotate(-90 24 24)"
        />
      </svg>
      <span className="ring__n">{seconds}</span>
    </div>
  );
}
