//! Market creation and entries (design doc §4, §5.3).
use crate::{errors::TugError, events::*, state::*};
use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, Transfer};

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct SideArgs {
    pub label: String,
    pub ids: Vec<String>,
    pub weights: Vec<u16>,
}

fn build_side(a: &SideArgs) -> Result<Side> {
    require!(
        a.ids.len() == 10 && a.weights.len() == 10 && (1..=24).contains(&a.label.len()),
        TugError::BadBasket
    );
    require!(
        a.weights.iter().all(|w| (1..=2_500).contains(w))
            && a.weights.iter().map(|w| *w as u32).sum::<u32>() == 10_000,
        TugError::BadBasket
    );
    let mut side = Side {
        label: [0; 24],
        ids: [[0; 40]; 10],
        id_lens: [0; 10],
        weights: [0; 10],
    };
    side.label[..a.label.len()].copy_from_slice(a.label.as_bytes());
    for (i, id) in a.ids.iter().enumerate() {
        require!(
            (1..=40).contains(&id.len())
                && id.bytes().all(|b| matches!(b, b'a'..=b'z' | b'0'..=b'9' | b'-')),
            TugError::BadBasket
        );
        side.ids[i][..id.len()].copy_from_slice(id.as_bytes());
        side.id_lens[i] = id.len() as u8;
        side.weights[i] = a.weights[i];
    }
    Ok(side)
}

pub fn create_market(
    ctx: Context<CreateMarket>,
    id: u64,
    side_a: SideArgs,
    side_b: SideArgs,
    params_hash: [u8; 32],
    lock_ts: i64,
    end_ts: i64,
) -> Result<()> {
    let config = &ctx.accounts.config;
    require!(!config.paused, TugError::Paused);
    require!(lock_ts > Clock::get()?.unix_timestamp, TugError::BadSchedule);
    let length = end_ts.checked_sub(lock_ts).ok_or(TugError::BadSchedule)?;
    require!(
        length == MARKET_S
            || ((length == SHORT_MARKET_S || length == QUICK_MARKET_S) && config.allow_short),
        TugError::BadSchedule
    );

    // All 20 coins must be different, within a side and across both.
    let all: Vec<&String> = side_a.ids.iter().chain(&side_b.ids).collect();
    for (i, x) in all.iter().enumerate() {
        require!(!all[..i].contains(x), TugError::BadBasket);
    }

    let m = &mut ctx.accounts.market;
    m.id = id;
    m.state = STATE_OPEN;
    m.lock_ts = lock_ts;
    m.end_ts = end_ts;
    m.side_a = build_side(&side_a)?;
    m.side_b = build_side(&side_b)?;
    m.params_hash = params_hash;
    m.winner = NO_WINNER;
    m.bump = ctx.bumps.market;
    m.vault_bump = ctx.bumps.vault;
    emit!(MarketCreated { market: m.key(), id, lock_ts, end_ts });
    Ok(())
}

pub fn enter(ctx: Context<Enter>, side: u8, amount: u64) -> Result<()> {
    let config = &ctx.accounts.config;
    let market = &mut ctx.accounts.market;
    let position = &mut ctx.accounts.position;
    require!(!config.paused, TugError::Paused);
    require!(side <= SIDE_B, TugError::BadSide);
    require!(
        market.state == STATE_OPEN && Clock::get()?.unix_timestamp < market.lock_ts,
        TugError::EntriesClosed
    );
    require!(amount >= config.min_stake, TugError::BadStake);

    if position.amount == 0 {
        position.owner = ctx.accounts.owner.key();
        position.side = side;
        position.bump = ctx.bumps.position;
        if side == SIDE_A {
            market.positions_a += 1;
        } else {
            market.positions_b += 1;
        }
    }
    require!(position.side == side, TugError::WrongSide);
    position.amount = position.amount.checked_add(amount).ok_or(TugError::Overflow)?;
    require!(position.amount <= config.max_stake, TugError::BadStake);

    let pool = if side == SIDE_A { &mut market.pool_a } else { &mut market.pool_b };
    *pool = pool.checked_add(amount).ok_or(TugError::Overflow)?;
    emit!(Entered { market: market.key(), owner: ctx.accounts.owner.key(), side, amount });

    token::transfer(
        CpiContext::new(
            ctx.accounts.token_program.key(),
            Transfer {
                from: ctx.accounts.owner_token.to_account_info(),
                to: ctx.accounts.vault.to_account_info(),
                authority: ctx.accounts.owner.to_account_info(),
            },
        ),
        amount,
    )
}

#[derive(Accounts)]
#[instruction(id: u64)]
pub struct CreateMarket<'info> {
    #[account(mut)]
    pub keeper: Signer<'info>,
    #[account(
        seeds = [b"config"], bump = config.bump,
        has_one = keeper @ TugError::NotKeeper, has_one = usdc_mint
    )]
    pub config: Box<Account<'info, Config>>,
    #[account(
        init, payer = keeper, space = 8 + Market::INIT_SPACE,
        seeds = [b"market", id.to_le_bytes().as_ref()], bump
    )]
    pub market: Box<Account<'info, Market>>,
    #[account(
        init, payer = keeper, seeds = [b"vault", market.key().as_ref()], bump,
        token::mint = usdc_mint, token::authority = market
    )]
    pub vault: Box<Account<'info, TokenAccount>>,
    pub usdc_mint: Box<Account<'info, Mint>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Enter<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [b"market", market.id.to_le_bytes().as_ref()], bump = market.bump)]
    pub market: Box<Account<'info, Market>>,
    #[account(mut, seeds = [b"vault", market.key().as_ref()], bump = market.vault_bump)]
    pub vault: Box<Account<'info, TokenAccount>>,
    #[account(
        init_if_needed, payer = owner, space = 8 + Position::INIT_SPACE,
        seeds = [b"position", market.key().as_ref(), owner.key().as_ref()], bump
    )]
    pub position: Box<Account<'info, Position>>,
    #[account(mut, token::mint = config.usdc_mint, token::authority = owner)]
    pub owner_token: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}
