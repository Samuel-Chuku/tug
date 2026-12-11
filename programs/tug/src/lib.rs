use anchor_lang::prelude::*;

pub mod errors;
pub mod events;
pub mod instructions;
pub mod returns;
pub mod state;
pub mod verify;

use instructions::*;

declare_id!("EcYCYhqys5VduAYcLXK1iD54GV3oeRk3bozEJzmj9g9S");

#[program]
pub mod tug {
    use super::*;

    // Admin
    pub fn initialize_config(ctx: Context<InitializeConfig>, args: InitArgs) -> Result<()> {
        admin::initialize_config(ctx, args)
    }
    pub fn set_attestors(ctx: Context<AdminOnly>, attestors: Vec<[u8; 20]>) -> Result<()> {
        admin::set_attestors(ctx, attestors)
    }
    pub fn set_params(ctx: Context<AdminOnly>, params: Params) -> Result<()> {
        admin::set_params(ctx, params)
    }
    pub fn set_keeper(ctx: Context<AdminOnly>, keeper: Pubkey) -> Result<()> {
        admin::set_keeper(ctx, keeper)
    }
    pub fn pause(ctx: Context<AdminOnly>) -> Result<()> {
        admin::set_paused(ctx, true)
    }
    pub fn unpause(ctx: Context<AdminOnly>) -> Result<()> {
        admin::set_paused(ctx, false)
    }

    // Markets and entries
    pub fn create_market(
        ctx: Context<CreateMarket>,
        id: u64,
        side_a: SideArgs,
        side_b: SideArgs,
        params_hash: [u8; 32],
        lock_ts: i64,
        end_ts: i64,
    ) -> Result<()> {
        market::create_market(ctx, id, side_a, side_b, params_hash, lock_ts, end_ts)
    }
    pub fn enter(ctx: Context<Enter>, side: u8, amount: u64) -> Result<()> {
        market::enter(ctx, side, amount)
    }

    // Snapshots
    pub fn init_buffer(ctx: Context<InitBuffer>, kind: u8, total_len: u16) -> Result<()> {
        snapshot::init_buffer(ctx, kind, total_len)
    }
    pub fn write_buffer(ctx: Context<WriteBuffer>, offset: u16, bytes: Vec<u8>) -> Result<()> {
        snapshot::write_buffer(ctx, offset, bytes)
    }
    /// Clears a buffer whose proof was rejected, so a new one can be written.
    pub fn close_buffer(_ctx: Context<CloseBuffer>, _kind: u8) -> Result<()> {
        Ok(())
    }
    pub fn submit_snapshot(ctx: Context<SubmitSnapshot>, kind: u8) -> Result<()> {
        snapshot::submit_snapshot(ctx, kind)
    }

    // Outcomes and payouts
    pub fn settle(ctx: Context<Settle>) -> Result<()> {
        payout::settle(ctx)
    }
    pub fn void_if_stale(ctx: Context<VoidIfStale>) -> Result<()> {
        payout::void_if_stale(ctx)
    }
    pub fn claim(ctx: Context<Payout>) -> Result<()> {
        payout::claim(ctx)
    }
    pub fn refund(ctx: Context<Payout>) -> Result<()> {
        payout::refund(ctx)
    }
    pub fn close_market(ctx: Context<CloseMarket>) -> Result<()> {
        payout::close_market(ctx)
    }
}
