create extension if not exists pgcrypto;

create table if not exists public.news (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 1 and 180),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  summary text not null default '',
  body text not null default '',
  image_url text,
  author_name text not null default 'HMI Komisariat Unbaja',
  status text not null default 'draft' check (status in ('draft', 'pending', 'scheduled', 'published', 'archived')),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 1 and 180),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  description text not null default '',
  location text,
  starts_at timestamptz not null,
  ends_at timestamptz,
  image_url text,
  status text not null default 'upcoming' check (status in ('upcoming', 'ongoing', 'completed', 'cancelled')),
  registration_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or ends_at >= starts_at)
);

create index if not exists news_publication_idx on public.news (published_at desc) where status = 'published';
create index if not exists events_start_idx on public.events (starts_at);

alter table public.news enable row level security;
alter table public.events enable row level security;

drop policy if exists "Published news is publicly readable" on public.news;
create policy "Published news is publicly readable" on public.news
  for select to anon, authenticated
  using (status = 'published' and published_at <= now());

drop policy if exists "Upcoming public events are readable" on public.events;
create policy "Upcoming public events are readable" on public.events
  for select to anon, authenticated
  using (status in ('upcoming', 'ongoing', 'completed') and starts_at >= now() - interval '30 days');
