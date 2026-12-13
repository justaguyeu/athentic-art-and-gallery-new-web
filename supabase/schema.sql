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
-- CLIENT REVIEWS  (home page "What Clients Say")
-- Anyone can SUBMIT a review and it is shown straight away. Keith can hide ("Unpublish"), edit or delete any review in the admin.
-- =====================================================================

create table if not exists public.testimonials (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  company     text not null default '' check (char_length(company) <= 100),   -- business / role shown under the name
  rating      integer not null check (rating between 1 and 5),
  message     text not null check (char_length(btrim(message)) between 10 and 1000),
  photo_path  text check (photo_path is null or photo_path ~ '^photos/[A-Za-z0-9._-]{1,120}$'),  -- file in the testimonial-photos bucket
  photo_url   text check (photo_url is null or photo_url ~ '^(images/|https://)'),               -- only used by the reviews that shipped with the site
  status      text not null default 'approved' check (status in ('pending', 'approved')),
  created_at  timestamptz not null default now()
);
alter table public.testimonials alter column status set default 'approved';
update public.testimonials set status = 'approved' where status = 'pending';

create index if not exists testimonials_status_created_idx on public.testimonials (status, created_at desc);

-- The six reviews that were already on the site (only added when the table is empty).
insert into public.testimonials (name, company, rating, message, photo_url, status, created_at)
select * from (values
  ('Grace M.',  'Retail Boutique Owner', 5, $q$Ordered 300 branded handle bags and they matched our logo colours exactly. Fast, clean, no back-and-forth.$q$,                              'images/testimonials/testimonial-1.jpg', 'approved', timestamptz '2026-01-06 09:00+03'),
  ('Kelvin O.', 'Events Company',        5, $q$Their banners and signage have covered three of our expos now. Colours still look sharp after a full rainy season.$q$,                      'images/testimonials/testimonial-2.jpg', 'approved', timestamptz '2026-01-05 09:00+03'),
  ('Fatuma R.', 'Small Business Owner',  5, $q$I only needed 12 t-shirts for a team retreat and they still gave it the same attention as a bulk order.$q$,                                 'images/testimonials/testimonial-3.jpg', 'approved', timestamptz '2026-01-04 09:00+03'),
  ('James P.',  'Fleet Manager',         5, $q$Custom wheel covers for our whole delivery fleet - durable, consistent, and delivered ahead of schedule.$q$,                                 'images/testimonials/testimonial-4.jpg', 'approved', timestamptz '2026-01-03 09:00+03'),
  ('Neema T.',  'Art Collector',         5, $q$Bought a canvas print with the wooden frame option straight from their gallery page. Beautifully finished.$q$,                              'images/testimonials/testimonial-5.jpg', 'approved', timestamptz '2026-01-02 09:00+03'),
  ('Brian K.',  'Startup Founder',       5, $q$They built our brand identity and website after printing our launch merch. Having one team handle both was genuinely easier.$q$,            'images/testimonials/testimonial-6.jpg', 'approved', timestamptz '2026-01-01 09:00+03')
) as seed(name, company, rating, message, photo_url, status, created_at)
where not exists (select 1 from public.testimonials);

alter table public.testimonials enable row level security;

drop policy if exists "public read approved reviews" on public.testimonials;
drop policy if exists "public submit review"         on public.testimonials;
drop policy if exists "admin manage reviews"         on public.testimonials;

-- Visitors only ever SEE approved reviews...
create policy "public read approved reviews" on public.testimonials
  for select to anon, authenticated using (status = 'approved');
-- ...and can only ADD a published one (they can't set a photo link, or change/delete anything).
create policy "public submit review" on public.testimonials
  for insert to anon with check (status = 'approved' and photo_url is null);
-- Keith (the signed-in admin) can see, edit, approve and delete everything.
create policy "admin manage reviews" on public.testimonials
  for all to authenticated using (true) with check (true);

grant select, insert on public.testimonials to anon;
grant select, insert, update, delete on public.testimonials to authenticated;

-- Photos that reviewers attach: small public bucket, 2 MB max, images only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('testimonial-photos', 'testimonial-photos', true, 2097152,
        array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = true,
      file_size_limit = 2097152,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "review photos upload"        on storage.objects;
drop policy if exists "review photos admin select"  on storage.objects;
drop policy if exists "review photos admin update"  on storage.objects;
drop policy if exists "review photos admin delete"  on storage.objects;

-- Anyone may UPLOAD into photos/ (that's how a visitor attaches their picture); nobody but Keith can list, replace or delete.
create policy "review photos upload" on storage.objects
  for insert to anon, authenticated
  with check (bucket_id = 'testimonial-photos' and name ~ '^photos/[A-Za-z0-9._-]{1,120}$');
create policy "review photos admin select" on storage.objects
  for select to authenticated using (bucket_id = 'testimonial-photos');
create policy "review photos admin update" on storage.objects
  for update to authenticated using (bucket_id = 'testimonial-photos') with check (bucket_id = 'testimonial-photos');
create policy "review photos admin delete" on storage.objects
  for delete to authenticated using (bucket_id = 'testimonial-photos');

-- =====================================================================
-- After running this:
--  1. Authentication → Providers → Email: turn OFF "Allow new users to sign up"
--     (so only users YOU create can ever log in and edit).
--  2. Authentication → Users → Add user → create Keith's email + password.
--  3. Project Settings → API: copy the Project URL and the "anon public" key
--     into js/supabase-config.js.
-- =====================================================================
