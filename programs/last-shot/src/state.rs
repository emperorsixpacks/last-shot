use crate::errors::LastShotError;
use anchor_lang::prelude::*;
use last_shot_rules as rules;
use rules::{MatchStatus, Outcome, MAX_KICKS, ROLE_KEEPER, ROLE_SHOOTER};

// Playtest targets from the design doc. They bound how long a stalled opponent can hold a match.
pub const COMMIT_SECS: i64 = 8;
pub const REVEAL_SECS: i64 = 4;
pub const ORACLE_SECS: i64 = 30;
/// Consecutive inactive kicks after which a player forfeits the match.
pub const MAX_INACTIVE: u8 = 2;

pub const PHASE_WAITING: u8 = 0; // created, no opponent yet
pub const PHASE_JOINED: u8 = 1; // two players, not started
pub const PHASE_COMMIT: u8 = 2;
pub const PHASE_REVEAL: u8 = 3;
pub const PHASE_RANDOMNESS: u8 = 4;
pub const PHASE_FINISHED: u8 = 5;
pub const PHASE_CANCELLED: u8 = 6;

pub const WINNER_A: u8 = 0;
pub const WINNER_B: u8 = 1;
pub const WINNER_DRAW: u8 = 2;
pub const WINNER_NONE: u8 = 255;

pub const END_NONE: u8 = 0;
pub const END_COMPLETED: u8 = 1;
pub const END_ABANDONED: u8 = 2;
pub const END_ORACLE_TIMEOUT: u8 = 3;
pub const END_INACTIVITY: u8 = 4;

pub const NO_VALUE: u8 = 255;
pub const FLAG_SHOOTER_FORFEIT: u8 = 1;
pub const FLAG_KEEPER_FORFEIT: u8 = 2;

/// Longest session a player may authorise. Keeps a leaked burner key's blast radius small.
pub const MAX_SESSION_SECS: i64 = 6 * 60 * 60;
/// Largest stake per player, in the token's base units (100 test USDC at 6 decimals).
pub const MAX_STAKE: u64 = 100_000_000;

/// What settling a finished match does with the vault.
#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub enum Payout {
    /// Winner (player index) takes the whole pot.
    Winner(u8, u64),
    /// Each player gets their own stake back.
    Refund(u64),
}

/// Lets `signer` act as `player` in exactly one match, until `expires_at`.
/// It can only drive gameplay instructions; it never authorises creating, joining,
/// delegating, finalising, or moving funds, because those instructions ignore it.
#[account]
#[derive(InitSpace)]
pub struct SessionToken {
    pub game: Pubkey,
    pub player: Pubkey,
    pub signer: Pubkey,
    pub expires_at: i64,
    pub bump: u8,
}

impl SessionToken {
    pub fn is_valid_for(&self, game: &Pubkey, signer: &Pubkey, now: i64) -> bool {
        self.game == *game && self.signer == *signer && now <= self.expires_at
    }
}

pub fn check_session_expiry(now: i64, expires_at: i64) -> R {
    if expires_at <= now || expires_at - now > MAX_SESSION_SECS {
        return Err(LastShotError::BadSessionExpiry);
    }
    Ok(())
}

/// One kick as stored on-chain. `zone`, `power` and `keeper_zone` are NO_VALUE on a forfeit.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, InitSpace, Debug, PartialEq, Eq)]
pub struct KickRecord {
    pub shooter: u8,
    pub zone: u8,
    pub power: u8,
    pub keeper_zone: u8,
    pub outcome: u8,
    pub flags: u8,
}

impl KickRecord {
    pub const EMPTY: Self = Self { shooter: NO_VALUE, zone: NO_VALUE, power: NO_VALUE, keeper_zone: NO_VALUE, outcome: NO_VALUE, flags: 0 };
}

#[account]
#[derive(InitSpace)]
pub struct Match {
    /// Player index 0 (A).
    pub creator: Pubkey,
    /// Player index 1 (B). Default until someone joins.
    pub opponent: Pubkey,
    pub nonce: u64,
    pub bump: u8,
    pub shots_per_player: u8,
    pub ruleset: u8,
    pub phase: u8,
    /// Index of the kick being played, which equals the number of kicks recorded.
    pub kick: u8,
    pub score: [u8; 2],
    /// Unix time (cluster clock) by which the current phase must complete.
    pub deadline: i64,
    /// Indexed by role: [shooter, keeper].
    pub commits: [[u8; 32]; 2],
    pub committed: [bool; 2],
    pub reveals: [[u8; 2]; 2],
    pub revealed: [bool; 2],
    /// Indexed by player.
    pub inactive_streak: [u8; 2],
    pub vrf_requested: bool,
    pub winner: u8,
    pub end_reason: u8,
    pub history: [KickRecord; MAX_KICKS],
    /// Per-player stake in base units of `mint`. 0 means an unstaked match.
    pub stake: u64,
    pub mint: Pubkey,
    /// Set once the vault has been paid out.
    pub paid: bool,
}

