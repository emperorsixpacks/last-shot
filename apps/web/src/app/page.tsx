import Link from "next/link";

export default function Home() {
  return (
    <main className="home">
      <div className="home__inner">
        <div className="home__copy">
          <span className="pill">Devnet prototype. Test tokens only.</span>
          <h1 className="home__title">Last<br />Shot</h1>
          <p className="home__lede">Pick a corner. Read the keeper. One kick decides it.</p>
          <div className="actions">
            <Link className="ls-btn ls-btn--primary" href="/practice">Play practice</Link>
            <Link className="ls-btn" href="/play">Play a friend</Link>
            <Link className="ls-btn ls-btn--ghost" href="/leaderboard">Leaderboard</Link>
          </div>
          <p className="note" style={{ maxWidth: "44ch" }}>
            Two-player matches run on Solana devnet and a MagicBlock rollup, with your own Solana wallet. Practice plays you against a bot
            with local randomness, so those results aren&apos;t verifiable.
          </p>
        </div>

        <svg className="home__goal" viewBox="0 0 600 400" role="img" aria-label="A ball curls into the top corner of the goal">
          <line className="line" x1="20" y1="330" x2="580" y2="330" />
          <g className="netgrid">
            {Array.from({ length: 19 }, (_, i) => (
              <line key={`v${i}`} className="net" x1={110 + i * 20} y1="80" x2={110 + i * 20} y2="330" />
            ))}
            {Array.from({ length: 13 }, (_, i) => (
              <line key={`h${i}`} className="net" x1="110" y1={80 + i * 20.8} x2="490" y2={80 + i * 20.8} />
            ))}
          </g>
          <path className="post" d="M110 330 V80 H490 V330" />
          <circle className="ripple" cx="460" cy="108" r="12" />
          <g className="ball">
            <circle cx="370" cy="270" r="22" fill="#f8fbfa" />
            <circle cx="370" cy="270" r="7" fill="#1a2622" />
            {[0, 1, 2, 3, 4].map((i) => {
              const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
              return <circle key={i} cx={370 + Math.cos(a) * 15} cy={270 + Math.sin(a) * 15} r="4" fill="#1a2622" />;
            })}
          </g>
        </svg>
      </div>
    </main>
  );
}
