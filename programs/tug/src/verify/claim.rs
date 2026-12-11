//! Reclaim claim verification (design doc §5.4, steps 1-6).
use crate::errors::TugError;
use solana_keccak_hasher::hashv;
use solana_secp256k1_recover::secp256k1_recover;

type Res<T> = core::result::Result<T, TugError>;

/// secp256k1 n/2, big-endian. A signature with s above this is malleable.
const HALF_N: [u8; 32] = [
    0x7f, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
    0x5d, 0x57, 0x6e, 0x73, 0x57, 0xa4, 0x50, 0x1d, 0xdf, 0xe9, 0x2f, 0x46, 0x68, 0x1b, 0x20, 0xa0,
];

/// Borrowed view of the Borsh-encoded `ClaimBlob` in the buffer. No copies.
pub struct Claim<'a> {
    pub provider: &'a [u8],
    pub parameters: &'a [u8],
    pub context: &'a [u8],
    pub owner: &'a [u8],
    pub timestamp_s: u32,
    pub epoch: u32,
    pub signature: &'a [u8],
}

fn take<'a>(d: &mut &'a [u8], n: usize) -> Res<&'a [u8]> {
    if d.len() < n {
        return Err(TugError::BadClaim);
    }
    let (a, b) = d.split_at(n);
    *d = b;
    Ok(a)
}

fn take_u32(d: &mut &[u8]) -> Res<u32> {
    let b = take(d, 4)?;
    Ok(u32::from_le_bytes([b[0], b[1], b[2], b[3]]))
}

fn take_str<'a>(d: &mut &'a [u8]) -> Res<&'a [u8]> {
    let n = take_u32(d)? as usize;
    take(d, n)
}

impl<'a> Claim<'a> {
    pub fn parse(mut d: &'a [u8]) -> Res<Self> {
        let c = Claim {
            provider: take_str(&mut d)?,
            parameters: take_str(&mut d)?,
            context: take_str(&mut d)?,
            owner: take_str(&mut d)?,
            timestamp_s: take_u32(&mut d)?,
            epoch: take_u32(&mut d)?,
            signature: take(&mut d, 65)?,
        };
        if !d.is_empty() || c.provider != b"http" || c.owner.len() != 42 {
            return Err(TugError::BadClaim);
        }
        Ok(c)
    }

    pub fn params_hash(&self) -> [u8; 32] {
        hashv(&[self.parameters]).to_bytes()
    }

    /// The EIP-191 digest the attestor signed.
    pub fn digest(&self) -> [u8; 32] {
        let id = hashv(&[self.provider, b"\n", self.parameters, b"\n", self.context]).to_bytes();
        let mut hex = [0u8; 66];
        hex[..2].copy_from_slice(b"0x");
        for (i, b) in id.iter().enumerate() {
            hex[2 + i * 2] = b"0123456789abcdef"[(b >> 4) as usize];
            hex[3 + i * 2] = b"0123456789abcdef"[(b & 15) as usize];
        }
        let ts = self.timestamp_s.to_string();
        let epoch = self.epoch.to_string();
        let len = (hex.len() + self.owner.len() + ts.len() + epoch.len() + 3).to_string();
        hashv(&[
            b"\x19Ethereum Signed Message:\n",
            len.as_bytes(),
            &hex,
            b"\n",
            self.owner,
            b"\n",
            ts.as_bytes(),
            b"\n",
            epoch.as_bytes(),
        ])
        .to_bytes()
    }

    /// Recovers the 20-byte address of whoever signed this claim.
    pub fn signer(&self) -> Res<[u8; 20]> {
        let (rs, v) = (&self.signature[..64], self.signature[64]);
        if rs[32..] > HALF_N[..] {
            return Err(TugError::HighS);
        }
        let rec = if v >= 27 { v - 27 } else { v };
        let pk = secp256k1_recover(&self.digest(), rec, rs).map_err(|_| TugError::BadSignature)?;
        let h = hashv(&[&pk.to_bytes()]).to_bytes();
        let mut out = [0u8; 20];
        out.copy_from_slice(&h[12..]);
        Ok(out)
    }
}