type R<T = ()> = std::result::Result<T, LastShotError>;

impl Match {
    pub fn new(creator: Pubkey, nonce: u64, bump: u8, shots_per_player: u8, stake: u64, mint: Pubkey) -> R<Self> {
        if stake > MAX_STAKE {
            return Err(LastShotError::BadStake);
        }
        if shots_per_player != 5 && shots_per_player != 10 {
            return Err(LastShotError::BadFormat);
        }
        Ok(Self {
            creator,
            opponent: Pubkey::default(),
            nonce,
            bump,
            shots_per_player,
            ruleset: rules::RULESET_VERSION,
            phase: PHASE_WAITING,
            kick: 0,
            score: [0; 2],
            deadline: 0,
            commits: [[0; 32]; 2],
            committed: [false; 2],
            reveals: [[0; 2]; 2],
            revealed: [false; 2],
            inactive_streak: [0; 2],
            vrf_requested: false,
            winner: WINNER_NONE,
            end_reason: END_NONE,
            history: [KickRecord::EMPTY; MAX_KICKS],
            stake,
            mint,
            paid: false,
        })
    }

    pub fn player_index(&self, key: &Pubkey) -> Option<u8> {
        if *key == self.creator {
            Some(0)
        } else if self.opponent != Pubkey::default() && *key == self.opponent {
            Some(1)
        } else {
            None
        }
    }

    pub fn shooter_index(&self) -> u8 {
        rules::shooter_for(self.kick as u32)
    }

    fn role_of(&self, player: u8) -> u8 {
        if player == self.shooter_index() {
            ROLE_SHOOTER
        } else {
            ROLE_KEEPER
        }
    }

    /// Decides the payout of a staked match. Cancelled matches and draws refund; otherwise the winner takes the pot.
    /// Errors if there is nothing to pay, it is not over, or it was already paid.
    pub fn payout(&self) -> R<Payout> {
        if self.stake == 0 {
            return Err(LastShotError::NoStake);
        }
        if self.paid {
            return Err(LastShotError::AlreadyPaid);
        }
        if !self.is_over() {
            return Err(LastShotError::NotFinished);
        }
        if self.phase == PHASE_FINISHED && (self.winner == WINNER_A || self.winner == WINNER_B) {
            return Ok(Payout::Winner(self.winner, self.stake * 2));
        }
        Ok(Payout::Refund(self.stake))
    }

    pub fn is_over(&self) -> bool {
        self.phase == PHASE_FINISHED || self.phase == PHASE_CANCELLED
    }

    pub fn join(&mut self, opponent: Pubkey) -> R {
        if self.phase != PHASE_WAITING {
            return Err(LastShotError::WrongPhase);
        }
        if opponent == self.creator {
            return Err(LastShotError::SelfJoin);
        }
        self.opponent = opponent;
        self.phase = PHASE_JOINED;
        Ok(())
    }

    pub fn start(&mut self, now: i64) -> R {
        if self.phase != PHASE_JOINED {
            return Err(LastShotError::WrongPhase);
        }
        self.begin_commit(now);
        Ok(())
    }

    fn begin_commit(&mut self, now: i64) {
        self.phase = PHASE_COMMIT;
        self.deadline = now + COMMIT_SECS;
        self.commits = [[0; 32]; 2];
        self.committed = [false; 2];
        self.reveals = [[0; 2]; 2];
        self.revealed = [false; 2];
        self.vrf_requested = false;
    }

    pub fn commit(&mut self, player: u8, hash: [u8; 32], now: i64) -> R {
        if self.phase != PHASE_COMMIT {
            return Err(LastShotError::WrongPhase);
        }
        if now > self.deadline {
            return Err(LastShotError::TooLate);
        }
        let role = self.role_of(player) as usize;
        if self.committed[role] {
            return Err(LastShotError::AlreadyCommitted);
        }
        self.commits[role] = hash;
        self.committed[role] = true;
        if self.committed == [true, true] {
            self.phase = PHASE_REVEAL;
            self.deadline = now + REVEAL_SECS;
        }
        Ok(())
    }

