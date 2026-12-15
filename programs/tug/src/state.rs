use anchor_lang::prelude::*;

pub const MAX_ATTESTORS: usize = 8;
pub const MAX_BUFFER: usize = 3072;
pub const KIND_OPEN: u8 = 0;
pub const KIND_CLOSE: u8 = 1;
pub const STATE_OPEN: u8 = 0;
pub const STATE_SETTLED: u8 = 1;
pub const STATE_VOIDED: u8 = 2;
pub const STATE_CLOSED: u8 = 3;
pub const SIDE_A: u8 = 0;
pub const SIDE_B: u8 = 1;
/// `Market.winner` until a market settles.
pub const NO_WINNER: u8 = 255;
pub const MARKET_S: i64 = 21_600;
pub const SHORT_MARKET_S: i64 = 3_600;
/// Quick tugs (design doc §4.5): 5 minutes, only while `allow_short`.
pub const QUICK_MARKET_S: i64 = 300;
/// A quick market's proof window and stale-void grace never exceed these.
pub const QUICK_TOLERANCE_S: i64 = 240;
pub const QUICK_GRACE_S: i64 = 900;
/// Upper bound for `tolerance_s`. Below the shortest market, so the open window
/// is always over before the close window starts.
pub const MAX_TOLERANCE_S: u32 = 1_800;
pub const MAX_FEE_BPS: u16 = 500;
pub const SWEEP_AFTER_S: i64 = 30 * 86_400;

#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    pub keeper: Pubkey,
    pub treasury: Pubkey,
    pub usdc_mint: Pubkey,
    pub attestor_count: u8,
    pub attestors: [[u8; 20]; MAX_ATTESTORS],
    pub fee_bps: u16,
    pub snapshot_reward: u64,
    /// Snapshot window length, in seconds.
    pub tolerance_s: u32,
    pub void_grace_s: u32,
    pub min_stake: u64,
    pub max_stake: u64,
    pub allow_short: bool,
    pub paused: bool,
    pub verification_mode: u8,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, InitSpace)]
pub struct Side {
    pub label: [u8; 24],
    pub ids: [[u8; 40]; 10],
    pub id_lens: [u8; 10],
    pub weights: [u16; 10],
}

impl Market {
    pub fn is_quick(&self) -> bool {
        self.end_ts - self.lock_ts == QUICK_MARKET_S
    }
    /// The proof window for this market: the config's, capped for quick markets.
    pub fn tolerance(&self, c: &Config) -> i64 {
        let t = c.tolerance_s as i64;
        if self.is_quick() { t.min(QUICK_TOLERANCE_S) } else { t }
    }
    /// How long a missing snapshot waits before the market can be voided.
    pub fn grace(&self, c: &Config) -> i64 {
        let g = c.void_grace_s as i64;
        if self.is_quick() { g.min(QUICK_GRACE_S) } else { g }
    }
}

impl Side {
    pub fn id(&self, i: usize) -> &[u8] {
        &self.ids[i][..(self.id_lens[i] as usize).min(40)]
    }
}

/// `ts == 0` means no snapshot yet.
#[account]
#[derive(InitSpace)]
pub struct Market {
    pub id: u64,
    pub state: u8,
    pub lock_ts: i64,
    pub end_ts: i64,
    pub side_a: Side,
    pub side_b: Side,
    pub params_hash: [u8; 32],
    pub open_ts: i64,
    pub open_prices: [u128; 20],
    pub open_submitter: Pubkey,
    pub close_ts: i64,
    pub close_submitter: Pubkey,
    pub pool_a: u64,
    pub pool_b: u64,
    pub fee_paid: u64,
    pub winner: u8,
    pub r_a: i128,
    pub r_b: i128,
    pub positions_a: u32,
    pub positions_b: u32,
    /// Payouts or refunds still owed. Set when the market settles or voids.
    pub claims_left: u32,
    pub bump: u8,
    pub vault_bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Position {
    pub owner: Pubkey,
    pub side: u8,
    pub amount: u64,
    pub claimed: bool,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct SnapshotBuffer {
    pub market: Pubkey,
    pub submitter: Pubkey,
    pub kind: u8,
    pub total_len: u16,
    pub bump: u8,
    #[max_len(MAX_BUFFER)]
    pub data: Vec<u8>,
}
