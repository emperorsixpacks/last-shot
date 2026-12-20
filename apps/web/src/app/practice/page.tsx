import Link from "next/link";
import { PracticeMatch } from "@/features/match/PracticeMatch";

export const metadata = { title: "Practice · Last Shot" };

export default function PracticePage() {
  return (
    <main className="page">
      <div className="topbar">
        <Link className="wordmark" href="/">Last Shot</Link>
        <span className="pill">Practice. Local bot, not verifiable.</span>
      </div>
      <PracticeMatch />
    </main>
  );
}
