-- Chaya Calicut: table for spot suggestions sent from the app.
-- Paste all of this into Supabase > SQL Editor and click Run. Running it twice is safe.

create table if not exists public.suggestions (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  name        text not null check (char_length(name) between 2 and 80),
  category    text not null default 'tea' check (category in ('tea', 'cafe')),
  lat         double precision not null check (lat between 11.0 and 11.6),   -- around Kozhikode
  lng         double precision not null check (lng between 75.6 and 76.1),
  area        text check (char_length(area) <= 80),
  notes       text check (char_length(notes) <= 300),
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected'))
);

-- Added later: the shop's Google Maps link (optional)
alter table public.suggestions add column if not exists gmaps text check (char_length(gmaps) <= 500);

-- Row Level Security: visitors may only ADD a pending suggestion.
-- They can't read, change or delete anything.
alter table public.suggestions enable row level security;

drop policy if exists "Anyone can suggest a spot" on public.suggestions;
create policy "Anyone can suggest a spot"
  on public.suggestions
  for insert
  to anon
  with check (status = 'pending');

-- Who may use the table at all (RLS above narrows it further)
revoke all on public.suggestions from anon, authenticated;
grant insert on public.suggestions to anon;
grant select, insert, update, delete on public.suggestions to service_role;

-- Tell the API about the new table right away
notify pgrst, 'reload schema';
