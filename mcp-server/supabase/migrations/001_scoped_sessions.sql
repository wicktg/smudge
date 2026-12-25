create extension if not exists "pgcrypto";

create table if not exists public.scoped_sessions (
  id uuid primary key default gen_random_uuid(),
  main_wallet_address text not null,
  agent_wallet_address text not null unique,
  encrypted_agent_private_key text not null,
  status text not null default 'active'
    check (status in ('active', 'paused', 'revoked', 'expired')),
  daily_cap_usd numeric(18, 6) not null check (daily_cap_usd >= 0),
  per_tx_cap_usd numeric(18, 6) not null check (per_tx_cap_usd >= 0),
  daily_spent_usd numeric(18, 6) not null default 0 check (daily_spent_usd >= 0),
  spend_window_reset_at timestamptz not null default (now() + interval '24 hours'),
  max_slippage_bps integer not null check (max_slippage_bps between 1 and 500),
  allowed_contracts text[] not null default '{}',
  allowed_protocols text[] not null default '{}',
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_scoped_sessions_main_wallet
  on public.scoped_sessions (lower(main_wallet_address));

create table if not exists public.approval_requests (
  id uuid primary key default gen_random_uuid(),
  session_id uuid references public.scoped_sessions(id) on delete cascade,
  main_wallet_address text not null,
  token_hash text not null unique,
  action text not null check (action in ('create', 'update', 'pause', 'resume', 'revoke')),
  proposed_limits jsonb not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.execution_audit_log (
  id uuid primary key default gen_random_uuid(),
  session_id uuid references public.scoped_sessions(id) on delete set null,
  tool_name text not null,
  target_contract text,
  usd_amount numeric(18, 6),
  slippage_bps integer,
  decision text not null check (decision in ('approved', 'blocked', 'failed')),
  block_reason text,
  tx_hash text,
  created_at timestamptz not null default now()
);

alter table public.scoped_sessions enable row level security;
alter table public.approval_requests enable row level security;
alter table public.execution_audit_log enable row level security;

-- Atomic guardrail check and daily spend reservation with row-level lock
create or replace function public.reserve_daily_spend(
  p_session_id uuid,
  p_target_contract text,
  p_protocol text,
  p_usd_amount numeric,
  p_slippage_bps integer
)
returns table (
  allowed boolean,
  error_code text,
  error_message text,
  remaining_daily_usd numeric
)
language plpgsql
security definer
as $$
declare
  v_session public.scoped_sessions%rowtype;
  v_effective_spent numeric(18, 6);
begin
  select * into v_session
  from public.scoped_sessions
  where id = p_session_id
  for update;

  if not found then
    return query select false, 'GUARDRAIL_SESSION_NOT_FOUND', 'No scoped session exists for this account.', 0::numeric;
    return;
  end if;

  if v_session.status <> 'active' then
    return query select false, 'GUARDRAIL_SESSION_INACTIVE', format('Session is currently %s.', v_session.status), 0::numeric;
    return;
  end if;

  if now() >= v_session.expires_at then
    update public.scoped_sessions set status = 'expired', updated_at = now() where id = p_session_id;
    return query select false, 'GUARDRAIL_SESSION_EXPIRED', 'Scoped agent key has expired.', 0::numeric;
    return;
  end if;

  if not (lower(p_target_contract) = any (select lower(x) from unnest(v_session.allowed_contracts) as x)) then
    return query select false, 'GUARDRAIL_CONTRACT_NOT_ALLOWED', format('Target contract %s is not in allowlist.', p_target_contract), 0::numeric;
    return;
  end if;

  if not (lower(p_protocol) = any (select lower(x) from unnest(v_session.allowed_protocols) as x)) then
    return query select false, 'GUARDRAIL_PROTOCOL_NOT_ALLOWED', format('Protocol %s is not enabled for this key.', p_protocol), 0::numeric;
    return;
  end if;

  if p_slippage_bps is not null and p_slippage_bps > v_session.max_slippage_bps then
    return query select false, 'GUARDRAIL_SLIPPAGE_EXCEEDED', format('Requested slippage %s bps exceeds max %s bps.', p_slippage_bps, v_session.max_slippage_bps), 0::numeric;
    return;
  end if;

  if p_usd_amount > v_session.per_tx_cap_usd then
    return query select false, 'GUARDRAIL_PER_TX_CAP_EXCEEDED', format('Amount $%s exceeds per-transaction cap of $%s.', p_usd_amount, v_session.per_tx_cap_usd), 0::numeric;
    return;
  end if;

  if now() >= v_session.spend_window_reset_at then
    v_effective_spent := 0;
    update public.scoped_sessions
      set daily_spent_usd = 0,
          spend_window_reset_at = now() + interval '24 hours',
          updated_at = now()
      where id = p_session_id;
  else
    v_effective_spent := v_session.daily_spent_usd;
  end if;

  if (v_effective_spent + p_usd_amount) > v_session.daily_cap_usd then
    return query select false, 'GUARDRAIL_DAILY_CAP_EXCEEDED',
      format('Daily limit exceeded. Remaining headroom: $%s.', greatest(v_session.daily_cap_usd - v_effective_spent, 0)),
      greatest(v_session.daily_cap_usd - v_effective_spent, 0);
    return;
  end if;

  update public.scoped_sessions
    set daily_spent_usd = v_effective_spent + p_usd_amount,
        updated_at = now()
    where id = p_session_id;

  return query select true, null::text, null::text, (v_session.daily_cap_usd - (v_effective_spent + p_usd_amount));
end;
$$;

-- Refunds reserved daily spend if pre-broadcast simulation or submission fails
create or replace function public.refund_daily_spend(
  p_session_id uuid,
  p_usd_amount numeric
)
returns void
language plpgsql
security definer
as $$
begin
  update public.scoped_sessions
    set daily_spent_usd = greatest(daily_spent_usd - p_usd_amount, 0),
        updated_at = now()
    where id = p_session_id;
end;
$$;
