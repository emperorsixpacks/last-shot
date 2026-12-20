import Link from "next/link";
import { PvpMatch } from "@/features/pvp/PvpMatch";

export const metadata = { title: "Match · Last Shot" };

export default async function MatchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <main className="page">
      <div className="topbar">
        <Link className="wordmark" href="/">Last Shot</Link>
        <span className="pill">Devnet. Two players, MagicBlock rollup.</span>
      </div>
      <PvpMatch gameKey={id} />
    </main>
  );
}
