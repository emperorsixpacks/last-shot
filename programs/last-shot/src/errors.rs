use anchor_lang::prelude::*;

#[error_code]
#[derive(PartialEq, Eq)]
pub enum LastShotError {
    #[msg("Signer is not a player in this match")]
    NotAPlayer,
    #[msg("You cannot join your own match")]
    SelfJoin,
    #[msg("Match is not in the phase this instruction needs")]
    WrongPhase,
    #[msg("Deadline for this phase has passed")]
    TooLate,
    #[msg("Deadline for this phase has not passed yet")]
    TooEarly,
    #[msg("A move was already locked for this kick")]
    AlreadyCommitted,
    #[msg("A move was already revealed for this kick")]
    AlreadyRevealed,
    #[msg("Revealed move does not match the locked commitment")]
    CommitmentMismatch,
    #[msg("Zone or power is out of range")]
    BadChoice,
    #[msg("Unsupported match length")]
    BadFormat,
    #[msg("Randomness was already requested for this kick")]
    AlreadyRequested,
    #[msg("No randomness request is pending")]
    NoPendingRequest,
    #[msg("Match is not finished")]
    NotFinished,
    #[msg("Session is expired, revoked or not valid for this match")]
    BadSession,
    #[msg("Session lifetime is too long or already over")]
    BadSessionExpiry,
    #[msg("Stake must be between 1 and the maximum")]
    BadStake,
    #[msg("This match has a stake: use the staked instruction")]
    StakeRequired,
    #[msg("This match has no stake")]
    NoStake,
    #[msg("This match was already paid out")]
    AlreadyPaid,
}
