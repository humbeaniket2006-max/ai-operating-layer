-- Company Brain: people and cards on the org tree, and the rule that decides who sees a card.
-- Safe to run more than once.
--
-- The role that runs this file owns the tables, so row level security doesn't filter its queries. Cards are
-- read for a person as orgroot_reader instead (asPerson in lib/brain.ts), which can only read cards.

-- The company root. The empty path is above every other path.
insert into teams (path, name) values ('', 'Company') on conflict (path) do nothing;

-- Roles belong to the whole Postgres server, not to one database: orgroot_reader may already exist, and
-- another database may be creating it right now. Becoming the role is the test, because in Postgres 16 and
-- later a member may still lack the right to do that.
do $$
begin
  begin
    create role orgroot_reader nologin;
  exception when duplicate_object or unique_violation or insufficient_privilege then null;
  end;
  begin
    set local role orgroot_reader;
    reset role;
  exception when insufficient_privilege or invalid_parameter_value then
    grant orgroot_reader to current_user;
  end;
exception when insufficient_privilege or undefined_object then
  raise exception 'role orgroot_reader is missing or not granted' using errcode = 'OR006'; -- ORG-CFG-006
end $$;

create table if not exists people (
  id         bigint      generated always as identity primary key,
  name       text        not null,
  path       ltree       not null references teams (path),
  level      smallint    not null check (level between 1 and 5),
  status     text        not null default 'active' check (status in ('active', 'notice', 'exited')),
  created_at timestamptz not null default now()
);

create table if not exists cards (
  id          bigint      generated always as identity primary key,
  path        ltree       not null references teams (path), -- never "on delete set": a card must not move up the tree
  label       text        not null check (label in ('public', 'basic', 'internal', 'confidential', 'restricted')),
  shared_with ltree[]     not null default '{}',
  title       text        not null,
  body        text        not null,
  owner_id    bigint      references people (id) on delete set null,
  valid_until date,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

alter table people enable row level security;
alter table cards  enable row level security;

-- May the person in orgroot.person_id see a card? False without a person. Runs as the owner, because
-- orgroot_reader can't read people. "extensions" is where Supabase may keep ltree.
create or replace function card_visible(card_path ltree, card_label text, card_shared ltree[]) returns boolean
language sql stable security definer set search_path = pg_catalog, public, extensions, pg_temp as $$
  select exists (
    select from people p
    where p.id = nullif(current_setting('orgroot.person_id', true), '')::bigint
      and p.status <> 'exited'
      -- On the person's path or above it, shared with it, or below a manager.
      and (card_path @> p.path or card_shared @> p.path or (p.level = 5 and p.path @> card_path))
      -- Level 1 reads public, 5 reads restricted. Notice stops at internal.
      and array_position(array['public', 'basic', 'internal', 'confidential', 'restricted'], card_label)
          <= case p.status when 'notice' then least(p.level, 3) else p.level end
      -- Restricted cards go to managers at or above the card, never down the tree or sideways.
      and (card_label <> 'restricted' or p.path @> card_path)
  )
$$;
revoke execute on function card_visible(ltree, text, ltree[]) from public;
grant execute on function card_visible(ltree, text, ltree[]) to orgroot_reader;

drop policy if exists cards_read on cards;
create policy cards_read on cards for select to orgroot_reader using (card_visible(path, label, shared_with));
grant select on cards to orgroot_reader;
