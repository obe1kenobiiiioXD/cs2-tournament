begin;

alter table public.tournaments add column if not exists verified_only boolean not null default false;
alter table public.tournaments add column if not exists verified_platforms text[] not null default '{}';
alter table organizm_bots.links add column if not exists organizer_messages boolean not null default false;

create or replace function public._require_verified_participant()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (
    select 1 from public.tournaments t where t.id = new.tournament_id and t.verified_only
    and (
      (cardinality(t.verified_platforms)=0 and not exists
        (select 1 from organizm_bots.links l where l.profile_id=new.user_id))
      or exists (select 1 from unnest(t.verified_platforms) p(platform) where not exists
        (select 1 from organizm_bots.links l where l.profile_id=new.user_id and l.platform=p.platform))
    )
  ) then
    raise exception 'Для участия нужна указанная в турнире верификация. Привяжите нужный мессенджер в профиле Organizm.';
  end if;
  return new;
end;
$$;
revoke all on function public._require_verified_participant() from public, anon, authenticated;
drop trigger if exists require_verified_participant on public.team_members;
create trigger require_verified_participant before insert or update of user_id, tournament_id on public.team_members
for each row execute function public._require_verified_participant();

create or replace function public._apply_tournament_verification(p_tournament uuid,p jsonb)
returns void language plpgsql set search_path = '' as $$
declare required boolean := coalesce((p->>'verified_only')::boolean,false);
        platforms text[] := '{}';
begin
  if required and p ? 'verified_platforms' then
    if jsonb_typeof(p->'verified_platforms') <> 'array' then raise exception 'Укажите платформы верификации'; end if;
    select coalesce(array_agg(distinct x order by x),'{}') into platforms from jsonb_array_elements_text(p->'verified_platforms') selected(x);
    if not platforms <@ array['telegram','discord']::text[] or array_position(platforms,null) is not null then
      raise exception 'Доступные платформы верификации: Telegram и Discord';
    end if;
  end if;
  update public.tournaments set verified_only=required,verified_platforms=platforms where id=p_tournament;
end;
$$;
revoke all on function public._apply_tournament_verification(uuid,jsonb) from public,anon,authenticated;

