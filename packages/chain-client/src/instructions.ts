import { PublicKey, SystemProgram, SYSVAR_SLOT_HASHES_PUBKEY, TransactionInstruction } from "@solana/web3.js";
import {
  DELEGATION_PROGRAM_ID,
  MAGIC_CONTEXT_ID,
  MAGIC_PROGRAM_ID,
  delegateBufferPdaFromDelegatedAccountAndOwnerProgram,
  delegationMetadataPdaFromDelegatedAccount,
  delegationRecordPdaFromDelegatedAccount,
} from "@magicblock-labs/ephemeral-rollups-sdk";
import { sha256 } from "@noble/hashes/sha2.js";
import { findProgramIdentity, findSessionPda, findVaultAuthPda, findVaultPda, nonceBytes } from "./pda";

/** From the VRF SDK constants (ephemeral-vrf-sdk 0.20.1). */
export const VRF_PROGRAM_ID = new PublicKey("Vrf1RNUjXmQGjmQrQLvJHs9SNkvDJEsRVFPkfSQUwGz");
export const EPHEMERAL_ORACLE_QUEUE = new PublicKey("5hBR571xnXppuCPveTrctfTU7tJLSN94nq7kv7FRK5Tc");

/** Anchor discriminator: first 8 bytes of sha256("global:<snake_case_name>"). */
export function ixDiscriminator(name: string): Buffer {
  return Buffer.from(sha256(new TextEncoder().encode(`global:${name}`)).slice(0, 8));
}

const u8 = (n: number) => Buffer.from([n]);
function check32(name: string, b: Uint8Array) {
  if (b.length !== 32) throw new RangeError(`${name} must be 32 bytes`);
}

const meta = (pubkey: PublicKey, isSigner: boolean, isWritable: boolean) => ({ pubkey, isSigner, isWritable });

export function createMatchIx(programId: PublicKey, creator: PublicKey, game: PublicKey, nonce: bigint, shotsPerPlayer: 5 | 10) {
  return new TransactionInstruction({
    programId,
    keys: [meta(creator, true, true), meta(game, false, true), meta(SystemProgram.programId, false, false)],
    data: Buffer.concat([ixDiscriminator("create_match"), nonceBytes(nonce), u8(shotsPerPlayer)]),
  });
}

export const joinMatchIx = (programId: PublicKey, opponent: PublicKey, game: PublicKey) =>
  new TransactionInstruction({ programId, keys: [meta(opponent, true, false), meta(game, false, true)], data: ixDiscriminator("join_match") });

export const cancelUnstartedIx = (programId: PublicKey, creator: PublicKey, game: PublicKey) =>
  new TransactionInstruction({ programId, keys: [meta(creator, true, true), meta(game, false, true)], data: ixDiscriminator("cancel_unstarted") });

/** Base layer. Moves the match account into the ephemeral rollup. */
export function delegateMatchIx(programId: PublicKey, payer: PublicKey, game: PublicKey) {
  return new TransactionInstruction({
    programId,
    keys: [
      meta(payer, true, true),
      meta(delegateBufferPdaFromDelegatedAccountAndOwnerProgram(game, programId), false, true),
      meta(delegationRecordPdaFromDelegatedAccount(game), false, true),
      meta(delegationMetadataPdaFromDelegatedAccount(game), false, true),
      meta(game, false, true),
      meta(programId, false, false),
      meta(DELEGATION_PROGRAM_ID, false, false),
      meta(SystemProgram.programId, false, false),
    ],
    data: ixDiscriminator("delegate_match"),
  });
}

// ---- ephemeral rollup instructions ----
/** The optional third account is the session token; Anchor reads the program id in that slot as "none". */
const playerKeys = (programId: PublicKey, player: PublicKey, game: PublicKey, session?: PublicKey) => [
  meta(player, true, false),
  meta(game, false, true),
  meta(session ?? programId, false, false),
];

export const startMatchIx = (programId: PublicKey, player: PublicKey, game: PublicKey, session?: PublicKey) =>
  new TransactionInstruction({ programId, keys: playerKeys(programId, player, game, session), data: ixDiscriminator("start_match") });

export function commitMoveIx(programId: PublicKey, player: PublicKey, game: PublicKey, commitment: Uint8Array, session?: PublicKey) {
  check32("commitment", commitment);
  return new TransactionInstruction({ programId, keys: playerKeys(programId, player, game, session), data: Buffer.concat([ixDiscriminator("commit_move"), commitment]) });
}

export function revealMoveIx(programId: PublicKey, player: PublicKey, game: PublicKey, zone: number, power: number, salt: Uint8Array, session?: PublicKey) {
  check32("salt", salt);
  return new TransactionInstruction({
    programId,
    keys: playerKeys(programId, player, game, session),
    data: Buffer.concat([ixDiscriminator("reveal_move"), u8(zone), u8(power), salt]),
  });
}

