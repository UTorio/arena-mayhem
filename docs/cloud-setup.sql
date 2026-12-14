-- Run this once in the Supabase dashboard: SQL Editor -> New query -> paste the CONTENTS -> Run.
-- (It lives here on purpose and not in supabase/migrations, which Lovable manages.)
--
-- No accounts: anyone who has the game link can read, publish and delete shared weapons and maps.
-- Only share the link with people you trust. The public anon key is inside the page, so anyone who opens it can write.

create table if not exists public.weapons (
  id text primary key check (char_length(id) between 1 and 40),
  data jsonb not null check (pg_column_size(data) < 20000),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);

create table if not exists public.maps (
  id text primary key check (char_length(id) between 1 and 40),
  data jsonb not null check (pg_column_size(data) < 200000),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);

alter table public.weapons enable row level security;
alter table public.maps enable row level security;

drop policy if exists "weapons read" on public.weapons;
drop policy if exists "weapons insert" on public.weapons;
drop policy if exists "weapons update" on public.weapons;
drop policy if exists "weapons delete" on public.weapons;
create policy "weapons read" on public.weapons for select to anon, authenticated using (true);
create policy "weapons insert" on public.weapons for insert to anon, authenticated with check (true);
create policy "weapons update" on public.weapons for update to anon, authenticated using (true) with check (true);
create policy "weapons delete" on public.weapons for delete to anon, authenticated using (true);

drop policy if exists "maps read" on public.maps;
drop policy if exists "maps insert" on public.maps;
drop policy if exists "maps update" on public.maps;
drop policy if exists "maps delete" on public.maps;
create policy "maps read" on public.maps for select to anon, authenticated using (true);
create policy "maps insert" on public.maps for insert to anon, authenticated with check (true);
create policy "maps update" on public.maps for update to anon, authenticated using (true) with check (true);
create policy "maps delete" on public.maps for delete to anon, authenticated using (true);

grant select, insert, update, delete on public.weapons, public.maps to anon, authenticated;
