//! Config and admin controls (design doc §5.2). None of these can move user funds.
use crate::{errors::TugError, events::*, program::Tug, state::*};
use anchor_lang::prelude::*;
use anchor_spl::token::Mint;

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct Params {
    pub fee_bps: u16,
    pub snapshot_reward: u64,
    pub tolerance_s: u32,
    pub void_grace_s: u32,
    pub min_stake: u64,
    pub max_stake: u64,
    pub allow_short: bool,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct InitArgs {
    pub keeper: Pubkey,
    pub treasury: Pubkey,
    pub attestors: Vec<[u8; 20]>,
    pub params: Params,
}

fn apply_params(c: &mut Config, p: Params) -> Result<()> {
    require!(
        p.fee_bps <= MAX_FEE_BPS
            && (1..=MAX_TOLERANCE_S).contains(&p.tolerance_s)
            && p.void_grace_s > p.tolerance_s
            && p.void_grace_s <= 86_400
            && p.min_stake >= 1
            && p.max_stake >= p.min_stake,
        TugError::BadConfig
    );
    c.fee_bps = p.fee_bps;
    c.snapshot_reward = p.snapshot_reward;
    c.tolerance_s = p.tolerance_s;
    c.void_grace_s = p.void_grace_s;
    c.min_stake = p.min_stake;
    c.max_stake = p.max_stake;
    c.allow_short = p.allow_short;
    Ok(())
}

fn apply_attestors(c: &mut Config, list: &[[u8; 20]]) -> Result<()> {
    require!(
        (1..=MAX_ATTESTORS).contains(&list.len()) && !list.contains(&[0; 20]),
        TugError::BadConfig
    );
    c.attestors = [[0; 20]; MAX_ATTESTORS];
    c.attestors[..list.len()].copy_from_slice(list);
    c.attestor_count = list.len() as u8;
    Ok(())
}

pub fn initialize_config(ctx: Context<InitializeConfig>, args: InitArgs) -> Result<()> {
    let c = &mut ctx.accounts.config;
    c.admin = ctx.accounts.admin.key();
    c.keeper = args.keeper;
    c.treasury = args.treasury;
    c.usdc_mint = ctx.accounts.usdc_mint.key();
    c.bump = ctx.bumps.config;
    apply_attestors(c, &args.attestors)?;
    apply_params(c, args.params)?;
    emit!(ConfigInitialized { admin: c.admin, keeper: c.keeper });
    Ok(())
}

pub fn set_attestors(ctx: Context<AdminOnly>, attestors: Vec<[u8; 20]>) -> Result<()> {
    apply_attestors(&mut ctx.accounts.config, &attestors)?;
    updated(&ctx)
}

pub fn set_params(ctx: Context<AdminOnly>, params: Params) -> Result<()> {
    apply_params(&mut ctx.accounts.config, params)?;
    updated(&ctx)
}

pub fn set_keeper(ctx: Context<AdminOnly>, keeper: Pubkey) -> Result<()> {
    ctx.accounts.config.keeper = keeper;
    updated(&ctx)
}

pub fn set_paused(ctx: Context<AdminOnly>, paused: bool) -> Result<()> {
    ctx.accounts.config.paused = paused;
    updated(&ctx)
}

fn updated(ctx: &Context<AdminOnly>) -> Result<()> {
    emit!(ConfigUpdated { admin: ctx.accounts.admin.key() });
    Ok(())
}

#[derive(Accounts)]
pub struct InitializeConfig<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(init, payer = admin, space = 8 + Config::INIT_SPACE, seeds = [b"config"], bump)]
    pub config: Box<Account<'info, Config>>,
    pub usdc_mint: Box<Account<'info, Mint>>,
    #[account(
        constraint = tug_program.programdata_address()? == Some(program_data.key()) @ TugError::NotUpgradeAuthority
    )]
    pub tug_program: Program<'info, Tug>,
    #[account(
        constraint = program_data.upgrade_authority_address == Some(admin.key()) @ TugError::NotUpgradeAuthority
    )]
    pub program_data: Box<Account<'info, ProgramData>>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct AdminOnly<'info> {
    pub admin: Signer<'info>,
    #[account(mut, seeds = [b"config"], bump = config.bump, has_one = admin @ TugError::NotAdmin)]
    pub config: Box<Account<'info, Config>>,
}
