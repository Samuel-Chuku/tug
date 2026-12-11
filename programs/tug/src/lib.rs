use anchor_lang::prelude::*;

pub mod errors;
pub mod state;
pub mod verify;

use errors::TugError;
use state::*;
use verify::{claim::Claim, prices::parse_context};

declare_id!("EcYCYhqys5VduAYcLXK1iD54GV3oeRk3bozEJzmj9g9S");

#[program]
pub mod tug {
    use super::*;

    pub fn init_buffer(ctx: Context<InitBuffer>, kind: u8, total_len: u16) -> Result<()> {
        require!(kind <= KIND_CLOSE, TugError::BadKind);
        require!(total_len as usize <= MAX_BUFFER, TugError::BadBufferWrite);
        let b = &mut ctx.accounts.buffer;
        b.market = ctx.accounts.market.key();
        b.submitter = ctx.accounts.keeper.key();
        b.kind = kind;
        b.total_len = total_len;
        b.bump = ctx.bumps.buffer;
        Ok(())
    }

    pub fn write_buffer(ctx: Context<WriteBuffer>, offset: u16, bytes: Vec<u8>) -> Result<()> {
        let b = &mut ctx.accounts.buffer;
        require!(
            offset as usize == b.data.len()
                && b.data.len() + bytes.len() <= b.total_len as usize,
            TugError::BadBufferWrite
        );
        b.data.extend_from_slice(&bytes);
        Ok(())
    }

    /// Clears a buffer whose proof was rejected, so a new one can be written.
    pub fn close_buffer(_ctx: Context<CloseBuffer>, _kind: u8) -> Result<()> {
        Ok(())
    }

    pub fn submit_snapshot(ctx: Context<SubmitSnapshot>, kind: u8) -> Result<()> {
        let (config, market) = (&ctx.accounts.config, &mut ctx.accounts.market);
        let buffer = &ctx.accounts.buffer;
        require!(market.state == STATE_OPEN, TugError::BadState);
        require!(buffer.data.len() == buffer.total_len as usize, TugError::BadClaim);

        let claim = Claim::parse(&buffer.data)?;
        require!(claim.params_hash() == market.params_hash, TugError::ParamsMismatch);

        let signer = claim.signer()?;
        let known = &config.attestors[..(config.attestor_count as usize).min(MAX_ATTESTORS)];
        require!(known.contains(&signer), TugError::UnknownAttestor);

        let start = if kind == KIND_OPEN { market.lock_ts } else { market.end_ts };
        let window = start..=start + config.tolerance_s as i64;
        let ts = claim.timestamp_s as i64;
        require!(window.contains(&ts), TugError::OutsideWindow);
        require!(
            window.contains(&Clock::get()?.unix_timestamp),
            TugError::SubmissionOutsideWindow
        );

        let current = if kind == KIND_OPEN { market.open_ts } else { market.close_ts };
        require!(current == 0 || ts < current, TugError::NotEarlier);

        let prices = {
            let ids: [&[u8]; 20] = core::array::from_fn(|i| {
                if i < 10 { market.side_a.id(i) } else { market.side_b.id(i - 10) }
            });
            parse_context(claim.context, &ids)?
        };

        if kind == KIND_OPEN {
            market.open_ts = ts;
            market.open_prices = prices;
            market.open_submitter = ctx.accounts.keeper.key();
        } else {
            market.close_ts = ts;
            market.close_submitter = ctx.accounts.keeper.key();
        }
        emit!(SnapshotAccepted {
            market: market.key(),
            kind,
            ts,
            attestor: signer,
            submitter: ctx.accounts.keeper.key(),
        });
        Ok(())
    }
}

#[event]
pub struct SnapshotAccepted {
    pub market: Pubkey,
    pub kind: u8,
    pub ts: i64,
    pub attestor: [u8; 20],
    pub submitter: Pubkey,
}

#[derive(Accounts)]
#[instruction(kind: u8)]
pub struct InitBuffer<'info> {
    #[account(mut)]
    pub keeper: Signer<'info>,
    #[account(seeds = [b"config"], bump = config.bump, has_one = keeper @ TugError::NotKeeper)]
    pub config: Box<Account<'info, Config>>,
    #[account(seeds = [b"market", market.id.to_le_bytes().as_ref()], bump = market.bump)]
    pub market: Box<Account<'info, Market>>,
    #[account(
        init, payer = keeper, space = 8 + SnapshotBuffer::INIT_SPACE,
        seeds = [b"buf", market.key().as_ref(), keeper.key().as_ref(), &[kind]], bump
    )]
    pub buffer: Box<Account<'info, SnapshotBuffer>>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct WriteBuffer<'info> {
    pub keeper: Signer<'info>,
    #[account(seeds = [b"config"], bump = config.bump, has_one = keeper @ TugError::NotKeeper)]
    pub config: Box<Account<'info, Config>>,
    #[account(
        mut,
        seeds = [b"buf", buffer.market.as_ref(), keeper.key().as_ref(), &[buffer.kind]],
        bump = buffer.bump
    )]
    pub buffer: Box<Account<'info, SnapshotBuffer>>,
}

#[derive(Accounts)]
#[instruction(kind: u8)]
pub struct CloseBuffer<'info> {
    #[account(mut)]
    pub submitter: Signer<'info>,
    #[account(
        mut, close = submitter,
        has_one = submitter @ TugError::NotSubmitter,
        seeds = [b"buf", buffer.market.as_ref(), buffer.submitter.as_ref(), &[kind]],
        bump = buffer.bump
    )]
    pub buffer: Box<Account<'info, SnapshotBuffer>>,
}

#[derive(Accounts)]
#[instruction(kind: u8)]
pub struct SubmitSnapshot<'info> {
    #[account(mut)]
    pub keeper: Signer<'info>,
    #[account(seeds = [b"config"], bump = config.bump, has_one = keeper @ TugError::NotKeeper)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [b"market", market.id.to_le_bytes().as_ref()], bump = market.bump)]
    pub market: Box<Account<'info, Market>>,
    #[account(
        mut, close = keeper,
        seeds = [b"buf", market.key().as_ref(), keeper.key().as_ref(), &[kind]],
        bump = buffer.bump
    )]
    pub buffer: Box<Account<'info, SnapshotBuffer>>,
}
