import Link from "next/link";
import { Lobby } from "@/features/pvp/Lobby";

export const metadata = { title: "Play · Last Shot" };

export default function PlayPage() {
  return (
    <main className="page">
      <div className="topbar">
        <Link className="wordmark" href="/">Last Shot</Link>
        <span className="pill">Devnet. Test tokens only.</span>
      </div>
      <Lobby />
    </main>
  );
}
