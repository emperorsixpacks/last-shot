use anchor_lang::prelude::*;
use anchor_lang::Discriminator;
use anchor_spl::token::{close_account, transfer, CloseAccount, Mint, Token, TokenAccount, Transfer};
use ephemeral_rollups_sdk::anchor::{commit, delegate, ephemeral, vrf, vrf_callback};
use ephemeral_rollups_sdk::cpi::DelegateConfig;
use ephemeral_rollups_sdk::ephem::MagicIntentBundleBuilder;
use ephemeral_rollups_sdk::vrf::consts::{program_identity_pubkey, DEFAULT_EPHEMERAL_QUEUE};
use ephemeral_rollups_sdk::vrf::instructions::{create_request_randomness_ix_const, RequestRandomnessParams};
use ephemeral_rollups_sdk::vrf::types::SerializableAccountMeta;

pub mod errors;
pub mod state;

use errors::LastShotError;
use state::*;

// Address of the keypair `cargo build-sbf` generated in target/deploy (gitignored). Deploying with another keypair? Run `anchor keys sync`.
declare_id!("6DYvVTYp5T3v3hcB7r1N4jjQUSMkT5fbCLKXZe9WywjL");

pub const MATCH_SEED: &[u8] = b"match";
pub const SESSION_SEED: &[u8] = b"session";
pub const VAULT_SEED: &[u8] = b"vault";
pub const VAULT_AUTH_SEED: &[u8] = b"vault-auth";

/// Compile-time identity so `find_program_address` never runs on-chain.
const PROGRAM_IDENTITY: Pubkey = program_identity_pubkey(&crate::ID);

#[ephemeral]
#[program]
pub mod last_shot {
    use super::*;

    // ---------- base layer ----------

    pub fn create_match(ctx: Context<CreateMatch>, nonce: u64, shots_per_player: u8) -> Result<()> {
        *ctx.accounts.game = Match::new(ctx.accounts.creator.key(), nonce, ctx.bumps.game, shots_per_player, 0, Pubkey::default())?;
        Ok(())
    }

    pub fn join_match(ctx: Context<JoinMatch>) -> Result<()> {
        require!(ctx.accounts.game.stake == 0, LastShotError::StakeRequired);
        ctx.accounts.game.join(ctx.accounts.opponent.key())?;
        Ok(())
    }

    /// Creator can withdraw a match nobody has joined and reclaim rent.
    pub fn cancel_unstarted(ctx: Context<CancelUnstarted>) -> Result<()> {
        require!(ctx.accounts.game.stake == 0, LastShotError::StakeRequired);
        Ok(())
    }

    // ---------- staked matches (base layer; devnet test tokens only) ----------

    /// Creates a match and locks the creator's stake in a program-owned vault, atomically.
    pub fn create_staked_match(ctx: Context<CreateStakedMatch>, nonce: u64, shots_per_player: u8, stake: u64) -> Result<()> {
        require!(stake > 0, LastShotError::BadStake);
        *ctx.accounts.game = Match::new(ctx.accounts.creator.key(), nonce, ctx.bumps.game, shots_per_player, stake, ctx.accounts.mint.key())?;
        transfer(
            CpiContext::new(
                ctx.accounts.token_program.key(),
                Transfer {
                    from: ctx.accounts.creator_token.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                    authority: ctx.accounts.creator.to_account_info(),
                },
            ),
            stake,
        )?;
        Ok(())
    }

    /// Joins a staked match and locks the same stake, atomically. A player can never be in without paying.
    pub fn join_staked_match(ctx: Context<JoinStakedMatch>) -> Result<()> {
        let stake = ctx.accounts.game.stake;
        require!(stake > 0, LastShotError::NoStake);
        ctx.accounts.game.join(ctx.accounts.opponent.key())?;
        transfer(
            CpiContext::new(
                ctx.accounts.token_program.key(),
                Transfer {
                    from: ctx.accounts.opponent_token.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                    authority: ctx.accounts.opponent.to_account_info(),
                },
            ),
            stake,
        )?;
        Ok(())
    }

