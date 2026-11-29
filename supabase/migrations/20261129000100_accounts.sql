create table public.rangelab_profiles (
  account_id uuid primary key references auth.users (id) on delete cascade,
  preferences jsonb not null default '{}' check (jsonb_typeof(preferences) = 'object')
);

create table public.rangelab_hands (
  account_id uuid not null references auth.users (id) on delete cascade,
  sequence bigint generated always as identity,
  site text not null check (site in ('PokerStars', 'GGPoker', 'ACR / WPN', 'Ignition / Bovada', '888poker', 'PartyPoker', 'PokerNow', 'Standard')),
  hand_id text not null check (hand_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  import_version integer not null default 0 check (import_version >= 0),
  record jsonb not null,
  primary key (account_id, site, hand_id),
  check (
    jsonb_typeof(record) = 'object'
    and octet_length(record::text) <= 4096
    and record ?& array['id', 'site', 'heroName', 'heroCards', 'board', 'streetReached', 'netBB']
    and record->>'id' = hand_id and record->>'site' = site
    and coalesce(record->>'source', 'import') = 'import'
    and jsonb_typeof(record->'heroName') = 'string'
    and jsonb_typeof(record->'heroCards') = 'array'
    and jsonb_typeof(record->'board') = 'array'
    and jsonb_typeof(record->'netBB') = 'number'
    and record - array[
      'id', 'site', 'source', 'heroName', 'players', 'bb', 'heroPosition', 'opponentPosition',
      'heroCards', 'board', 'streetReached', 'practiceSpots', 'tournament', 'vpip', 'pfr', 'limp',
      'rfiOpp', 'rfiAttempt', 'threeBetOpp', 'threeBetAttempt', 'foldTo3BetOpp', 'foldTo3Bet',
      'bbDefendOpp', 'bbFolded', 'sawFlop', 'cbetOpp', 'cbetAttempt', 'foldToCbetOpp',
      'foldToCbet', 'turnBarrelOpp', 'turnBarrelAttempt', 'wtsd', 'wsdWon', 'potBB',
      'heroStartStackBB', 'effectiveStackBB', 'netBB', 'postflopBetsRaises', 'postflopCalls', 'importVersion'
    ] = '{}'::jsonb
  )
);

create index rangelab_hands_account_sequence on public.rangelab_hands (account_id, sequence);

create table public.rangelab_import_files (
  account_id uuid not null references auth.users (id) on delete cascade,
  site text not null check (site in ('PokerStars', 'GGPoker', 'ACR / WPN', 'Ignition / Bovada', '888poker', 'PartyPoker', 'PokerNow', 'Standard')),
  name text not null check (char_length(trim(name)) between 1 and 255 and position('/' in name) = 0 and position(chr(92) in name) = 0),
  count integer not null check (count > 0),
  primary key (account_id, site, name)
);

alter table public.rangelab_profiles enable row level security;
alter table public.rangelab_hands enable row level security;
alter table public.rangelab_import_files enable row level security;

revoke all on public.rangelab_profiles, public.rangelab_hands, public.rangelab_import_files from public, anon, authenticated;
grant select, insert, update on public.rangelab_profiles to authenticated;
grant select, insert, update, delete on public.rangelab_hands, public.rangelab_import_files to authenticated;

create policy rangelab_own_profile on public.rangelab_profiles for all to authenticated
  using ((select auth.uid()) = account_id) with check ((select auth.uid()) = account_id);
create policy rangelab_own_hands on public.rangelab_hands for all to authenticated
  using ((select auth.uid()) = account_id) with check ((select auth.uid()) = account_id);
create policy rangelab_own_import_files on public.rangelab_import_files for all to authenticated
  using ((select auth.uid()) = account_id) with check ((select auth.uid()) = account_id);

create function public.rangelab_save_preferences(expected_account uuid, changes jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare saved jsonb;
begin
  if auth.uid() is null or auth.uid() is distinct from expected_account then
    raise insufficient_privilege using message = 'The active RangeLab account changed.';
  end if;
  if jsonb_typeof(changes) is distinct from 'object' or octet_length(changes::text) > 1024
    or changes - array['skillLevel', 'source', 'sources', 'onboardingCompleted', 'basicsCompleted'] <> '{}'::jsonb then
    raise invalid_parameter_value using message = 'Invalid RangeLab preferences.';
  end if;
  insert into public.rangelab_profiles (account_id, preferences) values (expected_account, changes)
  on conflict (account_id) do update set preferences = rangelab_profiles.preferences || excluded.preferences
  returning preferences into saved;
  return saved;
end;
$$;

create function public.rangelab_save_imports(expected_account uuid, hands jsonb, files jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if auth.uid() is null or auth.uid() is distinct from expected_account then
    raise insufficient_privilege using message = 'The active RangeLab account changed.';
  end if;
  if jsonb_typeof(hands) is distinct from 'array' or jsonb_typeof(files) is distinct from 'array' then
    raise invalid_parameter_value using message = 'Expected parsed hands and file labels.';
  end if;
  if jsonb_array_length(hands) > 75 or jsonb_array_length(files) > 75
    or octet_length(hands::text) + octet_length(files::text) > 262144 then
    raise invalid_parameter_value using message = 'RangeLab import batch is too large.';
  end if;
  insert into public.rangelab_hands (account_id, site, hand_id, import_version, record)
  select expected_account, item->>'site', item->>'id', coalesce((item->>'importVersion')::integer, 0), item
  from jsonb_array_elements(hands) as batch(item)
  on conflict (account_id, site, hand_id) do update
    set import_version = excluded.import_version, record = excluded.record
    where excluded.import_version >= rangelab_hands.import_version and excluded.record <> rangelab_hands.record;

  insert into public.rangelab_import_files (account_id, site, name, count)
  select expected_account, item->>'site', item->>'name', (item->>'count')::integer
  from jsonb_array_elements(files) as batch(item)
  on conflict (account_id, site, name) do update set count = excluded.count;
end;
$$;

create function public.rangelab_clear_history(expected_account uuid)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if auth.uid() is null or auth.uid() is distinct from expected_account then
    raise insufficient_privilege using message = 'The active RangeLab account changed.';
  end if;
  delete from public.rangelab_hands where account_id = expected_account;
  delete from public.rangelab_import_files where account_id = expected_account;
end;
$$;

revoke all on function public.rangelab_save_preferences(uuid, jsonb),
  public.rangelab_save_imports(uuid, jsonb, jsonb), public.rangelab_clear_history(uuid) from public, anon, authenticated;
grant execute on function public.rangelab_save_preferences(uuid, jsonb),
  public.rangelab_save_imports(uuid, jsonb, jsonb), public.rangelab_clear_history(uuid) to authenticated;
