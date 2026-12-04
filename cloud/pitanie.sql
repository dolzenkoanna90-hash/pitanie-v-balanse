begin;
create schema if not exists pitanie_private;
revoke all on schema pitanie_private from public, anon, authenticated;
create table if not exists pitanie_private.diary (
  owner uuid primary key references auth.users(id) on delete cascade,
  revision bigint not null check (revision>0),
  snapshot jsonb not null
);
alter table pitanie_private.diary enable row level security;
revoke all on table pitanie_private.diary from public, anon, authenticated;

create or replace function public.pitanie_diary_read()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); result jsonb;
begin
  if uid is null then raise insufficient_privilege; end if;
  select jsonb_build_object('revision',d.revision,'snapshot',d.snapshot)
  into result from pitanie_private.diary d where d.owner=uid;
  return coalesce(result,'{"revision":0,"snapshot":null}'::jsonb);
end $$;

create or replace function public.pitanie_diary_write(expected bigint, payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); next_revision bigint;
begin
  if uid is null then raise insufficient_privilege; end if;
  if expected is null or expected<0 or payload is null
     or jsonb_typeof(payload) is distinct from 'object'
     or payload->>'format' is distinct from 'pitanie-v-balanse'
     or payload->>'version' is distinct from '1'
     or jsonb_typeof(payload->'diary') is distinct from 'object'
     or octet_length(payload::text)>4000000 then
    raise invalid_parameter_value;
  end if;
  if expected=0 then
    insert into pitanie_private.diary(owner,revision,snapshot) values(uid,1,payload)
    on conflict(owner) do nothing returning revision into next_revision;
  else
    update pitanie_private.diary set revision=revision+1,snapshot=payload
    where owner=uid and revision=expected returning revision into next_revision;
  end if;
  if next_revision is null then return jsonb_build_object('conflict',true); end if;
  return jsonb_build_object('revision',next_revision);
end $$;

create or replace function public.pitanie_diary_delete()
returns boolean language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise insufficient_privilege; end if;
  delete from pitanie_private.diary where owner=uid;
  return true;
end $$;

revoke all on function public.pitanie_diary_read() from public, anon, authenticated;
revoke all on function public.pitanie_diary_write(bigint,jsonb) from public, anon, authenticated;
revoke all on function public.pitanie_diary_delete() from public, anon, authenticated;
grant execute on function public.pitanie_diary_read() to authenticated;
grant execute on function public.pitanie_diary_write(bigint,jsonb) to authenticated;
grant execute on function public.pitanie_diary_delete() to authenticated;
commit;
