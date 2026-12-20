import "./polyfill";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { resolveConfig, type ChainConfig } from "@last-shot/chain-client";

export interface Chain {
  cfg: ChainConfig;
  base: Connection;
  er: Connection;
}

let memo: Chain | null = null;

/** Devnet-only. resolveConfig throws NetworkGuardError for anything that looks like mainnet. */
export function getChain(): Chain {
  if (memo) return memo;
  const cfg = resolveConfig({
    NEXT_PUBLIC_SOLANA_CLUSTER: process.env.NEXT_PUBLIC_SOLANA_CLUSTER,
    NEXT_PUBLIC_SOLANA_RPC_URL: process.env.NEXT_PUBLIC_SOLANA_RPC_URL,
    NEXT_PUBLIC_ER_RPC_URL: process.env.NEXT_PUBLIC_ER_RPC_URL,
    NEXT_PUBLIC_PROGRAM_ID: process.env.NEXT_PUBLIC_PROGRAM_ID,
  });
  // A hung request must not freeze the reconcile loop: every RPC call gets a hard timeout.
  const timed: typeof fetch = (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(6000) });
  const conn = (url: string) => new Connection(url, { commitment: "confirmed", fetch: timed });
  memo = { cfg, base: conn(cfg.baseRpc), er: conn(cfg.erRpc) };
  return memo;
}

// ---- throwaway browser wallet: devnet only, never holds anything of value ----
const BURNER_KEY = "ls-burner-v1";

export function getBurner(): Keypair {
  const raw = window.localStorage.getItem(BURNER_KEY);
  if (raw) {
    try {
      return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw) as number[]));
    } catch {
      /* fall through and make a new one */
    }
  }
  const kp = Keypair.generate();
  window.localStorage.setItem(BURNER_KEY, JSON.stringify(Array.from(kp.secretKey)));
  return kp;
}

export function resetBurner(): Keypair {
  window.localStorage.removeItem(BURNER_KEY);
  return getBurner();
}

export const DELEGATION_PROGRAM = new PublicKey("DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh");

export const sol = (lamports: number) => (lamports / LAMPORTS_PER_SOL).toFixed(3);

export const explorer = (kind: "address" | "tx", id: string, er = false) =>
  `https://explorer.solana.com/${kind}/${id}?cluster=devnet`;

// ---- salts live in sessionStorage so a reload can still reveal ----
export interface SavedChoice { zone: number; power: number; salt: string; role: number }

const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
export const fromHex = (h: string) => Uint8Array.from(h.match(/../g)?.map((x) => parseInt(x, 16)) ?? []);

export function saveChoice(game: PublicKey, kick: number, c: { zone: number; power: number; salt: Uint8Array; role: number }) {
  const v: SavedChoice = { zone: c.zone, power: c.power, salt: toHex(c.salt), role: c.role };
  window.sessionStorage.setItem(`ls-choice:${game.toBase58()}:${kick}`, JSON.stringify(v));
}

export function loadChoice(game: PublicKey, kick: number): SavedChoice | null {
  const raw = window.sessionStorage.getItem(`ls-choice:${game.toBase58()}:${kick}`);
  return raw ? (JSON.parse(raw) as SavedChoice) : null;
}
