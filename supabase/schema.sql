-- Solo Levelling System — Supabase schema
-- Run this in Supabase Dashboard → SQL Editor.
-- One row per player; the full game state is stored as JSONB and
-- protected by Row Level Security so each player only sees their own record.

create table if not exists public.player_state (
  user_id uuid primary key references auth.users (id) on delete cascade,
  player_name text,
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.player_state enable row level security;

drop policy if exists "Players can read own state" on public.player_state;
create policy "Players can read own state"
  on public.player_state for select
  using (auth.uid() = user_id);

drop policy if exists "Players can insert own state" on public.player_state;
create policy "Players can insert own state"
  on public.player_state for insert
  with check (auth.uid() = user_id);

drop policy if exists "Players can update own state" on public.player_state;
create policy "Players can update own state"
  on public.player_state for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Players can delete own state" on public.player_state;
create policy "Players can delete own state"
  on public.player_state for delete
  using (auth.uid() = user_id);

-- Keep updated_at fresh
create or replace function public.touch_player_state()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists player_state_touch on public.player_state;
create trigger player_state_touch
  before update on public.player_state
  for each row execute function public.touch_player_state();
