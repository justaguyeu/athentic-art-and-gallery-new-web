-- =====================================================================
-- Authentic Art & Gallery — Supabase setup (Keith's page, projects, prices and the team)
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

-- The team shown on the home page ("Our Team") and on each member's page.
-- Keith's own page (keith-joachim.html) reads his bio and portrait from his row here.
create table if not exists public.team_members (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique,            -- used in the page address, e.g. team-member.html?slug=magreth
  name        text not null,
  role        text not null default '',
  bio         text not null default '',
  photo_path  text,                            -- storage path inside the bucket
  instagram   text,                            -- full links (https://...)
  behance     text,
  linkedin    text,
  github      text,
  whatsapp    text,                            -- phone number with country code, e.g. 255756414824
  email       text,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now()
);

-- The three people on the team today. Run again safely: existing rows are left alone.
insert into public.team_members (slug, name, role, instagram, behance, sort_order) values
  ('keith-joachim', 'Keith Joachim', 'CEO & Founder',
     'https://www.instagram.com/keith_j.j/', 'https://www.behance.net/keithjoachim', 0)
on conflict (slug) do nothing;
insert into public.team_members (slug, name, role, sort_order) values
  ('justaguy', 'JustAGuy', 'Developer & Partner', 1),
  ('magreth',  'Magreth',  'Sales Manager',       2)
on conflict (slug) do nothing;

-- If an earlier version of this setup saved Keith's bio/portrait in keith_profile, carry them over.
do $$
begin
  if to_regclass('public.keith_profile') is not null then
    update public.team_members t
       set bio = p.bio, photo_path = p.photo_path
      from public.keith_profile p
     where t.slug = 'keith-joachim' and p.id = 1 and t.bio = '' and t.photo_path is null;
  end if;
end $$;

-- ---------- Row Level Security ----------
-- Everyone can READ (the public page). Only a signed-in user can WRITE.

alter table public.keith_projects enable row level security;
alter table public.keith_prices   enable row level security;
alter table public.team_members   enable row level security;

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

drop policy if exists "public read team" on public.team_members;
drop policy if exists "admin insert team" on public.team_members;
drop policy if exists "admin update team" on public.team_members;
drop policy if exists "admin delete team" on public.team_members;
create policy "public read team" on public.team_members
  for select using (true);
create policy "admin insert team" on public.team_members
  for insert to authenticated with check (true);
create policy "admin update team" on public.team_members
  for update to authenticated using (true) with check (true);
-- Keith's own row can never be deleted (his page depends on it); everyone else can be removed.
create policy "admin delete team" on public.team_members
  for delete to authenticated using (slug <> 'keith-joachim');

-- Explicit grants (newer Supabase projects don't always expose new tables automatically)
grant select on public.keith_projects, public.keith_prices, public.team_members to anon, authenticated;
grant insert, update, delete on public.keith_projects, public.keith_prices, public.team_members to authenticated;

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
