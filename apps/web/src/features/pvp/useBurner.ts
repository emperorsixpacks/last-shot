"use client";

import "./polyfill";
import { useCallback, useEffect, useState } from "react";
import type { Keypair } from "@solana/web3.js";
import { DEVNET_USDC, findAta } from "@last-shot/chain-client";
import { getBurner, getChain, resetBurner } from "./chain";

/** The browser's throwaway devnet wallet and its base-layer balance. */
export function useBurner() {
  const [kp, setKp] = useState<Keypair | null>(null);
  const [lamports, setLamports] = useState<number | null>(null);
  const [usdc, setUsdc] = useState<bigint | null>(null);
  const [note, setNote] = useState("");

  useEffect(() => setKp(getBurner()), []);

  const refresh = useCallback(async () => {
    if (!kp) return;
    try {
      const { base } = getChain();
      setLamports(await base.getBalance(kp.publicKey, "confirmed"));
      try {
        setUsdc(BigInt((await base.getTokenAccountBalance(findAta(kp.publicKey, DEVNET_USDC), "confirmed")).value.amount));
      } catch {
        setUsdc(0n); // no token account yet
      }
    } catch {
      /* keep the last known balance */
    }
  }, [kp]);

  useEffect(() => {
    if (!kp) return;
    void refresh();
    const id = window.setInterval(refresh, 4000);
    return () => window.clearInterval(id);
  }, [kp, refresh]);

  const airdrop = useCallback(async () => {
    if (!kp) return;
    setNote("Asking the devnet faucet…");
    try {
      await getChain().base.requestAirdrop(kp.publicKey, 1_000_000_000);
      setNote("Airdrop requested. It can take a few seconds.");
      setTimeout(refresh, 3000);
    } catch {
      setNote("The devnet faucet refused this request. Use the web faucet instead.");
    }
  }, [kp, refresh]);

  const reset = useCallback(() => {
    setKp(resetBurner());
    setLamports(null);
    setUsdc(null);
  }, []);

  return { kp, lamports, usdc, note, airdrop, reset, refresh };
}
