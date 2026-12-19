-- Цветочки v6. Выполните в SQL Editor отдельного проекта Supabase.
begin;
insert into storage.buckets (id,name,public,file_size_limit)
values ('flowers-v6','flowers-v6',false,5242880)
on conflict (id) do nothing;
do $$
begin
 if exists(select from storage.buckets where id='flowers-v6' and public)
 then raise exception 'flowers-v6 must be private'; end if;
end $$;

create table if not exists public.flower_backups (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 created_at timestamptz not null default now(),
 plant_count integer not null check(plant_count>=0),
 bytes bigint not null check(bytes>=0),
 checksum text not null check(checksum ~ '^[0-9a-f]{64}$'),
 manifest text not null check(octet_length(manifest)<=12000000)
);
create index if not exists flower_backups_by_owner on public.flower_backups(owner_id,created_at desc);
alter table public.flower_backups enable row level security;
revoke all on public.flower_backups from public, anon, authenticated;
grant select,insert(plant_count,bytes,checksum,manifest) on public.flower_backups to authenticated;
drop policy if exists flowers_v6_read on public.flower_backups;
drop policy if exists flowers_v6_create on public.flower_backups;
create policy flowers_v6_read on public.flower_backups for select to authenticated
 using (owner_id=(select auth.uid()));
create policy flowers_v6_create on public.flower_backups for insert to authenticated
 with check (owner_id=(select auth.uid()));

drop policy if exists flowers_v6_files_read on storage.objects;
drop policy if exists flowers_v6_files_create on storage.objects;
create policy flowers_v6_files_read on storage.objects for select to authenticated
 using (bucket_id='flowers-v6' and (storage.foldername(name))[1]=(select auth.uid()::text));
create policy flowers_v6_files_create on storage.objects for insert to authenticated
 with check (bucket_id='flowers-v6' and name ~ ('^'||(select auth.uid()::text)||'/[0-9a-f]{64}$'));

-- Запрос видит только файлы текущего пользователя. Имена частей совпадают с SHA-256.
create or replace function public.flower_missing(hashes text[])
returns text[] language sql stable security definer set search_path=''
as $$
 select array(
  select distinct h from unnest(hashes) h
  where h ~ '^[0-9a-f]{64}$' and not exists(
   select 1 from storage.objects o where o.bucket_id='flowers-v6'
    and o.name=(select auth.uid()::text)||'/'||h
  )
 )
$$;
revoke all on function public.flower_missing(text[]) from public, anon;
grant execute on function public.flower_missing(text[]) to authenticated;

-- Только завершённые версии попадают в историю.
create or replace function public.flower_check_backup()
returns trigger language plpgsql security invoker set search_path=''
as $$
declare
 doc jsonb := new.manifest::jsonb;
 pieces text[];
begin
 if jsonb_typeof(doc->'chunks') is distinct from 'array' or
    jsonb_typeof(doc->'data') is distinct from 'string' then
   raise exception 'Invalid backup'; 
 end if;
 pieces := array(select jsonb_array_elements_text(doc->'chunks'));
 if exists(select from unnest(pieces) h where h is null or h !~ '^[0-9a-f]{64}$')
    or cardinality(public.flower_missing(pieces))>0 then
    raise exception 'Incomplete backup';
 end if;
 return new;
end $$;
revoke all on function public.flower_check_backup() from public, anon, authenticated;
drop trigger if exists flower_check_backup on public.flower_backups;
create trigger flower_check_backup before insert on public.flower_backups
 for each row execute function public.flower_check_backup();
commit;
