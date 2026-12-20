//! Deterministic rules. The TypeScript reference lives in `packages/game-rules`;
//! `tests/fixtures/vectors.json` is generated from it and asserted here, so the
//! two implementations cannot drift apart silently.

use sha2::{Digest, Sha256};

pub const BPS: u32 = 10_000;
pub const RULESET_VERSION: u8 = 1;
pub const MAX_TIEBREAK_PAIRS: u8 = 3;
/// Most kicks a match can ever contain: 2 * 10 regulation + 2 * 3 tiebreak.
pub const MAX_KICKS: usize = 26;

/// Zone order matches the TS `ZONES` array: TL, TR, BL, BR, C.
pub const ZONE_COUNT: u8 = 5;
pub const POWER_COUNT: u8 = 3;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
#[repr(u8)]
pub enum Outcome {
    Goal = 0,
    Save = 1,
    Miss = 2,
}

#[derive(Clone, Copy, Debug)]
pub struct PowerOdds {
    pub miss_bps: u32,
    pub save_bps: u32,
}

/// Ruleset v1, indexed by power: controlled, driven, blasted.
pub const POWERS_V1: [PowerOdds; POWER_COUNT as usize] = [
    PowerOdds { miss_bps: 200, save_bps: 8500 },
    PowerOdds { miss_bps: 800, save_bps: 7000 },
    PowerOdds { miss_bps: 1800, save_bps: 5000 },
];

#[derive(Debug, PartialEq, Eq)]
pub enum RulesError {
    BadZone,
    BadPower,
    BadRoll,
}

/// Miss first, then exact-zone save, otherwise goal.
pub fn resolve_kick(zone: u8, power: u8, keeper_zone: u8, miss_roll: u32, save_roll: u32) -> Result<Outcome, RulesError> {
    if zone >= ZONE_COUNT || keeper_zone >= ZONE_COUNT {
        return Err(RulesError::BadZone);
    }
    if power >= POWER_COUNT {
        return Err(RulesError::BadPower);
    }
    if miss_roll >= BPS || save_roll >= BPS {
        return Err(RulesError::BadRoll);
    }
    let p = POWERS_V1[power as usize];
    if miss_roll < p.miss_bps {
        return Ok(Outcome::Miss);
    }
    if keeper_zone == zone && save_roll < p.save_bps {
        return Ok(Outcome::Save);
    }
    Ok(Outcome::Goal)
}

const RANDOM_DOMAIN: &[u8] = b"last-shot/v1/kick-randomness";
/// Largest multiple of BPS that fits in 2^32. Words at or above it are rejected (no modulo bias).
const LIMIT: u64 = (1u64 << 32) / BPS as u64 * BPS as u64;

fn uniform_bps(seed: &[u8; 32], kick: u32, label: &[u8]) -> u32 {
    let mut counter: u32 = 0;
    loop {
        let mut h = Sha256::new();
        h.update(RANDOM_DOMAIN);
        h.update(seed);
        h.update(kick.to_le_bytes());
        h.update(label);
        h.update(counter.to_le_bytes());
        let digest = h.finalize();
        for w in digest.chunks_exact(4) {
            let word = u32::from_le_bytes([w[0], w[1], w[2], w[3]]) as u64;
            if word < LIMIT {
                return (word % BPS as u64) as u32;
            }
        }
        counter += 1;
    }
}

/// (miss_roll, save_roll) for a kick, from 32 bytes of verified randomness.
pub fn derive_kick_randoms(seed: &[u8; 32], kick: u32) -> (u32, u32) {
    (uniform_bps(seed, kick, b"miss"), uniform_bps(seed, kick, b"save"))
}

pub const ROLE_SHOOTER: u8 = 0;
pub const ROLE_KEEPER: u8 = 1;
const COMMIT_DOMAIN: &[u8] = b"last-shot/v1/commit";

/// `choice` is the fixed 2-byte encoding: shooter [zone, power], keeper [zone, 0].
pub fn commit_hash(match_key: &[u8; 32], kick: u32, role: u8, choice: [u8; 2], salt: &[u8; 32]) -> [u8; 32] {
    let mut h = Sha256::new();
    h.update(COMMIT_DOMAIN);
    h.update(match_key);
    h.update(kick.to_le_bytes());
    h.update([role]);
    h.update(choice);
    h.update(salt);
    h.finalize().into()
}

/// Caller seed for the one VRF request of a kick. Bound to match and kick so requests cannot collide.
pub fn vrf_caller_seed(match_key: &[u8; 32], kick: u8) -> [u8; 32] {
    let mut h = Sha256::new();
    h.update(b"last-shot/v1/vrf-seed");
    h.update(match_key);
    h.update([kick]);
    h.finalize().into()
}

pub fn shooter_choice(zone: u8, power: u8) -> [u8; 2] {
    [zone, power]
}
pub fn keeper_choice(zone: u8) -> [u8; 2] {
    [zone, 0]
}

