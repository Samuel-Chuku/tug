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
}