export const requestRandomnessIx = (programId: PublicKey, payer: PublicKey, game: PublicKey) =>
  new TransactionInstruction({
    programId,
    keys: [
      meta(payer, true, true),
      meta(game, false, true),
      meta(EPHEMERAL_ORACLE_QUEUE, false, true),
      meta(findProgramIdentity(programId), false, false),
      meta(VRF_PROGRAM_ID, false, false),
      meta(SYSVAR_SLOT_HASHES_PUBKEY, false, false),
      meta(SystemProgram.programId, false, false),
    ],
    data: ixDiscriminator("request_randomness"),
  });

export const advanceTimeoutIx = (programId: PublicKey, caller: PublicKey, game: PublicKey, session?: PublicKey) =>
  new TransactionInstruction({ programId, keys: playerKeys(programId, caller, game, session), data: ixDiscriminator("advance_timeout") });

/** Commits the final state and returns the account to the base layer. */
export const finalizeMatchIx = (programId: PublicKey, payer: PublicKey, game: PublicKey) =>
  new TransactionInstruction({
    programId,
    keys: [meta(payer, true, true), meta(game, false, true), meta(MAGIC_PROGRAM_ID, false, false), meta(MAGIC_CONTEXT_ID, false, true)],
    data: ixDiscriminator("finalize_match"),
  });

/** Wallet-signed, base layer, before delegation: lets `sessionSigner` play this match until `expiresAt` (unix seconds, max 6h out). */
export function createSessionIx(programId: PublicKey, player: PublicKey, game: PublicKey, sessionSigner: PublicKey, expiresAt: bigint) {
  const exp = Buffer.alloc(8);
  new DataView(exp.buffer, exp.byteOffset, 8).setBigInt64(0, expiresAt, true);
  return new TransactionInstruction({
    programId,
    keys: [meta(player, true, true), meta(game, false, false), meta(findSessionPda(programId, game, sessionSigner)[0], false, true), meta(SystemProgram.programId, false, false)],
    data: Buffer.concat([ixDiscriminator("create_session"), sessionSigner.toBuffer(), exp]),
  });
}

export const revokeSessionIx = (programId: PublicKey, player: PublicKey, session: PublicKey) =>
  new TransactionInstruction({ programId, keys: [meta(player, true, true), meta(session, false, true)], data: ixDiscriminator("revoke_session") });

// ---- staked matches (devnet test tokens only; the web client's guard pins the mint) ----
export const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");

export function createStakedMatchIx(
  programId: PublicKey, creator: PublicKey, game: PublicKey, nonce: bigint, shotsPerPlayer: 5 | 10,
  stake: bigint, mint: PublicKey, creatorToken: PublicKey,
) {
  const st = Buffer.alloc(8);
  new DataView(st.buffer, st.byteOffset, 8).setBigUint64(0, stake, true);
  return new TransactionInstruction({
    programId,
    keys: [
      meta(creator, true, true), meta(game, false, true), meta(mint, false, false), meta(creatorToken, false, true),
      meta(findVaultPda(game, programId)[0], false, true), meta(findVaultAuthPda(programId)[0], false, false),
      meta(TOKEN_PROGRAM_ID, false, false), meta(SystemProgram.programId, false, false),
    ],
    data: Buffer.concat([ixDiscriminator("create_staked_match"), nonceBytes(nonce), u8(shotsPerPlayer), st]),
  });
}

export const joinStakedMatchIx = (programId: PublicKey, opponent: PublicKey, game: PublicKey, opponentToken: PublicKey) =>
  new TransactionInstruction({
    programId,
    keys: [
      meta(opponent, true, false), meta(game, false, true), meta(opponentToken, false, true),
      meta(findVaultPda(game, programId)[0], false, true), meta(TOKEN_PROGRAM_ID, false, false),
    ],
    data: ixDiscriminator("join_staked_match"),
  });

export const cancelStakedIx = (programId: PublicKey, creator: PublicKey, game: PublicKey, creatorToken: PublicKey) =>
  new TransactionInstruction({
    programId,
    keys: [
      meta(creator, true, true), meta(game, false, true), meta(creatorToken, false, true),
      meta(findVaultPda(game, programId)[0], false, true), meta(findVaultAuthPda(programId)[0], false, false),
      meta(TOKEN_PROGRAM_ID, false, false),
    ],
    data: ixDiscriminator("cancel_staked"),
  });

export const settleMatchIx = (programId: PublicKey, payer: PublicKey, game: PublicKey, tokenA: PublicKey, tokenB: PublicKey) =>
  new TransactionInstruction({
    programId,
    keys: [
      meta(payer, true, false), meta(game, false, true), meta(findVaultPda(game, programId)[0], false, true),
      meta(findVaultAuthPda(programId)[0], false, false), meta(tokenA, false, true), meta(tokenB, false, true),
      meta(TOKEN_PROGRAM_ID, false, false),
    ],
    data: ixDiscriminator("settle_match"),
  });
