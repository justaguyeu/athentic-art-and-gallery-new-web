-- =====================================================================
-- Keith Joachim page — Supabase setup
-- Run this whole file once in: Supabase Dashboard → SQL Editor → New query
-- =====================================================================

-- ---------- Tables ----------

-- Brand identity projects (name, description, ordered list of image paths)
create table if not exists public.keith_projects (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  description text not null default '',
  images      text[] not null default '{}',   -- storage paths inside the bucket, first = cover
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now()
);

-- Price packages for brand identity work
create table if not exists public.keith_prices (
  id          uuid primary key default gen_random_uuid(),
  title       text not null,
  price       text not null,                  -- free text, e.g. "TSh 350,000" or "From 500,000/-"
  description text not null default '',
  features    text[] not null default '{}',   -- one bullet per entry
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now()
);

-- Single-row profile (bio + portrait). id is always 1.
create table if not exists public.keith_profile (
  id         integer primary key default 1 check (id = 1),
  bio        text not null default '',
  photo_path text,
  updated_at timestamptz not null default now()
);
insert into public.keith_profile (id) values (1) on conflict (id) do nothing;

-- ---------- Row Level Security ----------
-- Everyone can READ (the public page). Only a signed-in user can WRITE.

alter table public.keith_projects enable row level security;
alter table public.keith_prices   enable row level security;
alter table public.keith_profile  enable row level security;

drop policy if exists "public read projects" on public.keith_projects;
drop policy if exists "admin write projects" on public.keith_projects;
create policy "public read projects" on public.keith_projects
  for select using (true);
create policy "admin write projects" on public.keith_projects
  for all to authenticated using (true) with check (true);

drop policy if exists "public read prices" on public.keith_prices;
drop policy if exists "admin write prices" on public.keith_prices;
create policy "public read prices" on public.keith_prices
  for select using (true);
create policy "admin write prices" on public.keith_prices
  for all to authenticated using (true) with check (true);

drop policy if exists "public read profile" on public.keith_profile;
drop policy if exists "admin write profile" on public.keith_profile;
create policy "public read profile" on public.keith_profile
  for select using (true);
create policy "admin write profile" on public.keith_profile
  for all to authenticated using (true) with check (true);

-- Explicit grants (newer Supabase projects don't always expose new tables automatically)
grant select on public.keith_projects, public.keith_prices, public.keith_profile to anon, authenticated;
grant insert, update, delete on public.keith_projects, public.keith_prices, public.keith_profile to authenticated;

-- ---------- Image storage ----------
-- Public bucket: anyone can VIEW images through their URL; only a signed-in user can upload/change/delete.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('keith-projects', 'keith-projects', true, 10485760,
        array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = true,
      file_size_limit = 10485760,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "keith images admin select" on storage.objects;
drop policy if exists "keith images admin insert" on storage.objects;
drop policy if exists "keith images admin update" on storage.objects;
drop policy if exists "keith images admin delete" on storage.objects;

create policy "keith images admin select" on storage.objects
  for select to authenticated using (bucket_id = 'keith-projects');
create policy "keith images admin insert" on storage.objects
  for insert to authenticated with check (bucket_id = 'keith-projects');
create policy "keith images admin update" on storage.objects
  for update to authenticated using (bucket_id = 'keith-projects') with check (bucket_id = 'keith-projects');
create policy "keith images admin delete" on storage.objects
  for delete to authenticated using (bucket_id = 'keith-projects');

-- =====================================================================
-- After running this:
--  1. Authentication → Providers → Email: turn OFF "Allow new users to sign up"
--     (so only users YOU create can ever log in and edit).
--  2. Authentication → Users → Add user → create Keith's email + password.
--  3. Project Settings → API: copy the Project URL and the "anon public" key
--     into js/supabase-config.js.
-- =====================================================================
