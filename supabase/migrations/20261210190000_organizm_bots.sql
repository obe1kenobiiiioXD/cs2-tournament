begin;

create schema if not exists organizm_bots;
revoke all on schema organizm_bots from public, anon, authenticated;

create table if not exists organizm_bots.codes (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  platform text not null check (platform in ('telegram', 'discord')),
  code_hash bytea not null unique,
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null,
  primary key (profile_id, platform)
);

create table if not exists organizm_bots.links (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  platform text not null check (platform in ('telegram', 'discord')),
  external_id text not null check (external_id ~ '^[1-9][0-9]{0,20}$'),
  subscribed boolean not null default false,
  unique (profile_id, platform),
  unique (platform, external_id)
);

create table if not exists organizm_bots.reminders (
  link_id uuid not null references organizm_bots.links(id) on delete cascade,
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  starts_at timestamptz not null,
  next_attempt_at timestamptz not null default now(),
  claim_token uuid,
  finished boolean not null default false,
  primary key (link_id, tournament_id)
);

create index if not exists bot_reminders_pending on organizm_bots.reminders (next_attempt_at) where not finished;
create index if not exists bot_tournaments_upcoming on public.tournaments (starts_at)
  where status = 'published' and stage in ('registration', 'closed');

alter table organizm_bots.codes enable row level security;
alter table organizm_bots.links enable row level security;
alter table organizm_bots.reminders enable row level security;
revoke all on all tables in schema organizm_bots from public, anon, authenticated;

create or replace function public.bot_links()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(platform, subscribed), '{}'::jsonb)
  from organizm_bots.links where profile_id = (select auth.uid())
$$;