    /// Creator withdraws an unjoined staked match and gets the stake back.
    pub fn cancel_staked(ctx: Context<CancelStaked>) -> Result<()> {
        let stake = ctx.accounts.game.stake;
        require!(stake > 0, LastShotError::NoStake);
        let seeds: &[&[u8]] = &[VAULT_AUTH_SEED, &[ctx.bumps.vault_auth]];
        transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                Transfer {
                    from: ctx.accounts.vault.to_account_info(),
                    to: ctx.accounts.creator_token.to_account_info(),
                    authority: ctx.accounts.vault_auth.to_account_info(),
                },
                &[seeds],
            ),
            stake,
        )?;
        close_account(CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            CloseAccount {
                account: ctx.accounts.vault.to_account_info(),
                destination: ctx.accounts.creator.to_account_info(),
                authority: ctx.accounts.vault_auth.to_account_info(),
            },
            &[seeds],
        ))?;
        Ok(())
    }

    /// Pays out a finished or cancelled staked match once it is back on the base layer.
    /// Anyone may call it; funds only ever go to the two players' token accounts.
    pub fn settle_match(ctx: Context<SettleMatch>) -> Result<()> {
        let payout = ctx.accounts.game.payout()?;
        ctx.accounts.game.paid = true;
        let seeds: &[&[u8]] = &[VAULT_AUTH_SEED, &[ctx.bumps.vault_auth]];
        fn pay<'info>(
            program: &Program<'info, Token>,
            vault: &Account<'info, TokenAccount>,
            auth: &UncheckedAccount<'info>,
            to: &Account<'info, TokenAccount>,
            seeds: &[&[u8]],
            amount: u64,
        ) -> Result<()> {
            transfer(
                CpiContext::new_with_signer(
                    program.key(),
                    Transfer { from: vault.to_account_info(), to: to.to_account_info(), authority: auth.to_account_info() },
                    &[seeds],
                ),
                amount,
            )
        }
        let (p, v, au) = (&ctx.accounts.token_program, &ctx.accounts.vault, &ctx.accounts.vault_auth);
        match payout {
            Payout::Winner(0, amount) => pay(p, v, au, &ctx.accounts.token_a, seeds, amount)?,
            Payout::Winner(_, amount) => pay(p, v, au, &ctx.accounts.token_b, seeds, amount)?,
            Payout::Refund(amount) => {
                pay(p, v, au, &ctx.accounts.token_a, seeds, amount)?;
                pay(p, v, au, &ctx.accounts.token_b, seeds, amount)?;
            }
        }
        Ok(())
    }

    /// Hands the match account to the ephemeral rollup. Only a player may do it, and only once joined.
    pub fn delegate_match(ctx: Context<DelegateMatch>) -> Result<()> {
        let game = &ctx.accounts.game;
        game.player_index(&ctx.accounts.payer.key()).ok_or(LastShotError::NotAPlayer)?;
        require!(game.phase == PHASE_JOINED, LastShotError::WrongPhase);
        let creator = game.creator;
        let nonce = game.nonce.to_le_bytes();
        ctx.accounts.delegate_game(&ctx.accounts.payer, &[MATCH_SEED, creator.as_ref(), &nonce], DelegateConfig::default())?;
        Ok(())
    }

    /// Player (wallet-signed, base layer, before delegation, once the match exists) authorises a throwaway key for this match.
    pub fn create_session(ctx: Context<CreateSession>, session_signer: Pubkey, expires_at: i64) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        check_session_expiry(now, expires_at)?;
        let game = &ctx.accounts.game;
        game.player_index(&ctx.accounts.player.key()).ok_or(LastShotError::NotAPlayer)?;
        // The creator authorises their key while the match is still open, so no second signature is needed after the opponent joins.
        require!(game.phase == PHASE_WAITING || game.phase == PHASE_JOINED, LastShotError::WrongPhase);
        *ctx.accounts.session = SessionToken {
            game: game.key(),
            player: ctx.accounts.player.key(),
            signer: session_signer,
            expires_at,
            bump: ctx.bumps.session,
        };
        Ok(())
    }

    /// Wallet-signed revoke. Closes the token and returns rent to the player.
    pub fn revoke_session(_ctx: Context<RevokeSession>) -> Result<()> {
        Ok(())
    }

    // ---------- ephemeral rollup ----------

    pub fn start_match(ctx: Context<PlayerAction>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let player = acting_player(&ctx.accounts.game, &ctx.accounts.player, ctx.accounts.session.as_deref(), now)?;
        let _ = player;
        ctx.accounts.game.start(now)?;
        Ok(())
    }

    pub fn commit_move(ctx: Context<PlayerAction>, commitment: [u8; 32]) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let player = acting_player(&ctx.accounts.game, &ctx.accounts.player, ctx.accounts.session.as_deref(), now)?;
        ctx.accounts.game.commit(player, commitment, now)?;
        Ok(())
    }

    pub fn reveal_move(ctx: Context<PlayerAction>, zone: u8, power: u8, salt: [u8; 32]) -> Result<()> {
        let key = ctx.accounts.game.key().to_bytes();
        let now = Clock::get()?.unix_timestamp;
        let player = acting_player(&ctx.accounts.game, &ctx.accounts.player, ctx.accounts.session.as_deref(), now)?;
        ctx.accounts.game.reveal(&key, player, zone, power, &salt, now)?;
        Ok(())
    }

    /// Anyone may trigger the single randomness request once both moves are revealed.
    pub fn request_randomness(ctx: Context<RequestRandomness>) -> Result<()> {
        let game_key = ctx.accounts.game.key();
        let kick = ctx.accounts.game.kick;
        ctx.accounts.game.mark_randomness_requested()?;
        let caller_seed = last_shot_rules::vrf_caller_seed(&game_key.to_bytes(), kick);
        let ix = create_request_randomness_ix_const(
            RequestRandomnessParams {
                payer: ctx.accounts.payer.key(),
                oracle_queue: ctx.accounts.oracle_queue.key(),
                callback_program_id: ID,
                callback_discriminator: instruction::ConsumeRandomness::DISCRIMINATOR.to_vec(),
                accounts_metas: Some(vec![SerializableAccountMeta { pubkey: game_key, is_signer: false, is_writable: true }]),
                caller_seed,
                ..Default::default()
            },
            PROGRAM_IDENTITY,
        );
        ctx.accounts.invoke_signed_vrf(&ctx.accounts.payer.to_account_info(), &ix)?;
        Ok(())
    }

    /// Oracle callback. The `#[vrf_callback]` accounts struct requires the scoped VRF identity as signer.
    pub fn consume_randomness(ctx: Context<ConsumeRandomness>, randomness: [u8; 32]) -> Result<()> {
        ctx.accounts.game.resolve(&randomness, Clock::get()?.unix_timestamp)?;
        Ok(())
    }

    /// Permissionless crank for missed deadlines.
    pub fn advance_timeout(ctx: Context<Crank>) -> Result<()> {
        ctx.accounts.game.timeout(Clock::get()?.unix_timestamp)?;
        Ok(())
    }

    /// Commits the final state to the base layer and returns ownership to this program.
    pub fn finalize_match(ctx: Context<FinalizeMatch>) -> Result<()> {
        require!(ctx.accounts.game.is_over(), LastShotError::NotFinished);
        ctx.accounts.game.exit(&crate::ID)?;
        MagicIntentBundleBuilder::new(
            ctx.accounts.payer.to_account_info(),
            ctx.accounts.magic_context.to_account_info(),
            ctx.accounts.magic_program.to_account_info(),
        )
        .commit_and_undelegate(&[ctx.accounts.game.to_account_info()])
        .build_and_invoke()?;
        Ok(())
    }
}

