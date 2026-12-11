use anchor_lang::prelude::*;

#[error_code]
pub enum TugError {
    #[msg("Only the keeper can do this")]
    NotKeeper,
    #[msg("Only the buffer's submitter can close it")]
    NotSubmitter,
    #[msg("Claim blob is malformed")]
    BadClaim,
    #[msg("Claim is for a different request")]
    ParamsMismatch,
    #[msg("Signature can't be recovered")]
    BadSignature,
    #[msg("Signature has a high s value")]
    HighS,
    #[msg("Signer is not a known attestor")]
    UnknownAttestor,
    #[msg("Proof timestamp is outside the snapshot window")]
    OutsideWindow,
    #[msg("Submission is outside the snapshot window")]
    SubmissionOutsideWindow,
    #[msg("An equal or earlier snapshot already exists")]
    NotEarlier,
    #[msg("Claim context has an unexpected layout")]
    BadContext,
    #[msg("A price is missing, zero or out of range")]
    BadPrice,
    #[msg("A coin is unknown or repeated")]
    UnexpectedCoin,
    #[msg("Snapshot kind must be open (0) or close (1)")]
    BadKind,
    #[msg("Buffer write is out of order or too long")]
    BadBufferWrite,
    #[msg("Market is not in the right state")]
    BadState,
    #[msg("Only the upgrade authority can initialize")]
    NotUpgradeAuthority,
    #[msg("Only the admin can do this")]
    NotAdmin,
    #[msg("A config value is out of range")]
    BadConfig,
    #[msg("New markets and entries are paused")]
    Paused,
    #[msg("Baskets need 10 coins each, with weights that sum to 10,000 and none above 2,500")]
    BadBasket,
    #[msg("Market times are invalid")]
    BadSchedule,
    #[msg("Entries for this market are closed")]
    EntriesClosed,
    #[msg("Side must be A (0) or B (1)")]
    BadSide,
    #[msg("You already hold the other side")]
    WrongSide,
    #[msg("Stake is below the minimum or above the maximum")]
    BadStake,
    #[msg("A close snapshot needs an open snapshot first")]
    NoOpenSnapshot,
    #[msg("Too early for this")]
    TooEarly,
    #[msg("A snapshot is missing")]
    MissingSnapshot,
    #[msg("This market has already settled")]
    AlreadySettled,
    #[msg("This position has already been paid")]
    AlreadyClaimed,
    #[msg("This position didn't win")]
    NotWinner,
    #[msg("Arithmetic overflow")]
    Overflow,
}