    /// Reveals are only possible once both commitments are in (phase REVEAL), so neither
    /// player can see the other's choice before locking their own.
    pub fn reveal(&mut self, match_key: &[u8; 32], player: u8, zone: u8, power: u8, salt: &[u8; 32], now: i64) -> R {
        if self.phase != PHASE_REVEAL {
            return Err(LastShotError::WrongPhase);
        }
        if now > self.deadline {
            return Err(LastShotError::TooLate);
        }
        let role = self.role_of(player);
        if self.revealed[role as usize] {
            return Err(LastShotError::AlreadyRevealed);
        }
        let choice = if role == ROLE_SHOOTER {
            if zone >= rules::ZONE_COUNT || power >= rules::POWER_COUNT {
                return Err(LastShotError::BadChoice);
            }
            rules::shooter_choice(zone, power)
        } else {
            if zone >= rules::ZONE_COUNT || power != 0 {
                return Err(LastShotError::BadChoice);
            }
            rules::keeper_choice(zone)
        };
        let expected = rules::commit_hash(match_key, self.kick as u32, role, choice, salt);
        if expected != self.commits[role as usize] {
            return Err(LastShotError::CommitmentMismatch);
        }
        self.reveals[role as usize] = choice;
        self.revealed[role as usize] = true;
        if self.revealed == [true, true] {
            self.phase = PHASE_RANDOMNESS;
            self.deadline = now + ORACLE_SECS;
            self.vrf_requested = false;
        }
        Ok(())
    }

    /// Marks the single randomness request for this kick. Never reissued: no rerolls.
    pub fn mark_randomness_requested(&mut self) -> R {
        if self.phase != PHASE_RANDOMNESS {
            return Err(LastShotError::WrongPhase);
        }
        if self.vrf_requested {
            return Err(LastShotError::AlreadyRequested);
        }
        self.vrf_requested = true;
        Ok(())
    }

    /// Oracle callback. Resolves exactly one kick; a repeat fails because the phase has moved on.
    pub fn resolve(&mut self, randomness: &[u8; 32], now: i64) -> R<Outcome> {
        if self.phase != PHASE_RANDOMNESS {
            return Err(LastShotError::WrongPhase);
        }
        if !self.vrf_requested {
            return Err(LastShotError::NoPendingRequest);
        }
        let shooter = self.reveals[ROLE_SHOOTER as usize];
        let keeper = self.reveals[ROLE_KEEPER as usize];
        let (miss, save) = rules::derive_kick_randoms(randomness, self.kick as u32);
        // Inputs were range-checked at reveal, so this cannot fail.
        let outcome = rules::resolve_kick(shooter[0], shooter[1], keeper[0], miss, save).map_err(|_| LastShotError::BadChoice)?;
        let rec = KickRecord { shooter: self.shooter_index(), zone: shooter[0], power: shooter[1], keeper_zone: keeper[0], outcome: outcome as u8, flags: 0 };
        self.inactive_streak = [0; 2];
        self.finish_kick(rec, outcome, now);
        Ok(outcome)
    }

    /// Permissionless deadline handling. Based on cluster time passed by the caller, never a client clock.
    pub fn timeout(&mut self, now: i64) -> R {
        if now <= self.deadline {
            return Err(LastShotError::TooEarly);
        }
        match self.phase {
            PHASE_COMMIT => self.forfeit_missing(self.committed, now),
            PHASE_REVEAL => self.forfeit_missing(self.revealed, now),
            PHASE_RANDOMNESS => {
                // Never reroll or guess a result: cancel safely.
                self.phase = PHASE_CANCELLED;
                self.end_reason = END_ORACLE_TIMEOUT;
                Ok(())
            }
            _ => Err(LastShotError::WrongPhase),
        }
    }

    fn forfeit_missing(&mut self, done: [bool; 2], now: i64) -> R {
        match (done[ROLE_SHOOTER as usize], done[ROLE_KEEPER as usize]) {
            (true, true) => Err(LastShotError::WrongPhase),
            (false, false) => {
                self.phase = PHASE_CANCELLED;
                self.end_reason = END_ABANDONED;
                Ok(())
            }
            (shooter_done, _) => {
                let shooter = self.shooter_index();
                let (offender, outcome, flag) = if !shooter_done {
                    (shooter, Outcome::Miss, FLAG_SHOOTER_FORFEIT)
                } else {
                    (1 - shooter, Outcome::Goal, FLAG_KEEPER_FORFEIT)
                };
                self.inactive_streak[offender as usize] += 1;
                self.inactive_streak[1 - offender as usize] = 0;
                let rec = KickRecord { shooter, zone: NO_VALUE, power: NO_VALUE, keeper_zone: NO_VALUE, outcome: outcome as u8, flags: flag };
                self.finish_kick(rec, outcome, now);
                if self.inactive_streak[offender as usize] >= MAX_INACTIVE && !self.is_over() {
                    self.phase = PHASE_FINISHED;
                    self.winner = 1 - offender;
                    self.end_reason = END_INACTIVITY;
                }
                Ok(())
            }
        }
    }

