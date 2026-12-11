use anchor_lang::prelude::*;

#[event]
pub struct SnapshotAccepted {
    pub market: Pubkey,
    pub kind: u8,
    pub ts: i64,
    pub attestor: [u8; 20],
    pub submitter: Pubkey,
}

#[event]
pub struct ConfigInitialized {
    pub admin: Pubkey,
    pub keeper: Pubkey,
}

#[event]
pub struct ConfigUpdated {
    pub admin: Pubkey,
}

#[event]
pub struct MarketCreated {
    pub market: Pubkey,
    pub id: u64,
    pub lock_ts: i64,
    pub end_ts: i64,
}

#[event]
pub struct Entered {
    pub market: Pubkey,
    pub owner: Pubkey,
    pub side: u8,
    pub amount: u64,
}

#[event]
pub struct Settled {
    pub market: Pubkey,
    pub winner: u8,
    pub r_a: i128,
    pub r_b: i128,
    pub total: u64,
    pub fee: u64,
}

#[event]
pub struct Voided {
    pub market: Pubkey,
    pub reason: VoidReason,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy)]
pub enum VoidReason {
    Tie,
    OneSided,
    MissingSnapshot,
}

#[event]
pub struct Claimed {
    pub market: Pubkey,
    pub owner: Pubkey,
    pub amount: u64,
}

#[event]
pub struct Refunded {
    pub market: Pubkey,
    pub owner: Pubkey,
    pub amount: u64,
}

#[event]
pub struct MarketClosed {
    pub market: Pubkey,
    pub swept: u64,
}
