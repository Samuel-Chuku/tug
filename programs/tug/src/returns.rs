//! Basket returns (design doc §4.4). Fixed point, 18 decimals.
use crate::errors::TugError;

pub const ONE: u128 = 1_000_000_000_000_000_000;
/// One basis point. Baskets closer than this are a tie.
pub const ONE_BP: u128 = ONE / 10_000;

/// floor(close * 1e18 / open). Prices are below 1e30, so a remainder times 1e8 fits in u128.
fn ratio_e18(open: u128, close: u128) -> Option<u128> {
    let mut out = close.checked_div(open)?;
    let mut rem = close % open;
    for step in [100_000_000u128, 100_000_000, 100] {
        let n = rem.checked_mul(step)?;
        let d = n / open;
        rem = n - d * open;
        out = out.checked_mul(step)?.checked_add(d)?;
    }
    Some(out)
}

/// R = sum(w * close / open) - 1, with weights in basis points.
pub fn basket_return(weights: &[u16], open: &[u128], close: &[u128]) -> core::result::Result<i128, TugError> {
    let mut sum = 0u128;
    for ((w, o), c) in weights.iter().zip(open).zip(close) {
        let part = ratio_e18(*o, *c).and_then(|r| r.checked_mul(*w as u128));
        sum = part.and_then(|p| sum.checked_add(p)).ok_or(TugError::Overflow)?;
    }
    // sum / 10,000 is far below i128::MAX, so the cast is safe.
    Ok((sum / 10_000) as i128 - ONE as i128)
}