create or replace function public.create_tournament_with_verification(p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare tournament_id uuid;
begin
  tournament_id := public.create_tournament(p);
  perform public._apply_tournament_verification(tournament_id,p);
  return tournament_id;
end;
$$;

create or replace function public.update_tournament_with_verification(t uuid, p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.update_tournament(t, p);
  if p ? 'verified_only' then
    perform public._apply_tournament_verification(t,p);
  end if;
end;
$$;

create or replace function public.bot_contact_preferences()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(platform, organizer_messages), '{}'::jsonb)
  from organizm_bots.links where profile_id = (select auth.uid())
$$;

create or replace function public.set_bot_contact_preference(p_platform text, p_enabled boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update organizm_bots.links set organizer_messages = p_enabled
  where profile_id = public._me() and platform = p_platform;
  if not found then raise exception 'Сначала привяжите этот аккаунт'; end if;
end;
$$;

create table if not exists organizm_bots.team_notices (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  organizer_id uuid not null references public.profiles(id) on delete cascade,
  team_id uuid not null references public.teams(id) on delete cascade,
  message text not null check (char_length(message) between 1 and 600),
  created_at timestamptz not null default now()
);
create index if not exists team_notices_tournament_time on organizm_bots.team_notices(tournament_id, created_at);
create table if not exists organizm_bots.team_notice_deliveries (
  notice_id uuid not null references organizm_bots.team_notices(id) on delete cascade,
  link_id uuid not null references organizm_bots.links(id) on delete cascade,
  retry_at timestamptz not null default now(),
  claim_token uuid,
  finished boolean not null default false,
  primary key (notice_id, link_id)
);
create index if not exists team_notice_pending on organizm_bots.team_notice_deliveries(retry_at) where not finished;
alter table organizm_bots.team_notices enable row level security;
alter table organizm_bots.team_notice_deliveries enable row level security;
revoke all on organizm_bots.team_notices, organizm_bots.team_notice_deliveries from public, anon, authenticated;

create or replace function public.contact_tournament_team(p_tournament uuid, p_team uuid, p_message text, p_member uuid default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare sender uuid := public._me(); new_notice_id uuid; queued integer;
begin
  if not exists (select 1 from public.tournaments t where t.id = p_tournament and t.organizer_id = sender and t.status = 'published') then
    raise exception 'Писать участникам может организатор опубликованного турнира';
  end if;
  if not exists (select 1 from public.teams t where t.id = p_team and t.tournament_id = p_tournament)
    or (p_member is not null and not exists (select 1 from public.team_members m where m.team_id = p_team and m.user_id = p_member)) then
    raise exception 'Команда или участник не найдены в этом турнире';
  end if;
  if p_message is null or char_length(btrim(p_message)) not between 1 and 600 then raise exception 'Введите сообщение до 600 символов'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_tournament::text,0));
  if (select count(*) from organizm_bots.team_notices n where n.tournament_id=p_tournament and n.created_at > now() - interval '1 hour') >= 12 then
    raise exception 'Лимит сообщений для этого турнира исчерпан. Попробуйте позже.';
  end if;
  insert into organizm_bots.team_notices (tournament_id, organizer_id, team_id, message)
    values (p_tournament, sender, p_team, btrim(p_message)) returning id into new_notice_id;
  insert into organizm_bots.team_notice_deliveries (notice_id, link_id)
    select new_notice_id, candidates.id from (
      select distinct on (m.user_id) l.id
      from public.team_members m
      join public.profiles p on p.id=m.user_id and not p.is_banned
      join organizm_bots.links l on l.profile_id=m.user_id and l.organizer_messages
      where m.team_id=p_team and m.user_id<>sender and (p_member is null or m.user_id=p_member)
      order by m.user_id, case when l.platform='telegram' then 0 else 1 end
    ) candidates;
  get diagnostics queued = row_count;
  if queued = 0 then
    delete from organizm_bots.team_notices n where n.id=new_notice_id;
  end if;
  return queued;
end;
$$;

create or replace function public._bot_claim_team_notices()
returns table (notice_id uuid, link_id uuid, tournament_id uuid, title text, message text, platform text, external_id text, claim_token uuid)
language plpgsql security definer set search_path = '' as $$
begin
  delete from organizm_bots.team_notices n where n.created_at < now() - interval '24 hours';
  return query
    with ready as (
      select d.notice_id,d.link_id from organizm_bots.team_notice_deliveries d
      join organizm_bots.team_notices n on n.id=d.notice_id
      join public.tournaments t on t.id=n.tournament_id and t.organizer_id=n.organizer_id and t.status='published'
      join organizm_bots.links l on l.id=d.link_id and l.organizer_messages
      join public.profiles p on p.id=l.profile_id and not p.is_banned
      join public.team_members m on m.team_id=n.team_id and m.user_id=l.profile_id
      where not d.finished and d.retry_at<=now()
      order by d.retry_at,n.created_at
      for update of d skip locked limit 25
    ), claimed as (
      update organizm_bots.team_notice_deliveries d set claim_token=gen_random_uuid(),retry_at=now()+interval '5 minutes'
      from ready where (d.notice_id,d.link_id)=(ready.notice_id,ready.link_id)
      returning d.notice_id,d.link_id,d.claim_token
    )
    select c.notice_id,c.link_id,n.tournament_id,t.title,n.message,l.platform,l.external_id,c.claim_token
    from claimed c join organizm_bots.team_notices n on n.id=c.notice_id
    join public.tournaments t on t.id=n.tournament_id join organizm_bots.links l on l.id=c.link_id;
end;
$$;

create or replace function public._bot_finish_team_notice(p_notice_id uuid,p_link_id uuid,p_claim_token uuid,p_result text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_result is null or p_result not in ('sent','retry','blocked') then raise exception 'Invalid delivery result'; end if;
  update organizm_bots.team_notice_deliveries d set finished=p_result<>'retry',claim_token=null,retry_at=now()+interval '5 minutes'
    where d.notice_id=p_notice_id and d.link_id=p_link_id and d.claim_token=p_claim_token;
  if found and p_result='blocked' then update organizm_bots.links set organizer_messages=false where id=p_link_id; end if;
end;
$$;

revoke all on function public.create_tournament_with_verification(jsonb),public.update_tournament_with_verification(uuid,jsonb),
  public.bot_contact_preferences(),public.set_bot_contact_preference(text,boolean),public.contact_tournament_team(uuid,uuid,text,uuid)
from public,anon,authenticated;
grant execute on function public.create_tournament_with_verification(jsonb),public.update_tournament_with_verification(uuid,jsonb),
  public.bot_contact_preferences(),public.set_bot_contact_preference(text,boolean),public.contact_tournament_team(uuid,uuid,text,uuid)
to authenticated;
revoke all on function public._bot_claim_team_notices(),public._bot_finish_team_notice(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public._bot_claim_team_notices(),public._bot_finish_team_notice(uuid,uuid,uuid,text) to service_role;

commit;
