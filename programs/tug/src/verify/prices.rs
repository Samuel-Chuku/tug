//! Strict context layout and single-pass price parsing (design doc §5.4, step 9).
use crate::errors::TugError;

type Res<T> = core::result::Result<T, TugError>;

pub const N: usize = 20;
/// Prices are u128 with 18 decimals; $1e12 is the ceiling.
pub const MAX_PRICE: u128 = 1_000_000_000_000 * 1_000_000_000_000_000_000;

struct Cur<'a>(&'a [u8]);

impl<'a> Cur<'a> {
    fn expect(&mut self, s: &[u8]) -> Res<()> {
        self.0 = self.0.strip_prefix(s).ok_or(TugError::BadContext)?;
        Ok(())
    }
    /// Takes bytes up to the first `end`.
    fn until(&mut self, end: u8) -> Res<&'a [u8]> {
        let i = self.0.iter().position(|b| *b == end).ok_or(TugError::BadContext)?;
        let (a, b) = self.0.split_at(i);
        self.0 = b;
        Ok(a)
    }
    /// A quoted value. Backslashes are refused, so it can't hide an escaped quote.
    fn plain(&mut self) -> Res<()> {
        if self.until(b'"')?.contains(&b'\\') {
            return Err(TugError::BadContext);
        }
        Ok(())
    }
}

/// Reads all 20 prices out of `extractedParameters.body`, in the order of `ids`.
/// Every other byte of the context must match the expected layout.
pub fn parse_context(context: &[u8], ids: &[&[u8]; N]) -> Res<[u128; N]> {
    let mut c = Cur(context);
    c.expect(b"{\"contextAddress\":\"")?;
    c.plain()?;
    c.expect(b"\",\"contextMessage\":\"")?;
    c.plain()?;
    c.expect(b"\",\"extractedParameters\":{\"body\":\"{")?;

    let mut out = [0u128; N];
    for i in 0..N {
        if i > 0 {
            c.expect(b",")?;
        }
        c.expect(b"\\\"")?;
        let id = c.until(b'\\')?;
        c.expect(b"\\\":{\\\"usd\\\":")?;
        let price = parse_price_e18(c.until(b'}')?).ok_or(TugError::BadPrice)?;
        c.expect(b"}")?;
        if price == 0 || price >= MAX_PRICE {
            return Err(TugError::BadPrice);
        }
        let k = ids.iter().position(|x| *x == id).ok_or(TugError::UnexpectedCoin)?;
        if out[k] != 0 {
            return Err(TugError::UnexpectedCoin);
        }
        out[k] = price;
    }

    c.expect(b"}\"},\"pcr0_k\":\"")?;
    c.plain()?;
    c.expect(b"\",\"pcr0_t\":\"")?;
    c.plain()?;
    c.expect(b"\",\"providerHash\":\"")?;
    c.plain()?;
    c.expect(b"\",\"tee_session_id\":\"")?;
    c.plain()?;
    c.expect(b"\"}")?;
    if !c.0.is_empty() {
        return Err(TugError::BadContext);
    }
    Ok(out)
}

/// Decimal or exponent notation to u128 with 18 decimals, rounded down. No allocation.
pub fn parse_price_e18(s: &[u8]) -> Option<u128> {
    let (mut v, mut shift): (u128, i32) = (0, 18);
    let (mut digits, mut dot, mut i) = (0usize, false, 0usize);
    while i < s.len() {
        match s[i] {
            b @ b'0'..=b'9' => {
                digits += 1;
                if v < 1_000_000_000_000_000_000_000_000_000_000_000_000 {
                    v = v * 10 + (b - b'0') as u128;
                    shift -= dot as i32;
                } else {
                    shift += !dot as i32; // beyond 36 significant digits: drop it
                }
            }
            b'.' if !dot => dot = true,
            b'e' | b'E' => break,
            _ => return None,
        }
        i += 1;
    }
    if digits == 0 || digits > 64 {
        return None;
    }
    if i < s.len() {
        let e = &s[i + 1..];
        let (neg, e) = match e.first()? {
            b'-' => (true, &e[1..]),
            b'+' => (false, &e[1..]),
            _ => (false, e),
        };
        if e.is_empty() || e.len() > 2 || !e.iter().all(u8::is_ascii_digit) {
            return None;
        }
        let n = e.iter().fold(0i32, |a, b| a * 10 + (b - b'0') as i32);
        shift += if neg { -n } else { n };
    }
    if v == 0 {
        return Some(0);
    }
    if shift >= 0 {
        v.checked_mul(10u128.checked_pow(shift as u32)?)
    } else {
        Some(10u128.checked_pow(shift.unsigned_abs()).map_or(0, |d| v / d))
    }
}
