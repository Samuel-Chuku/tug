//! Settlement, payouts and cleanup (design doc §4.4, §5.3).
//! The vault only ever pays a position owner, a snapshot submitter or the treasury.
use crate::{errors::TugError, events::*, returns::ONE_BP, state::*};
use anchor_lang::prelude::*;
use anchor_spl::token::{self, CloseAccount, Token, TokenAccount, Transfer};

/// Moves USDC out of a market's vault, signed by the market.
fn pay<'info>(
    market: &Account<'info, Market>,
    vault: &Account<'info, TokenAccount>,
    to: &Account<'info, TokenAccount>,
    token_program: &Program<'info, Token>,
    amount: u64,
) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }
    token::transfer(
        CpiContext::new_with_signer(
            token_program.key(),
            Transfer {
                from: vault.to_account_info(),
                to: to.to_account_info(),
                authority: market.to_account_info(),
            },
            &[&[b"market", &market.id.to_le_bytes(), &[market.bump]]],
        ),
        amount,
    )
}

fn void(market: &mut Account<Market>, reason: VoidReason) {
    market.state = STATE_VOIDED;
    market.claims_left = market.positions_a + market.positions_b;
    market.open_prices = [0; 20];
    emit!(Voided { market: market.key(), reason });
}

pub fn settle(ctx: Context<Settle>) -> Result<()> {
    let config = &ctx.accounts.config;
    let market = &mut ctx.accounts.market;
    require!(market.state == STATE_OPEN, TugError::AlreadySettled);
    require!(
        Clock::get()?.unix_timestamp > market.end_ts + config.tolerance_s as i64,
        TugError::TooEarly
    );

    if market.pool_a == 0 || market.pool_b == 0 {
        void(market, VoidReason::OneSided);
        return Ok(());
    }
    if market.r_a.abs_diff(market.r_b) < ONE_BP {
        void(market, VoidReason::Tie);
        return Ok(());
    }

    let total = market.pool_a.checked_add(market.pool_b).ok_or(TugError::Overflow)?;
    let fee = (total as u128 * config.fee_bps as u128 / 10_000) as u64;
    let open_reward = config.snapshot_reward.min(fee);
    let close_reward = config.snapshot_reward.min(fee - open_reward);

    market.state = STATE_SETTLED;
    market.winner = if market.r_a > market.r_b { SIDE_A } else { SIDE_B };
    market.claims_left =
        if market.winner == SIDE_A { market.positions_a } else { market.positions_b };
    market.fee_paid = fee;
    market.open_prices = [0; 20];
    emit!(Settled {
        market: market.key(),
        winner: market.winner,
        r_a: market.r_a,
        r_b: market.r_b,
        total,
        fee,
    });

    let a = &ctx.accounts;
    pay(&a.market, &a.vault, &a.open_submitter_token, &a.token_program, open_reward)?;
    pay(&a.market, &a.vault, &a.close_submitter_token, &a.token_program, close_reward)?;
    pay(&a.market, &a.vault, &a.treasury_token, &a.token_program, fee - open_reward - close_reward)
}

pub fn void_if_stale(ctx: Context<VoidIfStale>) -> Result<()> {
    let grace = ctx.accounts.config.void_grace_s as i64;
    let market = &mut ctx.accounts.market;
    require!(market.state == STATE_OPEN, TugError::AlreadySettled);
    let now = Clock::get()?.unix_timestamp;
    let stale = (market.open_ts == 0 && now > market.lock_ts + grace)
        || (market.close_ts == 0 && now > market.end_ts + grace);
    require!(stale, TugError::TooEarly);
    void(market, VoidReason::MissingSnapshot);
    Ok(())
}

pub fn claim(ctx: Context<Payout>) -> Result<()> {
    let (market, position) = (&mut ctx.accounts.market, &mut ctx.accounts.position);
    require!(market.state == STATE_SETTLED, TugError::BadState);
    require!(position.side == market.winner, TugError::NotWinner);
    require!(!position.claimed, TugError::AlreadyClaimed);
    let won = if market.winner == SIDE_A { market.pool_a } else { market.pool_b };
    let pot = market.pool_a + market.pool_b - market.fee_paid;
    let amount = (position.amount as u128 * pot as u128 / won as u128) as u64;
    position.claimed = true;
    market.claims_left = market.claims_left.saturating_sub(1);
    emit!(Claimed { market: market.key(), owner: position.owner, amount });
    let a = &ctx.accounts;
    pay(&a.market, &a.vault, &a.owner_token, &a.token_program, amount)
}