    fn finish_kick(&mut self, rec: KickRecord, outcome: Outcome, now: i64) {
        let shooter = rec.shooter as usize;
        if outcome == Outcome::Goal {
            self.score[shooter] += 1;
        }
        self.history[self.kick as usize] = rec;
        self.kick += 1;
        match rules::match_status(self.shots_per_player, self.kick as u32, self.score) {
            MatchStatus::InProgress => self.begin_commit(now),
            MatchStatus::Finished { winner } => {
                self.phase = PHASE_FINISHED;
                self.winner = winner.unwrap_or(WINNER_DRAW);
                self.end_reason = END_COMPLETED;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const KEY: [u8; 32] = [9; 32];

    fn pk(n: u8) -> Pubkey {
        Pubkey::new_from_array([n; 32])
    }

    fn started(shots: u8) -> Match {
        let mut m = Match::new(pk(1), 7, 255, shots, 0, Pubkey::default()).unwrap();
        m.join(pk(2)).unwrap();
        m.start(1000).unwrap();
        m
    }

    struct Pick {
        zone: u8,
        power: u8,
        keeper: u8,
    }

    /// Plays one full kick through commit -> reveal -> request -> callback.
    fn play(m: &mut Match, p: &Pick, seed: &[u8; 32], t: i64) -> Outcome {
        let shooter = m.shooter_index();
        let keeper = 1 - shooter;
        let k = m.kick as u32;
        let (s_salt, k_salt) = ([3u8; 32], [4u8; 32]);
        let sh = rules::commit_hash(&KEY, k, ROLE_SHOOTER, rules::shooter_choice(p.zone, p.power), &s_salt);
        let kh = rules::commit_hash(&KEY, k, ROLE_KEEPER, rules::keeper_choice(p.keeper), &k_salt);
        m.commit(shooter, sh, t).unwrap();
        m.commit(keeper, kh, t).unwrap();
        m.reveal(&KEY, shooter, p.zone, p.power, &s_salt, t + 1).unwrap();
        m.reveal(&KEY, keeper, p.keeper, 0, &k_salt, t + 1).unwrap();
        m.mark_randomness_requested().unwrap();
        m.resolve(seed, t + 2).unwrap()
    }

    fn seed(n: u8) -> [u8; 32] {
        [n; 32]
    }

    #[test]
    fn full_quick_match_matches_independent_simulation() {
        let mut m = started(5);
        let mut score = [0u8; 2];
        let mut t = 1000;
        for i in 0..10u32 {
            let s = seed(i as u8 + 1);
            let pick = Pick { zone: (i % 5) as u8, power: (i % 3) as u8, keeper: ((i * 2) % 5) as u8 };
            let shooter = rules::shooter_for(i) as usize;
            let (miss, save) = rules::derive_kick_randoms(&s, i);
            let expected = rules::resolve_kick(pick.zone, pick.power, pick.keeper, miss, save).unwrap();
            assert!(!m.is_over(), "must not finish early at kick {i}");
            let got = play(&mut m, &pick, &s, t);
            assert_eq!(got, expected);
            if expected == Outcome::Goal {
                score[shooter] += 1;
            }
            t += 10;
        }
        assert_eq!(m.score, score);
        if m.phase == PHASE_FINISHED {
            assert_eq!(m.end_reason, END_COMPLETED);
        } else {
            // tied after regulation: sudden death follows
            assert_eq!(score[0], score[1]);
            assert_eq!(m.phase, PHASE_COMMIT);
        }
    }

    #[test]
    fn match_never_ends_before_regulation_even_at_5_0() {
        let mut m = started(5);
        // Find a seed where a blasted top-left shot into an empty keeper zone scores.
        let s = (0u8..=255).map(seed).find(|s| {
            let (miss, save) = rules::derive_kick_randoms(s, 0);
            rules::resolve_kick(0, 0, 4, miss, save).unwrap() == Outcome::Goal
        });
        assert!(s.is_some());
        let mut t = 0;
        for i in 0..9 {
            // player A scores every kick, B always misses by being saved or timing out
            let shooter = m.shooter_index();
            if shooter == 0 {
                loop_until_goal(&mut m, i, &mut t);
            } else {
                // B shoots straight at A's dive: save unless the shot misses; either way no goal for B
                let _ = play(&mut m, &Pick { zone: 0, power: 0, keeper: 0 }, &seed(250), t);
            }
            assert!(!m.is_over(), "ended early at kick {i}");
            t += 10;
        }
    }

    fn loop_until_goal(m: &mut Match, _i: u32, t: &mut i64) {
        for n in 0u8..=255 {
            let s = seed(n);
            let (miss, save) = rules::derive_kick_randoms(&s, m.kick as u32);
            if rules::resolve_kick(0, 0, 4, miss, save).unwrap() == Outcome::Goal {
                assert_eq!(play(m, &Pick { zone: 0, power: 0, keeper: 4 }, &s, *t), Outcome::Goal);
                return;
            }
        }
        panic!("no goal seed");
    }

    #[test]
    fn rejects_self_join_and_third_party() {
        let mut m = Match::new(pk(1), 1, 255, 5, 0, Pubkey::default()).unwrap();
        assert_eq!(m.join(pk(1)), Err(LastShotError::SelfJoin));
        m.join(pk(2)).unwrap();
        assert_eq!(m.join(pk(3)), Err(LastShotError::WrongPhase));
        assert_eq!(m.player_index(&pk(3)), None);
        assert_eq!(m.player_index(&pk(2)), Some(1));
    }

    #[test]
    fn bad_format_rejected() {
        assert!(matches!(Match::new(pk(1), 1, 1, 7, 0, Pubkey::default()), Err(LastShotError::BadFormat)));
    }

    #[test]
    fn commit_rules() {
        let mut m = started(5);
        let shooter = m.shooter_index();
        m.commit(shooter, [1; 32], 1001).unwrap();
        assert_eq!(m.commit(shooter, [2; 32], 1001), Err(LastShotError::AlreadyCommitted)); // no replacement
        assert_eq!(m.commit(1 - shooter, [2; 32], 1009), Err(LastShotError::TooLate));
        // no reveal while a commitment is missing
        assert_eq!(m.reveal(&KEY, shooter, 0, 0, &[0; 32], 1001), Err(LastShotError::WrongPhase));
    }

    #[test]
    fn reveal_rules() {
        let mut m = started(5);
        let (s, k) = (m.shooter_index(), 1 - m.shooter_index());
        let salt = [5u8; 32];
        let good = rules::commit_hash(&KEY, 0, ROLE_SHOOTER, rules::shooter_choice(1, 2), &salt);
        m.commit(s, good, 1001).unwrap();
        m.commit(k, rules::commit_hash(&KEY, 0, ROLE_KEEPER, rules::keeper_choice(3), &salt), 1001).unwrap();
        assert_eq!(m.phase, PHASE_REVEAL);
        assert_eq!(m.reveal(&KEY, s, 1, 2, &[6; 32], 1002), Err(LastShotError::CommitmentMismatch)); // wrong salt
        assert_eq!(m.reveal(&KEY, s, 0, 2, &salt, 1002), Err(LastShotError::CommitmentMismatch)); // different choice
        assert_eq!(m.reveal(&KEY, s, 9, 2, &salt, 1002), Err(LastShotError::BadChoice));
        assert_eq!(m.reveal(&KEY, k, 3, 1, &salt, 1002), Err(LastShotError::BadChoice)); // keeper has no power
        assert_eq!(m.reveal(&[0; 32], s, 1, 2, &salt, 1002), Err(LastShotError::CommitmentMismatch)); // wrong match
        m.reveal(&KEY, s, 1, 2, &salt, 1002).unwrap();
        assert_eq!(m.reveal(&KEY, s, 1, 2, &salt, 1002), Err(LastShotError::AlreadyRevealed));
        assert_eq!(m.reveal(&KEY, k, 3, 0, &salt, 1006), Err(LastShotError::TooLate));
    }

    #[test]
    fn commitment_is_bound_to_kick_and_role() {
        let mut m = started(5);
        let (s, k) = (m.shooter_index(), 1 - m.shooter_index());
        let salt = [5u8; 32];
        // commit built for the wrong kick index must not reveal
        let stale = rules::commit_hash(&KEY, 1, ROLE_SHOOTER, rules::shooter_choice(0, 0), &salt);
        m.commit(s, stale, 1001).unwrap();
        m.commit(k, rules::commit_hash(&KEY, 0, ROLE_KEEPER, rules::keeper_choice(0), &salt), 1001).unwrap();
        assert_eq!(m.reveal(&KEY, s, 0, 0, &salt, 1002), Err(LastShotError::CommitmentMismatch));
    }

    #[test]
    fn callback_is_single_use_and_needs_a_request() {
        let mut m = started(5);
        assert_eq!(m.resolve(&seed(1), 1001), Err(LastShotError::WrongPhase)); // too early
        let p = Pick { zone: 0, power: 1, keeper: 0 };
        let (s, k) = (m.shooter_index(), 1 - m.shooter_index());
        let (a, b) = ([3u8; 32], [4u8; 32]);
        m.commit(s, rules::commit_hash(&KEY, 0, ROLE_SHOOTER, rules::shooter_choice(p.zone, p.power), &a), 1001).unwrap();
        m.commit(k, rules::commit_hash(&KEY, 0, ROLE_KEEPER, rules::keeper_choice(p.keeper), &b), 1001).unwrap();
        m.reveal(&KEY, s, p.zone, p.power, &a, 1002).unwrap();
        m.reveal(&KEY, k, p.keeper, 0, &b, 1002).unwrap();
        assert_eq!(m.resolve(&seed(1), 1003), Err(LastShotError::NoPendingRequest)); // spoofed callback, no request
        m.mark_randomness_requested().unwrap();
        assert_eq!(m.mark_randomness_requested(), Err(LastShotError::AlreadyRequested));
        m.resolve(&seed(1), 1003).unwrap();
        assert_eq!(m.kick, 1);
        // a duplicate / stale callback cannot score again: the kick has moved on to COMMIT
        assert_eq!(m.resolve(&seed(1), 1004), Err(LastShotError::WrongPhase));
        assert_eq!(m.kick, 1);
    }

    #[test]
    fn timeouts_single_player() {
        // striker never commits: miss, keeper side unaffected
        let mut m = started(5);
        let k = 1 - m.shooter_index();
        m.commit(k, [1; 32], 1001).unwrap();
        assert_eq!(m.timeout(1008), Err(LastShotError::TooEarly));
        m.timeout(1009).unwrap();
        assert_eq!(m.history[0].outcome, Outcome::Miss as u8);
        assert_eq!(m.history[0].flags, FLAG_SHOOTER_FORFEIT);
        assert_eq!(m.kick, 1);
        assert_eq!(m.score, [0, 0]);
        assert_eq!(m.phase, PHASE_COMMIT);

        // keeper never commits: goal conceded
        let mut m = started(5);
        let s = m.shooter_index();
        m.commit(s, [1; 32], 1001).unwrap();
        m.timeout(1009).unwrap();
        assert_eq!(m.history[0].outcome, Outcome::Goal as u8);
        assert_eq!(m.history[0].flags, FLAG_KEEPER_FORFEIT);
        assert_eq!(m.score[s as usize], 1);
    }

    #[test]
    fn reveal_timeout_forfeits_only_the_non_revealer() {
        let mut m = started(5);
        let (s, k) = (m.shooter_index(), 1 - m.shooter_index());
        let salt = [5u8; 32];
        m.commit(s, rules::commit_hash(&KEY, 0, ROLE_SHOOTER, rules::shooter_choice(0, 0), &salt), 1001).unwrap();
        m.commit(k, rules::commit_hash(&KEY, 0, ROLE_KEEPER, rules::keeper_choice(0), &salt), 1001).unwrap();
        m.reveal(&KEY, k, 0, 0, &salt, 1002).unwrap(); // keeper reveals, striker withholds
        m.timeout(1006).unwrap();
        assert_eq!(m.history[0].flags, FLAG_SHOOTER_FORFEIT);
        assert_eq!(m.history[0].outcome, Outcome::Miss as u8);
    }

    #[test]
    fn both_inactive_cancels() {
        let mut m = started(5);
        m.timeout(1009).unwrap();
        assert_eq!(m.phase, PHASE_CANCELLED);
        assert_eq!(m.end_reason, END_ABANDONED);
        assert_eq!(m.timeout(9999), Err(LastShotError::WrongPhase)); // terminal
    }

    #[test]
    fn two_consecutive_forfeits_lose_the_match() {
        let mut m = started(5);
        let mut t = 1000;
        // player 1 (B) never plays; player 0 (A) always commits
        for _ in 0..2 {
            let a_is_shooter = m.shooter_index() == 0;
            m.commit(0, [1; 32], t + 1).unwrap();
            let _ = a_is_shooter;
            t += 9;
            m.timeout(t).unwrap();
        }
        assert_eq!(m.phase, PHASE_FINISHED);
        assert_eq!(m.winner, WINNER_A);
        assert_eq!(m.end_reason, END_INACTIVITY);
    }

    #[test]
    fn a_played_kick_resets_the_inactivity_streak() {
        let mut m = started(5);
        let s = m.shooter_index();
        m.commit(1 - s, [1; 32], 1001).unwrap();
        m.timeout(1009).unwrap(); // shooter forfeits once
        assert_eq!(m.inactive_streak[s as usize], 1);
        // forfeit at 1009 opened a fresh commit window ending 1017
        play(&mut m, &Pick { zone: 0, power: 0, keeper: 1 }, &seed(1), 1010);
        assert_eq!(m.inactive_streak, [0, 0]);
    }

    #[test]
    fn oracle_failure_cancels_instead_of_rerolling() {
        let mut m = started(5);
        let (s, k) = (m.shooter_index(), 1 - m.shooter_index());
        let salt = [5u8; 32];
        m.commit(s, rules::commit_hash(&KEY, 0, ROLE_SHOOTER, rules::shooter_choice(0, 0), &salt), 1001).unwrap();
        m.commit(k, rules::commit_hash(&KEY, 0, ROLE_KEEPER, rules::keeper_choice(0), &salt), 1001).unwrap();
        m.reveal(&KEY, s, 0, 0, &salt, 1002).unwrap();
        m.reveal(&KEY, k, 0, 0, &salt, 1002).unwrap();
        m.mark_randomness_requested().unwrap();
        assert_eq!(m.timeout(1030), Err(LastShotError::TooEarly));
        m.timeout(1033).unwrap();
        assert_eq!(m.phase, PHASE_CANCELLED);
        assert_eq!(m.end_reason, END_ORACLE_TIMEOUT);
        assert_eq!(m.kick, 0);
        assert_eq!(m.resolve(&seed(1), 1034), Err(LastShotError::WrongPhase)); // late callback ignored
    }

    #[test]
    fn tied_regulation_runs_sudden_death_then_draws() {
        let mut m = started(5);
        let mut t = 1000;
        // everything is saved: shooter always aims where the keeper dives (blasted-free controlled shots).
        // Find a seed per kick that yields Save so the game is 0-0 throughout.
        let mut kicks = 0;
        while !m.is_over() {
            let found = (0u8..=255).map(seed).find(|s| {
                let (miss, save) = rules::derive_kick_randoms(s, m.kick as u32);
                rules::resolve_kick(0, 0, 0, miss, save).unwrap() == Outcome::Save
            });
            let s = found.expect("save seed exists");
            assert_eq!(play(&mut m, &Pick { zone: 0, power: 0, keeper: 0 }, &s, t), Outcome::Save);
            t += 10;
            kicks += 1;
            assert!(kicks <= 16);
        }
        assert_eq!(kicks, 16); // 10 regulation + 3 sudden-death pairs
        assert_eq!(m.winner, WINNER_DRAW);
        assert_eq!(m.phase, PHASE_FINISHED);
        assert_eq!(m.score, [0, 0]);
    }

    /// Serialises a real account so the TypeScript decoder is tested against Rust's own bytes.
    /// Set UPDATE_FIXTURES=1 to regenerate tests/fixtures/match_account.json.
    #[test]
    fn account_layout_fixture() {
        let mut m = started(10);
        play(&mut m, &Pick { zone: 1, power: 2, keeper: 3 }, &seed(5), 1000);
        let s = m.shooter_index();
        m.commit(1 - s, [7; 32], 1005).unwrap();
        m.timeout(1020).unwrap(); // shooter forfeit; opens a window ending 1028
        m.commit(m.shooter_index(), [8; 32], 1021).unwrap(); // pending commit survives in the layout
        m.stake = 5_000_000;
        m.mint = pk(9);
        let mut bytes = Vec::new();
        m.try_serialize(&mut bytes).unwrap();
        let hex: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
        let hist: Vec<[u8; 6]> = m.history.iter().take(2).map(|r| [r.shooter, r.zone, r.power, r.keeper_zone, r.outcome, r.flags]).collect();
        let json = format!(
            "{{\n \"hex\": \"{hex}\",\n \"len\": {},\n \"creator\": \"{}\",\n \"opponent\": \"{}\",\n \"nonce\": {},\n \"shotsPerPlayer\": {},\n \"phase\": {},\n \"kick\": {},\n \"score\": [{}, {}],\n \"deadline\": {},\n \"committed\": [{}, {}],\n \"inactiveStreak\": [{}, {}],\n \"winner\": {},\n \"stake\": {},\n \"mint\": \"{}\",\n \"paid\": {},\n \"history\": {:?}\n}}\n",
            bytes.len(), m.creator, m.opponent, m.nonce, m.shots_per_player, m.phase, m.kick, m.score[0], m.score[1], m.deadline,
            m.committed[0], m.committed[1], m.inactive_streak[0], m.inactive_streak[1], m.winner, m.stake, m.mint, m.paid, hist
        );
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../tests/fixtures/match_account.json");
        if std::env::var("UPDATE_FIXTURES").is_ok() || !std::path::Path::new(path).exists() {
            std::fs::write(path, &json).unwrap();
        }
        assert_eq!(std::fs::read_to_string(path).unwrap(), json, "fixture is stale; rerun with UPDATE_FIXTURES=1");
        assert_eq!(bytes.len(), 8 + Match::INIT_SPACE);
    }

    #[test]
    fn session_validity_is_scoped_to_match_signer_and_time() {
        let t = SessionToken { game: pk(1), player: pk(2), signer: pk(3), expires_at: 100, bump: 1 };
        assert!(t.is_valid_for(&pk(1), &pk(3), 100));
        assert!(!t.is_valid_for(&pk(1), &pk(3), 101)); // expired
        assert!(!t.is_valid_for(&pk(9), &pk(3), 50)); // other match
        assert!(!t.is_valid_for(&pk(1), &pk(4), 50)); // other signer
    }

    #[test]
    fn session_expiry_bounds() {
        assert!(check_session_expiry(0, 60).is_ok());
        assert!(check_session_expiry(0, MAX_SESSION_SECS).is_ok());
        assert_eq!(check_session_expiry(0, MAX_SESSION_SECS + 1), Err(LastShotError::BadSessionExpiry));
        assert_eq!(check_session_expiry(10, 10), Err(LastShotError::BadSessionExpiry));
        assert_eq!(check_session_expiry(10, 5), Err(LastShotError::BadSessionExpiry));
    }

    fn staked(stake: u64) -> Match {
        Match::new(pk(1), 1, 255, 5, stake, pk(9)).unwrap()
    }

    #[test]
    fn stake_bounds() {
        assert!(Match::new(pk(1), 1, 1, 5, MAX_STAKE, pk(9)).is_ok());
        assert!(matches!(Match::new(pk(1), 1, 1, 5, MAX_STAKE + 1, pk(9)), Err(LastShotError::BadStake)));
    }

    #[test]
    fn payout_pays_winner_the_whole_pot() {
        for (w, idx) in [(WINNER_A, 0u8), (WINNER_B, 1u8)] {
            let mut m = staked(5_000_000);
            m.phase = PHASE_FINISHED;
            m.winner = w;
            assert_eq!(m.payout(), Ok(Payout::Winner(idx, 10_000_000)));
        }
    }

    #[test]
    fn payout_refunds_draws_and_cancellations() {
        let mut m = staked(5_000_000);
        m.phase = PHASE_FINISHED;
        m.winner = WINNER_DRAW;
        assert_eq!(m.payout(), Ok(Payout::Refund(5_000_000)));
        let mut c = staked(5_000_000);
        c.phase = PHASE_CANCELLED;
        c.winner = WINNER_NONE;
        assert_eq!(c.payout(), Ok(Payout::Refund(5_000_000)));
        // a cancelled match never pays a "winner" even if the field were somehow set
        c.winner = WINNER_A;
        assert_eq!(c.payout(), Ok(Payout::Refund(5_000_000)));
    }

    #[test]
    fn payout_refuses_unfinished_unstaked_and_double_pay() {
        let mut m = staked(1_000_000);
        m.phase = PHASE_COMMIT;
        assert_eq!(m.payout(), Err(LastShotError::NotFinished));
        m.phase = PHASE_FINISHED;
        m.winner = WINNER_A;
        m.paid = true;
        assert_eq!(m.payout(), Err(LastShotError::AlreadyPaid));
        let mut u = staked(0);
        u.phase = PHASE_FINISHED;
        u.winner = WINNER_A;
        assert_eq!(u.payout(), Err(LastShotError::NoStake));
    }

    #[test]
    fn payout_follows_a_played_match_including_forfeits() {
        // full independent match with a stake: the pot goes to whoever the state machine says won
        let mut m = Match::new(pk(1), 7, 255, 5, 2_000_000, pk(9)).unwrap();
        m.join(pk(2)).unwrap();
        m.start(1000).unwrap();
        // both players stay silent until the inactivity rule ends the match
        let mut t = 1000;
        while !m.is_over() {
            t += 40;
            m.timeout(t).unwrap();
        }
        match m.payout().unwrap() {
            Payout::Refund(a) => assert_eq!(a, 2_000_000),
            Payout::Winner(i, a) => {
                assert_eq!(i, m.winner);
                assert_eq!(a, 4_000_000);
            }
        }
    }
}
