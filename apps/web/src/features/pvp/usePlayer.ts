"use client";

import "./polyfill";
import { useCallback, useEffect, useRef, useState } from "react";
import { Keypair, PublicKey, SystemProgram, Transaction, type TransactionInstruction } from "@solana/web3.js";
import { getWallets } from "@wallet-standard/app";
import type { Wallet, WalletAccount } from "@wallet-standard/base";
import { DEVNET_USDC, createSessionIx, findAta, sendFast, sendRawAndConfirm } from "@last-shot/chain-client";
import { getBurner, getChain, resetBurner } from "./chain";

const LAST_WALLET = "ls-wallet-v1";
const SESSION_SECONDS = 3 * 3600; // program maximum is 6h
const BURNER_TOPUP = 10_000_000; // 0.01 SOL for the match key's fees
const BURNER_LOW = 4_000_000;

type Feature = Record<string, (...a: never[]) => unknown>;
const feat = (w: Wallet, name: string): ((arg?: unknown) => Promise<unknown>) | undefined =>
  (w.features as Record<string, Feature | undefined>)[name]?.[
    name === "standard:connect" ? "connect" : name === "standard:disconnect" ? "disconnect" : "signTransaction"
  ] as never;

/** A wallet is usable if it can connect and sign Solana transactions. */
const usable = (w: Wallet) =>
  w.chains.some((c) => c.startsWith("solana:")) && !!feat(w, "standard:connect") && !!feat(w, "solana:signTransaction");

export interface Connection {
  wallet: Wallet;
  account: WalletAccount;
}

/**
 * Who is playing. With a connected wallet the wallet is the player: it signs the few
 * money-moving transactions, and authorises the browser's match key (a session key) to play
 * the kicks without a popup each time. With no wallet the match key is the player.
 */
export function usePlayer() {
  const [kp, setKp] = useState<Keypair | null>(null);
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [conn, setConn] = useState<Connection | null>(null);
  const [lamports, setLamports] = useState<number | null>(null);
  const [usdc, setUsdc] = useState<bigint | null>(null);
  const [keyLamports, setKeyLamports] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const connRef = useRef<Connection | null>(null);
  connRef.current = conn;

  useEffect(() => setKp(getBurner()), []);

  // wallets announce themselves (some after page load)
  useEffect(() => {
    const api = getWallets();
    const sync = () => setWallets(api.get().filter(usable));
    sync();
    const off = [api.on("register", sync), api.on("unregister", sync)];
    return () => off.forEach((f) => f());
  }, []);

  const connect = useCallback(async (w: Wallet, silent = false) => {
    try {
      const res = (await feat(w, "standard:connect")?.(silent ? { silent: true } : undefined)) as { accounts: readonly WalletAccount[] } | undefined;
      const account = res?.accounts?.[0] ?? w.accounts[0];
      if (!account) return;
      setConn({ wallet: w, account });
      window.localStorage.setItem(LAST_WALLET, w.name);
      setNote("");
    } catch (e) {
      if (!silent) setNote(`Could not connect ${w.name}: ${(e as Error).message}`);
    }
  }, []);

  // reconnect quietly to the wallet used last time
  const tried = useRef(false);
  useEffect(() => {
    if (tried.current || conn || wallets.length === 0) return;
    const last = window.localStorage.getItem(LAST_WALLET);
    const w = last ? wallets.find((x) => x.name === last) : undefined;
    if (w) {
      tried.current = true;
      void connect(w, true);
    }
  }, [wallets, conn, connect]);

  const disconnect = useCallback(async () => {
    const c = connRef.current;
    setConn(null);
    window.localStorage.removeItem(LAST_WALLET);
    try {
      await feat(c!.wallet, "standard:disconnect")?.();
    } catch {
      /* the wallet may not support it */
    }
  }, []);

  const player: PublicKey | null = conn ? new PublicKey(conn.account.address) : (kp?.publicKey ?? null);
  const usesWallet = !!conn;

  const refresh = useCallback(async () => {
    if (!player) return;
    try {
      const { base } = getChain();
      setLamports(await base.getBalance(player, "confirmed"));
      if (kp) setKeyLamports(conn ? await base.getBalance(kp.publicKey, "confirmed") : null);
      try {
        setUsdc(BigInt((await base.getTokenAccountBalance(findAta(player, DEVNET_USDC), "confirmed")).value.amount));
      } catch {
        setUsdc(0n);
      }
    } catch {
      /* keep the last known balance */
    }
  }, [player?.toBase58(), kp, !!conn]); // eslint-disable-line react-hooks/exhaustive-deps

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
      const c = connRef.current;
      if (!c) {
        if (!kp) throw new Error("The match key is not ready yet.");
        return sendFast(base, ixs, [kp], opts);
      }
      const tx = new Transaction().add(...ixs);
      tx.feePayer = new PublicKey(c.account.address);
      tx.recentBlockhash = (await base.getLatestBlockhash()).blockhash;
      const chain = c.account.chains.includes("solana:devnet" as never) || c.wallet.chains.includes("solana:devnet" as never) ? "solana:devnet" : undefined;
      const out = (await feat(c.wallet, "solana:signTransaction")?.({
        account: c.account,
        transaction: tx.serialize({ requireAllSignatures: false, verifySignatures: false }),
        chain,
      })) as { signedTransaction: Uint8Array }[] | undefined;
      const signed = out?.[0]?.signedTransaction;
      if (!signed) throw new Error("The wallet did not sign the transaction.");
      return sendRawAndConfirm(base, signed, opts);
    },
    [kp],
  );

  /** Extra instructions for the first transaction in a match: authorise the match key, and fund its fees. */
  const sessionIxs = useCallback(
    (game: PublicKey): TransactionInstruction[] => {
      if (!conn || !kp || !player) return [];
      const { cfg } = getChain();
      const out = [
        createSessionIx(cfg.programId, player, game, kp.publicKey, BigInt(Math.floor(Date.now() / 1000) + SESSION_SECONDS)),
      ];
      if ((keyLamports ?? 0) < BURNER_LOW) {
        out.push(SystemProgram.transfer({ fromPubkey: player, toPubkey: kp.publicKey, lamports: BURNER_TOPUP }));
      }
      return out;
    },
    [conn, kp, player, keyLamports],
  );

  return {
    kp, player, usesWallet, wallets, conn, connect, disconnect,
    lamports, usdc, note, airdrop, reset, refresh, signSend, sessionIxs,
  };
}
export type Player = ReturnType<typeof usePlayer>;
