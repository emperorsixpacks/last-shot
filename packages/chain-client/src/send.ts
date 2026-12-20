import { Connection, Keypair, Transaction, TransactionInstruction } from "@solana/web3.js";

/** Anchor custom error numbers in declaration order (programs/last-shot/src/errors.rs), starting at 6000. */
export const PROGRAM_ERRORS = [
  "NotAPlayer", "SelfJoin", "WrongPhase", "TooLate", "TooEarly", "AlreadyCommitted", "AlreadyRevealed",
  "CommitmentMismatch", "BadChoice", "BadFormat", "AlreadyRequested", "NoPendingRequest", "NotFinished",
  "BadSession", "BadSessionExpiry", "BadStake", "StakeRequired", "NoStake", "AlreadyPaid",
] as const;
export type ProgramErrorName = (typeof PROGRAM_ERRORS)[number];

export class TxError extends Error {
  constructor(message: string, readonly programError: ProgramErrorName | null, readonly signature: string | null) {
    super(message);
  }
}

function programErrorOf(err: unknown): ProgramErrorName | null {
  const code = (err as { InstructionError?: [number, { Custom?: number }] } | null)?.InstructionError?.[1]?.Custom;
  return typeof code === "number" ? (PROGRAM_ERRORS[code - 6000] ?? null) : null;
}

/**
 * Sends and confirms with short status polling. The 8 s commit window is too tight for the
 * default confirmation loop, so this polls every `pollMs`. Throws TxError (with the program
 * error name when there is one) if the transaction fails or does not land in `timeoutMs`.
 */
export async function sendFast(
  conn: Connection,
  ixs: TransactionInstruction[],
  signers: Keypair[],
  opts: { pollMs?: number; timeoutMs?: number } = {},
): Promise<string> {
  const { pollMs = 100, timeoutMs = 20_000 } = opts;
  const tx = new Transaction().add(...ixs);
  tx.feePayer = signers[0]!.publicKey;
  tx.recentBlockhash = (await conn.getLatestBlockhash()).blockhash;
  tx.sign(...signers);
  return sendRawAndConfirm(conn, tx.serialize(), opts);
}

/** Same as sendFast, for a transaction something else (a browser wallet) already signed. */
export async function sendRawAndConfirm(
  conn: Connection,
  raw: Uint8Array | Buffer,
  opts: { pollMs?: number; timeoutMs?: number } = {},
): Promise<string> {
  const { pollMs = 100, timeoutMs = 20_000 } = opts;
  const sig = await conn.sendRawTransaction(raw, { skipPreflight: true });
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const st = (await conn.getSignatureStatuses([sig])).value[0];
    if (st) {
      if (st.err) {
        const name = programErrorOf(st.err);
        throw new TxError(name ?? `transaction failed: ${JSON.stringify(st.err)}`, name, sig);
      }
      if (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized" || pollMs < 300) return sig;
    }
    await new Promise((r) => setTimeout(r, pollMs));
  }
  throw new TxError("transaction was not confirmed in time", null, sig);
}
