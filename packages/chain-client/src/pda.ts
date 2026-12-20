import { PublicKey } from "@solana/web3.js";

export const MATCH_SEED = Buffer.from("match");

export function nonceBytes(nonce: bigint): Buffer {
  const b = Buffer.alloc(8);
  new DataView(b.buffer, b.byteOffset, 8).setBigUint64(0, nonce, true);
  return b;
}

export function findMatchPda(creator: PublicKey, nonce: bigint, programId: PublicKey): [PublicKey, number] {
  return PublicKey.findProgramAddressSync([MATCH_SEED, creator.toBuffer(), nonceBytes(nonce)], programId);
}

export function findProgramIdentity(programId: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([Buffer.from("identity")], programId)[0];
}

export const SESSION_SEED = Buffer.from("session");

export function findSessionPda(programId: PublicKey, game: PublicKey, sessionSigner: PublicKey): [PublicKey, number] {
  return PublicKey.findProgramAddressSync([SESSION_SEED, game.toBuffer(), sessionSigner.toBuffer()], programId);
}

export const VAULT_SEED = Buffer.from("vault");
export const VAULT_AUTH_SEED = Buffer.from("vault-auth");

export const findVaultPda = (game: PublicKey, programId: PublicKey): [PublicKey, number] =>
  PublicKey.findProgramAddressSync([VAULT_SEED, game.toBuffer()], programId);

export const findVaultAuthPda = (programId: PublicKey): [PublicKey, number] =>
  PublicKey.findProgramAddressSync([VAULT_AUTH_SEED], programId);

export const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
const TOKEN_PROGRAM = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");

/** Associated token account address for (owner, mint), where Circle's faucet and wallets deliver tokens. */
export const findAta = (owner: PublicKey, mint: PublicKey): PublicKey =>
  PublicKey.findProgramAddressSync([owner.toBuffer(), TOKEN_PROGRAM.toBuffer(), mint.toBuffer()], ASSOCIATED_TOKEN_PROGRAM_ID)[0];
