"use client";

import "./polyfill";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Keypair, PublicKey, SystemProgram, Transaction, type TransactionInstruction } from "@solana/web3.js";
import { useAppKit, useAppKitAccount, useAppKitProvider, useDisconnect, useWalletInfo } from "@reown/appkit/react";
import { DEVNET_USDC, createSessionIx, findAta, sendFast, sendRawAndConfirm } from "@last-shot/chain-client";
import { getBurner, getChain, resetBurner } from "./chain";

const SESSION_SECONDS = 3 * 3600; // program maximum is 6h
const BURNER_TOPUP = 10_000_000; // 0.01 SOL for the match key's fees
const BURNER_LOW = 4_000_000;

interface SolanaProvider {
  signTransaction(tx: Transaction): Promise<Transaction>;
}

/**
 * Who is playing. With a connected wallet (Reown AppKit: browser extensions and WalletConnect
 * mobile wallets) the wallet is the player: it signs the few money-moving transactions and
 * authorises the browser's match key (a session key) to play the kicks without a popup each
 * time. With no wallet the match key is the player.
 */
export function usePlayer() {
  const [kp, setKp] = useState<Keypair | null>(null);
  const [lamports, setLamports] = useState<number | null>(null);
  const [usdc, setUsdc] = useState<bigint | null>(null);
  const [keyLamports, setKeyLamports] = useState<number | null>(null);
  const [note, setNote] = useState("");

  const { open } = useAppKit();
  const { disconnect: appKitDisconnect } = useDisconnect();
  const { address, isConnected } = useAppKitAccount({ namespace: "solana" });
  const { walletProvider } = useAppKitProvider<SolanaProvider>("solana");
  const { walletInfo } = useWalletInfo();
  const providerRef = useRef<SolanaProvider | undefined>(undefined);
  providerRef.current = walletProvider;

  useEffect(() => setKp(getBurner()), []);

  const walletKey = useMemo(() => {
    if (!isConnected || !address) return null;
    try {
      return new PublicKey(address);
    } catch {
      return null;
    }
  }, [isConnected, address]);

  const connect = useCallback(() => void open({ view: "Connect", namespace: "solana" }), [open]);
  const disconnect = useCallback(async () => {
    try {
      await appKitDisconnect({ namespace: "solana" });
    } catch {
      /* already disconnected */
    }
  }, [appKitDisconnect]);

  const player: PublicKey | null = walletKey ?? kp?.publicKey ?? null;
  const usesWallet = !!walletKey;
  const walletName = walletInfo?.name ?? "Wallet";

  const refresh = useCallback(async () => {
    if (!player) return;
    try {
      const { base } = getChain();
      setLamports(await base.getBalance(player, "confirmed"));
      if (kp) setKeyLamports(usesWallet ? await base.getBalance(kp.publicKey, "confirmed") : null);
      try {
        setUsdc(BigInt((await base.getTokenAccountBalance(findAta(player, DEVNET_USDC), "confirmed")).value.amount));
      } catch {
        setUsdc(0n);
      }
    } catch {
      /* keep the last known balance */
    }
  }, [player?.toBase58(), kp, usesWallet]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setLamports(null);
    setUsdc(null);
    if (!player) return;
    void refresh();
    const id = window.setInterval(refresh, 4000);
    return () => window.clearInterval(id);
  }, [player?.toBase58(), refresh]); // eslint-disable-line react-hooks/exhaustive-deps

  const airdrop = useCallback(async () => {
    if (!player) return;
    setNote("Asking the devnet faucet…");
    try {
      await getChain().base.requestAirdrop(player, 1_000_000_000);
      setNote("Airdrop requested. It can take a few seconds.");
      setTimeout(refresh, 3000);
    } catch {
      setNote("The devnet faucet refused this request. Use the web faucet instead.");
    }
  }, [player?.toBase58(), refresh]); // eslint-disable-line react-hooks/exhaustive-deps

  const reset = useCallback(() => {
    setKp(resetBurner());
    setLamports(null);
    setUsdc(null);
  }, []);

  /** Sends a base-layer transaction paid and signed by the player (the wallet popup, or the match key). */
  const signSend = useCallback(
    async (ixs: TransactionInstruction[], opts: { pollMs?: number } = {}) => {
      const { base } = getChain();
      const provider = providerRef.current;
      if (!usesWallet || !player) {
        if (!kp) throw new Error("The match key is not ready yet.");
        return sendFast(base, ixs, [kp], opts);
      }
      if (!provider) throw new Error("The wallet is not ready. Reconnect it and try again.");
      const tx = new Transaction().add(...ixs);
      tx.feePayer = player;
      tx.recentBlockhash = (await base.getLatestBlockhash()).blockhash;
      const signed = await provider.signTransaction(tx);
      return sendRawAndConfirm(base, signed.serialize(), opts);
    },
    [kp, usesWallet, player?.toBase58()], // eslint-disable-line react-hooks/exhaustive-deps
  );

  /** Extra instructions for the first transaction in a match: authorise the match key, and fund its fees. */
  const sessionIxs = useCallback(
    (game: PublicKey): TransactionInstruction[] => {
      if (!usesWallet || !kp || !player) return [];
      const { cfg } = getChain();
      const out = [
        createSessionIx(cfg.programId, player, game, kp.publicKey, BigInt(Math.floor(Date.now() / 1000) + SESSION_SECONDS)),
      ];
      if ((keyLamports ?? 0) < BURNER_LOW) {
        out.push(SystemProgram.transfer({ fromPubkey: player, toPubkey: kp.publicKey, lamports: BURNER_TOPUP }));
      }
      return out;
    },
    [usesWallet, kp, player, keyLamports],
  );

  return {
    kp, player, usesWallet, walletName, connect, disconnect,
    lamports, usdc, note, airdrop, reset, refresh, signSend, sessionIxs,
  };
}
export type Player = ReturnType<typeof usePlayer>;
