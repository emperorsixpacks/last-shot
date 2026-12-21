"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";

type State = "checking" | "waking" | "ready" | "failed";

const SHOW_AFTER_MS = 500; // a warm server answers faster than this, so returning players see no flash
const GIVE_UP_MS = 90_000; // a cold free-tier start plus a paused database is well under this
const RETRY_MS = 1500;

/**
 * Wakes the server on the first load of the game pages and holds a preloader over them until
 * /api/health says the chain endpoints (and the database, if any) are reachable.
 */
export function PlayGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>("checking");
  const [elapsed, setElapsed] = useState(0);
  const run = useRef(0);

  const start = useCallback(() => {
    const id = ++run.current;
    const t0 = Date.now();
    setState("checking");
    setElapsed(0);
    const show = window.setTimeout(() => run.current === id && setState((s) => (s === "checking" ? "waking" : s)), SHOW_AFTER_MS);
    const tick = window.setInterval(() => run.current === id && setElapsed(Math.floor((Date.now() - t0) / 1000)), 500);
    (async () => {
      while (run.current === id && Date.now() - t0 < GIVE_UP_MS) {
        try {
          const r = await fetch("/api/health", { cache: "no-store", signal: AbortSignal.timeout(20_000) });
          if (r.ok) {
            if (run.current === id) setState("ready");
            break;
          }
        } catch {
          /* still starting up: keep trying */
        }
        await new Promise((res) => setTimeout(res, RETRY_MS));
      }
      if (run.current === id) setState((s) => (s === "ready" ? s : "failed"));
      window.clearTimeout(show);
      window.clearInterval(tick);
    })();
  }, []);

  useEffect(() => {
    start();
    return () => {
      run.current++;
    };
  }, [start]);

  const blocking = state === "waking" || state === "failed";
  return (
    <>
      {children}
      {blocking && (
        <div className="preloader" role="status" aria-live="polite">
          <div className="preloader__box">
            {state === "waking" ? (
              <>
                <span className="preloader__ball" aria-hidden="true" />
                <h2 className="preloader__title">Warming up the server</h2>
                <p className="preloader__text">
                  {elapsed < 8
                    ? "Checking the game server and the Solana connection."
                    : "The server was asleep. The first load can take about 30 seconds. Hang tight, you won't need to refresh."}
                </p>
              </>
            ) : (
              <>
                <h2 className="preloader__title">Can&apos;t reach the server</h2>
                <p className="preloader__text">It didn&apos;t respond in time. Check your connection and try again.</p>
                <Button variant="primary" onClick={start}>Try again</Button>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