// ---------- accounts ----------

#[derive(Accounts)]
#[instruction(nonce: u64)]
pub struct CreateMatch<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,
    #[account(
        init,
        payer = creator,
        space = 8 + Match::INIT_SPACE,
        seeds = [MATCH_SEED, creator.key().as_ref(), &nonce.to_le_bytes()],
        bump
    )]
    pub game: Account<'info, Match>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(nonce: u64)]
pub struct CreateStakedMatch<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,
    #[account(
        init,
        payer = creator,
        space = 8 + Match::INIT_SPACE,
        seeds = [MATCH_SEED, creator.key().as_ref(), &nonce.to_le_bytes()],
        bump
    )]
    pub game: Account<'info, Match>,
    pub mint: Account<'info, Mint>,
    #[account(mut, token::mint = mint, token::authority = creator)]
    pub creator_token: Account<'info, TokenAccount>,
    #[account(
        init,
        payer = creator,
        seeds = [VAULT_SEED, game.key().as_ref()],
        bump,
        token::mint = mint,
        token::authority = vault_auth
    )]
    pub vault: Account<'info, TokenAccount>,
    /// CHECK: a PDA that only signs for vault transfers; it holds no data.
    #[account(seeds = [VAULT_AUTH_SEED], bump)]
    pub vault_auth: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct JoinStakedMatch<'info> {
    pub opponent: Signer<'info>,
    #[account(mut, seeds = [MATCH_SEED, game.creator.as_ref(), &game.nonce.to_le_bytes()], bump = game.bump)]
    pub game: Account<'info, Match>,
    #[account(mut, token::mint = game.mint, token::authority = opponent)]
    pub opponent_token: Account<'info, TokenAccount>,
    #[account(mut, seeds = [VAULT_SEED, game.key().as_ref()], bump, token::mint = game.mint)]
    pub vault: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct CancelStaked<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,
    #[account(
        mut,
        close = creator,
        has_one = creator,
        constraint = game.phase == PHASE_WAITING @ LastShotError::WrongPhase,
        seeds = [MATCH_SEED, creator.key().as_ref(), &game.nonce.to_le_bytes()],
        bump = game.bump
    )]
    pub game: Account<'info, Match>,
    #[account(mut, token::mint = game.mint, token::authority = creator)]
    pub creator_token: Account<'info, TokenAccount>,
    #[account(mut, seeds = [VAULT_SEED, game.key().as_ref()], bump, token::mint = game.mint)]
    pub vault: Account<'info, TokenAccount>,
    /// CHECK: a PDA that only signs for vault transfers; it holds no data.
    #[account(seeds = [VAULT_AUTH_SEED], bump)]
    pub vault_auth: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct SettleMatch<'info> {
    pub payer: Signer<'info>,
    #[account(mut, seeds = [MATCH_SEED, game.creator.as_ref(), &game.nonce.to_le_bytes()], bump = game.bump)]
    pub game: Account<'info, Match>,
    #[account(mut, seeds = [VAULT_SEED, game.key().as_ref()], bump, token::mint = game.mint)]
    pub vault: Account<'info, TokenAccount>,
    /// CHECK: a PDA that only signs for vault transfers; it holds no data.
    #[account(seeds = [VAULT_AUTH_SEED], bump)]
    pub vault_auth: UncheckedAccount<'info>,
    #[account(mut, token::mint = game.mint, token::authority = game.creator)]
    pub token_a: Account<'info, TokenAccount>,
    #[account(mut, token::mint = game.mint, token::authority = game.opponent)]
    pub token_b: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct JoinMatch<'info> {
    pub opponent: Signer<'info>,
    #[account(mut, seeds = [MATCH_SEED, game.creator.as_ref(), &game.nonce.to_le_bytes()], bump = game.bump)]
    pub game: Account<'info, Match>,
}

