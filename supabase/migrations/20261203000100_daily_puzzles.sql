-- Daily Puzzle Competition leaderboard & player handles.
-- Stores only daily puzzle scores (0-1000), EV loss, elapsed time, and optional display handle.
-- Hand histories remain strictly local to the browser and are never stored in Supabase.

create table if not exists public.rangelab_daily_handles (
  account_id uuid primary key references auth.users (id) on delete cascade,
  handle text not null check (handle ~ '^[A-Za-z0-9_ -]{2,20}$'),
  updated_at timestamptz not null default now()
);

create table if not exists public.rangelab_daily_runs (
  account_id uuid not null references auth.users (id) on delete cascade,
  puzzle_date date not null,
  total_points integer not null check (total_points between 0 and 1000),
  total_ev_loss numeric(8, 2) not null check (total_ev_loss >= 0),
  sizing_best integer not null default 0 check (sizing_best between 0 and 5),
  sizing_count integer not null default 0 check (sizing_count between 0 and 5),
  elapsed_ms integer not null default 0 check (elapsed_ms >= 0 and elapsed_ms <= 86400000),
  emojis text not null default '' check (char_length(emojis) <= 32),
  created_at timestamptz not null default now(),
  primary key (account_id, puzzle_date)
);

create index if not exists rangelab_daily_runs_board_idx
  on public.rangelab_daily_runs (puzzle_date, total_points desc, total_ev_loss asc, elapsed_ms asc);

alter table public.rangelab_daily_handles enable row level security;
alter table public.rangelab_daily_runs enable row level security;

revoke all on public.rangelab_daily_handles, public.rangelab_daily_runs from public, anon, authenticated;
grant select, insert, update on public.rangelab_daily_handles to authenticated;
grant select, insert on public.rangelab_daily_runs to authenticated;

create policy rangelab_own_daily_handle on public.rangelab_daily_handles
  for all to authenticated
  using ((select auth.uid()) = account_id)
  with check ((select auth.uid()) = account_id);

create policy rangelab_read_daily_runs on public.rangelab_daily_runs
  for select to authenticated
  using (true);

create policy rangelab_insert_own_daily_run on public.rangelab_daily_runs
  for insert to authenticated
  with check ((select auth.uid()) = account_id);

create or replace function public.rangelab_save_daily_handle(expected_account uuid, next_handle text)
returns text language plpgsql security invoker set search_path = '' as $$
declare cleaned text;
begin
  if auth.uid() is null or auth.uid() is distinct from expected_account then
    raise insufficient_privilege using message = 'The active RangeLab account changed.';
  end if;
  cleaned := trim(next_handle);
  if cleaned !~ '^[A-Za-z0-9_ -]{2,20}$' then
    raise invalid_parameter_value using message = 'Use 2-20 letters, numbers, spaces, hyphens, or underscores.';
  end if;
  insert into public.rangelab_daily_handles (account_id, handle, updated_at)
  values (expected_account, cleaned, now())
  on conflict (account_id) do update set handle = excluded.handle, updated_at = now();
  return cleaned;
end;
$$;

create or replace function public.rangelab_submit_daily(
  expected_account uuid,
  p_date date,
  p_points integer,
  p_ev_loss numeric,
  p_sizing_best integer,
  p_sizing_count integer,
  p_elapsed_ms integer,
  p_emojis text
)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if auth.uid() is null or auth.uid() is distinct from expected_account then
    raise insufficient_privilege using message = 'The active RangeLab account changed.';
  end if;
  -- One ranked attempt per account per UTC day: ignore duplicate submissions.
  insert into public.rangelab_daily_runs (
    account_id, puzzle_date, total_points, total_ev_loss, sizing_best, sizing_count, elapsed_ms, emojis
  )
  values (
    expected_account, p_date, p_points, greatest(0, p_ev_loss), p_sizing_best, p_sizing_count, p_elapsed_ms, left(coalesce(p_emojis, ''), 32)
  )
  on conflict (account_id, puzzle_date) do nothing;
end;
$$;

create or replace function public.rangelab_daily_leaderboard(p_date date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  rows_json jsonb;
  total_count integer;
  my_rank integer;
  my_handle text;
begin
  if auth.uid() is null then
    raise insufficient_privilege using message = 'Sign in to view the Daily leaderboard.';
  end if;

  with ranked as (
    select
      r.account_id,
      coalesce(h.handle, 'Player ' || left(r.account_id::text, 4)) as handle,
      r.total_points,
      r.total_ev_loss,
      r.sizing_best,
      r.sizing_count,
      r.elapsed_ms,
      row_number() over (order by r.total_points desc, r.total_ev_loss asc, r.elapsed_ms asc, r.created_at asc) as rank
    from public.rangelab_daily_runs r
    left join public.rangelab_daily_handles h on h.account_id = r.account_id
    where r.puzzle_date = p_date
  )
  select
    coalesce(jsonb_agg(to_jsonb(t) order by t.rank), '[]'::jsonb),
    (select count(*) from ranked),
    (select rank::integer from ranked where account_id = auth.uid())
  into rows_json, total_count, my_rank
  from (select * from ranked order by rank limit 25) t;

  select handle into my_handle from public.rangelab_daily_handles where account_id = auth.uid();

  return jsonb_build_object(
    'rows', rows_json,
    'totalPlayers', coalesce(total_count, 0),
    'myRank', my_rank,
    'handle', coalesce(my_handle, '')
  );
end;
$$;

grant execute on function public.rangelab_save_daily_handle(uuid, text) to authenticated;
grant execute on function public.rangelab_submit_daily(uuid, date, integer, numeric, integer, integer, integer, text) to authenticated;
grant execute on function public.rangelab_daily_leaderboard(date) to authenticated;