/// Player index: 0 = A (creator), 1 = B (opponent).
/// Pair p has both players shooting once; the first shooter alternates per pair.
pub fn shooter_for(kick: u32) -> u8 {
    let pair = kick / 2;
    let first = (pair % 2) as u8;
    if kick % 2 == 0 {
        first
    } else {
        1 - first
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum MatchStatus {
    InProgress,
    Finished { winner: Option<u8> }, // None = draw
}

/// `shots_per_player` is 5 or 10. Regulation is always played in full, then paired sudden death.
pub fn match_status(shots_per_player: u8, kicks_played: u32, score: [u8; 2]) -> MatchStatus {
    let regulation = shots_per_player as u32 * 2;
    if kicks_played < regulation {
        return MatchStatus::InProgress;
    }
    let tie_kicks = kicks_played - regulation;
    let pair_complete = tie_kicks % 2 == 0;
    if pair_complete && score[0] != score[1] {
        return MatchStatus::Finished { winner: Some(if score[0] > score[1] { 0 } else { 1 }) };
    }
    if pair_complete && tie_kicks / 2 >= MAX_TIEBREAK_PAIRS as u32 {
        return MatchStatus::Finished { winner: None };
    }
    MatchStatus::InProgress
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde::Deserialize;

    #[derive(Deserialize)]
    struct Randoms { seed: String, kick: u32, #[serde(rename = "missRoll")] miss: u32, #[serde(rename = "saveRoll")] save: u32 }
    #[derive(Deserialize)]
    struct Res { zone: u8, power: u8, keeper: u8, #[serde(rename = "missRoll")] miss: u32, #[serde(rename = "saveRoll")] save: u32, outcome: u8 }
    #[derive(Deserialize)]
    struct Commit { #[serde(rename = "match")] m: String, salt: String, kick: u32, role: u8, zone: u8, power: u8, hash: String }
    #[derive(Deserialize)]
    struct Slot { index: u32, shooter: u8 }
    #[derive(Deserialize)]
    struct Vectors { ruleset: u8, randoms: Vec<Randoms>, resolve: Vec<Res>, commitments: Vec<Commit>, slots: Vec<Slot> }

    fn vectors() -> Vectors {
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../tests/fixtures/vectors.json");
        serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
    }
    fn unhex<const N: usize>(s: &str) -> [u8; N] {
        let mut out = [0u8; N];
        for i in 0..N {
            out[i] = u8::from_str_radix(&s[i * 2..i * 2 + 2], 16).unwrap();
        }
        out
    }
    fn hex(b: &[u8]) -> String {
        b.iter().map(|x| format!("{x:02x}")).collect()
    }

    #[test]
    fn ruleset_version_matches_fixtures() {
        assert_eq!(vectors().ruleset, RULESET_VERSION);
    }

    #[test]
    fn randomness_matches_typescript() {
        let v = vectors();
        assert!(v.randoms.len() >= 78);
        for r in v.randoms {
            let (m, s) = derive_kick_randoms(&unhex::<32>(&r.seed), r.kick);
            assert_eq!((m, s), (r.miss, r.save), "seed {} kick {}", r.seed, r.kick);
        }
    }

    #[test]
    fn resolver_matches_typescript() {
        let v = vectors();
        assert_eq!(v.resolve.len(), 3 * 5 * 5 * 5);
        for r in v.resolve {
            let o = resolve_kick(r.zone, r.power, r.keeper, r.miss, r.save).unwrap();
            assert_eq!(o as u8, r.outcome, "{} {} {} {} {}", r.zone, r.power, r.keeper, r.miss, r.save);
        }
    }

    #[test]
    fn commitments_match_typescript() {
        for c in vectors().commitments {
            let choice = if c.role == ROLE_SHOOTER { shooter_choice(c.zone, c.power) } else { keeper_choice(c.zone) };
            let h = commit_hash(&unhex::<32>(&c.m), c.kick, c.role, choice, &unhex::<32>(&c.salt));
            assert_eq!(hex(&h), c.hash);
        }
    }

    #[test]
    fn slots_match_typescript() {
        for s in vectors().slots {
            assert_eq!(shooter_for(s.index), s.shooter, "kick {}", s.index);
        }
    }

    #[test]
    fn vrf_seed_is_bound_to_match_and_kick() {
        let a = vrf_caller_seed(&[1; 32], 0);
        assert_ne!(a, vrf_caller_seed(&[1; 32], 1));
        assert_ne!(a, vrf_caller_seed(&[2; 32], 0));
        assert_eq!(a, vrf_caller_seed(&[1; 32], 0));
    }

    #[test]
    fn resolver_rejects_bad_input() {
        assert_eq!(resolve_kick(5, 0, 0, 0, 0), Err(RulesError::BadZone));
        assert_eq!(resolve_kick(0, 3, 0, 0, 0), Err(RulesError::BadPower));
        assert_eq!(resolve_kick(0, 0, 0, BPS, 0), Err(RulesError::BadRoll));
    }

    #[test]
    fn status_mirrors_ts_state_machine() {
        assert_eq!(match_status(5, 9, [5, 0]), MatchStatus::InProgress); // never early
        assert_eq!(match_status(5, 10, [5, 0]), MatchStatus::Finished { winner: Some(0) });
        assert_eq!(match_status(5, 10, [3, 3]), MatchStatus::InProgress);
        assert_eq!(match_status(5, 11, [4, 3]), MatchStatus::InProgress); // mid-pair
        assert_eq!(match_status(5, 12, [4, 3]), MatchStatus::Finished { winner: Some(0) });
        assert_eq!(match_status(5, 16, [3, 3]), MatchStatus::Finished { winner: None }); // draw
    }
}