#[derive(Accounts)]
pub struct CancelUnstarted<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,
    #[account(
        mut,
        close = creator,
        has_one = creator,
        constraint = game.phase == PHASE_WAITING @ LastShotError::WrongPhase,
        seeds = [MATCH_SEED, creator.key().as_ref(), &game.nonce.to_le_bytes()],
        bump = game.bump
    )]
    pub game: Account<'info, Match>,
}

#[delegate]
#[derive(Accounts)]
pub struct DelegateMatch<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut, del, seeds = [MATCH_SEED, game.creator.as_ref(), &game.nonce.to_le_bytes()], bump = game.bump)]
    pub game: Account<'info, Match>,
}

/// `player` is the signing key: the wallet itself, or a session key when `session` is supplied.
#[derive(Accounts)]
pub struct PlayerAction<'info> {
    pub player: Signer<'info>,
    #[account(mut, seeds = [MATCH_SEED, game.creator.as_ref(), &game.nonce.to_le_bytes()], bump = game.bump)]
    pub game: Account<'info, Match>,
    #[account(seeds = [SESSION_SEED, game.key().as_ref(), player.key().as_ref()], bump = session.bump)]
    pub session: Option<Account<'info, SessionToken>>,
}

/// Resolves which player is acting. A session key acts as the wallet that authorised it,
/// only for this match and only until it expires.
fn acting_player(game: &Account<Match>, signer: &Signer, session: Option<&SessionToken>, now: i64) -> Result<u8> {
    match session {
        Some(s) => {
            require!(s.is_valid_for(&game.key(), &signer.key(), now), LastShotError::BadSession);
            Ok(game.player_index(&s.player).ok_or(LastShotError::NotAPlayer)?)
        }
        None => Ok(game.player_index(&signer.key()).ok_or(LastShotError::NotAPlayer)?),
    }
}

