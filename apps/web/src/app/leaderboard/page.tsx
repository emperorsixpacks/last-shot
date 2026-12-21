import Link from "next/link";
import { Leaderboard } from "@/features/pvp/Leaderboard";

export const metadata = { title: "Leaderboard · Last Shot" };

export default function LeaderboardPage() {
  return (
    <main className="page">
      <div className="topbar">
        <Link className="wordmark" href="/">Last Shot</Link>
        <span className="pill">Devnet. Test tokens only.</span>
      </div>
      <Leaderboard />
    </main>
  );
}