create or replace function public.bot_link_code(p_platform text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  account uuid := auth.uid();
  code text := replace(gen_random_uuid()::text, '-', '');
begin
  if p_platform is null or p_platform not in ('telegram', 'discord') then
    raise exception 'Выберите Telegram или Discord';
  end if;
  if not exists (select 1 from public.profiles where id = account and not is_banned) then
    raise exception 'Войдите через Steam с действующим аккаунтом';
  end if;
  if exists (select 1 from organizm_bots.links where profile_id = account and platform = p_platform) then
    raise exception 'Сначала отключите текущий аккаунт';
  end if;
  insert into organizm_bots.codes (profile_id, platform, code_hash, expires_at)
  values (account, p_platform, sha256(convert_to(code, 'UTF8')), now() + interval '10 minutes')
  on conflict (profile_id, platform) do update
    set code_hash = excluded.code_hash, issued_at = now(), expires_at = excluded.expires_at
    where organizm_bots.codes.issued_at <= now() - interval '10 seconds';
  if not found then raise exception 'Подождите 10 секунд перед повторным запросом'; end if;
  return code;
end;
$$;

create or replace function public.bot_unlink(p_platform text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from organizm_bots.codes where profile_id = (select auth.uid()) and platform = p_platform;
  delete from organizm_bots.links where profile_id = (select auth.uid()) and platform = p_platform;
end;
$$;

create or replace function public._bot_verify(p_platform text, p_external_id text, p_code text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  account uuid;
begin
  if p_code is null or p_code !~ '^[0-9a-f]{32}$' then return 'invalid'; end if;
  delete from organizm_bots.codes c using public.profiles p
    where c.profile_id = p.id and not p.is_banned
      and c.platform = p_platform and c.expires_at > now()
      and c.code_hash = sha256(convert_to(p_code, 'UTF8'))
    returning c.profile_id into account;
  if account is null then return 'invalid'; end if;

  insert into organizm_bots.links (profile_id, platform, external_id)
    values (account, p_platform, p_external_id) on conflict do nothing;
  if not found then return 'linked_elsewhere'; end if;
  return 'linked';
end;
$$;

create or replace function public._bot_subscription(p_platform text, p_external_id text, p_enabled boolean)
returns boolean language sql security definer set search_path = '' as $$
  with changed as (
    update organizm_bots.links l set subscribed = p_enabled
    where l.platform = p_platform and l.external_id = p_external_id
      and exists (select 1 from public.profiles p where p.id = l.profile_id and not p.is_banned)
    returning 1
  ) select exists (select 1 from changed)
$$;

create or replace function public._bot_claim_reminders()
returns table (link_id uuid, tournament_id uuid, starts_at timestamptz, title text,
  platform text, external_id text, claim_token uuid)
language plpgsql security definer set search_path = '' as $$
begin
  delete from organizm_bots.codes where expires_at <= now();
  delete from organizm_bots.reminders r where r.starts_at < now() - interval '7 days';

  insert into organizm_bots.reminders (link_id, tournament_id, starts_at)
  select l.id, t.id, t.starts_at from public.tournaments t
  cross join organizm_bots.links l
  join public.profiles p on p.id = l.profile_id and not p.is_banned
  where t.status = 'published' and t.stage in ('registration', 'closed')
    and t.starts_at > now() and t.starts_at <= now() + interval '1 hour'
    and l.subscribed
  on conflict on constraint reminders_pkey do update set
    starts_at = excluded.starts_at, next_attempt_at = now(), claim_token = null
    where not organizm_bots.reminders.finished
      and organizm_bots.reminders.starts_at <> excluded.starts_at;

  return query
    with ready as (
      select r.link_id, r.tournament_id from organizm_bots.reminders r
      join public.tournaments t on t.id = r.tournament_id and t.starts_at = r.starts_at
      join organizm_bots.links l on l.id = r.link_id and l.subscribed
      join public.profiles p on p.id = l.profile_id and not p.is_banned
      where not r.finished and r.next_attempt_at <= now()
        and t.starts_at > now() and t.starts_at <= now() + interval '1 hour'
        and t.status = 'published' and t.stage in ('registration', 'closed')
      order by r.starts_at, r.next_attempt_at, r.link_id
      for update of r skip locked limit 25
    ), claimed as (
      update organizm_bots.reminders r
      set claim_token = gen_random_uuid(), next_attempt_at = now() + interval '5 minutes'
      from ready where (r.link_id, r.tournament_id) = (ready.link_id, ready.tournament_id)
      returning r.link_id, r.tournament_id, r.starts_at, r.claim_token
    )
    select c.link_id, c.tournament_id, c.starts_at, t.title, l.platform, l.external_id, c.claim_token
    from claimed c join public.tournaments t on t.id = c.tournament_id
    join organizm_bots.links l on l.id = c.link_id;
end;
$$;

create or replace function public._bot_finish_reminder(p_link_id uuid, p_tournament_id uuid, p_claim_token uuid, p_result text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_result is null or p_result not in ('sent', 'retry', 'blocked') then
    raise exception 'Invalid reminder result';
  end if;
  update organizm_bots.reminders r set claim_token = null, finished = p_result <> 'retry',
    next_attempt_at = now() + interval '5 minutes'
    where r.link_id = p_link_id and r.tournament_id = p_tournament_id and r.claim_token = p_claim_token;
  if found and p_result = 'blocked' then
    update organizm_bots.links set subscribed = false where id = p_link_id;
  end if;
end;
$$;

revoke all on function public.bot_links(), public.bot_link_code(text), public.bot_unlink(text) from public, anon, authenticated;
grant execute on function public.bot_links(), public.bot_link_code(text), public.bot_unlink(text) to authenticated;
revoke all on function public._bot_verify(text, text, text), public._bot_subscription(text, text, boolean),
  public._bot_claim_reminders(), public._bot_finish_reminder(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public._bot_verify(text, text, text), public._bot_subscription(text, text, boolean),
  public._bot_claim_reminders(), public._bot_finish_reminder(uuid, uuid, uuid, text) to service_role;

commit;