#[derive(Accounts)]
#[instruction(session_signer: Pubkey)]
pub struct CreateSession<'info> {
    #[account(mut)]
    pub player: Signer<'info>,
    #[account(seeds = [MATCH_SEED, game.creator.as_ref(), &game.nonce.to_le_bytes()], bump = game.bump)]
    pub game: Account<'info, Match>,
    #[account(
        init,
        payer = player,
        space = 8 + SessionToken::INIT_SPACE,
        seeds = [SESSION_SEED, game.key().as_ref(), session_signer.as_ref()],
        bump
    )]
    pub session: Account<'info, SessionToken>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct RevokeSession<'info> {
    #[account(mut)]
    pub player: Signer<'info>,
    #[account(mut, close = player, has_one = player)]
    pub session: Account<'info, SessionToken>,
}

#[derive(Accounts)]
pub struct Crank<'info> {
    pub caller: Signer<'info>,
    #[account(mut, seeds = [MATCH_SEED, game.creator.as_ref(), &game.nonce.to_le_bytes()], bump = game.bump)]
    pub game: Account<'info, Match>,
}

#[vrf]
#[derive(Accounts)]
pub struct RequestRandomness<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut, seeds = [MATCH_SEED, game.creator.as_ref(), &game.nonce.to_le_bytes()], bump = game.bump)]
    pub game: Account<'info, Match>,
    /// CHECK: the ephemeral-rollup oracle queue, pinned by address.
    #[account(mut, address = DEFAULT_EPHEMERAL_QUEUE)]
    pub oracle_queue: UncheckedAccount<'info>,
}

#[vrf_callback]
#[derive(Accounts)]
pub struct ConsumeRandomness<'info> {
    #[account(mut, seeds = [MATCH_SEED, game.creator.as_ref(), &game.nonce.to_le_bytes()], bump = game.bump)]
    pub game: Account<'info, Match>,
}

#[commit]
#[derive(Accounts)]
pub struct FinalizeMatch<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut, seeds = [MATCH_SEED, game.creator.as_ref(), &game.nonce.to_le_bytes()], bump = game.bump)]
    pub game: Account<'info, Match>,
}
