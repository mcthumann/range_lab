-- All-time ranked streak leaderboards: one best score per account for preflop and for postflop.
-- A streak scores 1 point per Correct decision, +2 for a best-zone size or +1 for a fine-zone size,
-- and ends on any decision below Correct. Only the best score is stored; hands stay on the device.

create table if not exists public.rangelab_streak_bests (
  account_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('preflop', 'postflop')),
  best integer not null check (best between 1 and 100000),
  updated_at timestamptz not null default now(),
  primary key (account_id, kind)
);

create index if not exists rangelab_streak_bests_board_idx
  on public.rangelab_streak_bests (kind, best desc, updated_at asc);

alter table public.rangelab_streak_bests enable row level security;

revoke all on public.rangelab_streak_bests from public, anon, authenticated;
grant select on public.rangelab_streak_bests to authenticated;

create policy rangelab_read_streak_bests on public.rangelab_streak_bests
  for select to authenticated
  using (true);

-- Keeps the higher of the stored and the new best, so a stale device can never lower it.
create or replace function public.rangelab_submit_streak(expected_account uuid, p_kind text, p_best integer)
returns integer language plpgsql security definer set search_path = '' as $$
declare saved integer;
begin
  if auth.uid() is null or auth.uid() is distinct from expected_account then
    raise insufficient_privilege using message = 'The active RangeLab account changed.';
  end if;
  if p_kind not in ('preflop', 'postflop') or p_best is null or p_best < 1 or p_best > 100000 then
    raise invalid_parameter_value using message = 'Not a streak score.';
  end if;
  insert into public.rangelab_streak_bests (account_id, kind, best, updated_at)
  values (expected_account, p_kind, p_best, now())
  on conflict (account_id, kind) do update
    set best = excluded.best, updated_at = now()
    where public.rangelab_streak_bests.best < excluded.best
  returning best into saved;
  return coalesce(saved, (select best from public.rangelab_streak_bests where account_id = expected_account and kind = p_kind));
end;
$$;

create or replace function public.rangelab_streak_leaderboard(p_kind text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  rows_json jsonb;
  total_count integer;
  my_rank integer;
  my_score integer;
begin
  if auth.uid() is null then
    raise insufficient_privilege using message = 'Sign in to view the leaderboard.';
  end if;

  with ranked as (
    select
      s.account_id,
      coalesce(h.handle, 'Player ' || left(s.account_id::text, 4)) as handle,
      s.best as score,
      row_number() over (order by s.best desc, s.updated_at asc) as rank
    from public.rangelab_streak_bests s
    left join public.rangelab_daily_handles h on h.account_id = s.account_id
    where s.kind = p_kind
  )
  select
    coalesce(jsonb_agg(to_jsonb(t) order by t.rank), '[]'::jsonb),
    (select count(*) from ranked),
    (select rank::integer from ranked where account_id = auth.uid()),
    (select score from ranked where account_id = auth.uid())
  into rows_json, total_count, my_rank, my_score
  from (select * from ranked order by rank limit 25) t;

  return jsonb_build_object(
    'rows', rows_json,
    'totalPlayers', coalesce(total_count, 0),
    'myRank', my_rank,
    'myScore', my_score
  );
end;
$$;

grant execute on function public.rangelab_submit_streak(uuid, text, integer) to authenticated;
grant execute on function public.rangelab_streak_leaderboard(text) to authenticated;
