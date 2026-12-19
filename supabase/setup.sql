-- CanDo accounts: run this once in your Supabase project's SQL editor.
-- The server only stores encrypted data: each device's sync copy, and the account's data key
-- wrapped with a key derived from the user's password (which never leaves the phone).

create table if not exists public.sync_keys (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  key_id text not null,
  wrapped_key text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.sync_files (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  device_id text not null,
  key_id text not null,
  data text not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, device_id)
);

-- Signed-in users may use the tables (newer Supabase projects don't grant this automatically);
-- row-level security below still limits each user to their own rows. Signed-out visitors get nothing.
grant select, insert, update, delete on public.sync_keys, public.sync_files to authenticated;
revoke all on public.sync_keys, public.sync_files from anon;

-- Row-level security: every user sees and changes only their own rows.
alter table public.sync_keys enable row level security;
alter table public.sync_files enable row level security;

drop policy if exists "own key" on public.sync_keys;
create policy "own key" on public.sync_keys for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists "own files" on public.sync_files;
create policy "own files" on public.sync_files for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- updated_at is set by the server, so devices can tell which copies changed.
create or replace function public.cando_touch() returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists touch_sync_files on public.sync_files;
create trigger touch_sync_files before insert or update on public.sync_files
  for each row execute function public.cando_touch();

drop trigger if exists touch_sync_keys on public.sync_keys;
create trigger touch_sync_keys before insert or update on public.sync_keys
  for each row execute function public.cando_touch();

-- "Delete account" in the app: removes the user, and with it (cascade) all their sync data.
create or replace function public.delete_account() returns void
  language sql security definer set search_path = '' as $$
  delete from auth.users where id = auth.uid();
$$;

revoke execute on function public.delete_account() from public, anon;
grant execute on function public.delete_account() to authenticated;