pub fn refund(ctx: Context<Payout>) -> Result<()> {
    let (market, position) = (&mut ctx.accounts.market, &mut ctx.accounts.position);
    require!(market.state == STATE_VOIDED, TugError::BadState);
    require!(!position.claimed, TugError::AlreadyClaimed);
    let amount = position.amount;
    position.claimed = true;
    market.claims_left = market.claims_left.saturating_sub(1);
    emit!(Refunded { market: market.key(), owner: position.owner, amount });
    let a = &ctx.accounts;
    pay(&a.market, &a.vault, &a.owner_token, &a.token_program, amount)
}

pub fn close_market(ctx: Context<CloseMarket>) -> Result<()> {
    let market = &mut ctx.accounts.market;
    require!(
        market.state == STATE_SETTLED || market.state == STATE_VOIDED,
        TugError::BadState
    );
    require!(
        market.claims_left == 0
            || Clock::get()?.unix_timestamp > market.end_ts + SWEEP_AFTER_S,
        TugError::TooEarly
    );
    // The account stays, marked closed. If its address could be reused, positions
    // from this market would be valid in the next one.
    market.state = STATE_CLOSED;
    let a = &ctx.accounts;
    let swept = a.vault.amount;
    emit!(MarketClosed { market: a.market.key(), swept });
    pay(&a.market, &a.vault, &a.treasury_token, &a.token_program, swept)?;
    token::close_account(CpiContext::new_with_signer(
        a.token_program.key(),
        CloseAccount {
            account: a.vault.to_account_info(),
            destination: a.admin.to_account_info(),
            authority: a.market.to_account_info(),
        },
        &[&[b"market", &a.market.id.to_le_bytes(), &[a.market.bump]]],
    ))
}

#[derive(Accounts)]
pub struct Settle<'info> {
    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(
        mut, seeds = [b"market", market.id.to_le_bytes().as_ref()], bump = market.bump,
        constraint = market.open_ts != 0 && market.close_ts != 0 @ TugError::MissingSnapshot
    )]
    pub market: Box<Account<'info, Market>>,
    #[account(mut, seeds = [b"vault", market.key().as_ref()], bump = market.vault_bump)]
    pub vault: Box<Account<'info, TokenAccount>>,
    #[account(mut, dup, token::mint = config.usdc_mint, token::authority = config.treasury)]
    pub treasury_token: Box<Account<'info, TokenAccount>>,
    // `dup`: one wallet can be both submitters (our keeper is) or the treasury too.
    // Safe, because these accounts only ever receive transfers.
    #[account(mut, dup, token::mint = config.usdc_mint, token::authority = market.open_submitter)]
    pub open_submitter_token: Box<Account<'info, TokenAccount>>,
    #[account(mut, dup, token::mint = config.usdc_mint, token::authority = market.close_submitter)]
    pub close_submitter_token: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct VoidIfStale<'info> {
    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [b"market", market.id.to_le_bytes().as_ref()], bump = market.bump)]
    pub market: Box<Account<'info, Market>>,
}

/// Used by both `claim` and `refund`.
#[derive(Accounts)]
pub struct Payout<'info> {
    pub owner: Signer<'info>,
    #[account(mut, seeds = [b"market", market.id.to_le_bytes().as_ref()], bump = market.bump)]
    pub market: Box<Account<'info, Market>>,
    #[account(mut, seeds = [b"vault", market.key().as_ref()], bump = market.vault_bump)]
    pub vault: Box<Account<'info, TokenAccount>>,
    #[account(
        mut, has_one = owner,
        seeds = [b"position", market.key().as_ref(), owner.key().as_ref()], bump = position.bump
    )]
    pub position: Box<Account<'info, Position>>,
    #[account(mut, token::mint = vault.mint, token::authority = owner)]
    pub owner_token: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct CloseMarket<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(seeds = [b"config"], bump = config.bump, has_one = admin @ TugError::NotAdmin)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [b"market", market.id.to_le_bytes().as_ref()], bump = market.bump)]
    pub market: Box<Account<'info, Market>>,
    #[account(mut, seeds = [b"vault", market.key().as_ref()], bump = market.vault_bump)]
    pub vault: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = config.usdc_mint, token::authority = config.treasury)]
    pub treasury_token: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}
