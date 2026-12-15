create extension if not exists ltree;

-- Orgroot Server schema. Safe to run more than once. This file may change until the first release.
--
-- Needs: PostgreSQL 13 or newer, the ltree extension available, and a role that owns the database (or
-- has CREATE on it and on schema public). No superuser: ltree is a trusted extension since 13.
--
-- Row level security is on with no policies. The role that runs this file owns the tables and is not
-- affected; any other role sees no rows. On hosts that publish schema public through an HTTP API
-- (Supabase), that keeps these tables private.

create table if not exists teams (
  id    bigint generated always as identity primary key,
  path  ltree  not null unique,
  name  text   not null
);

create table if not exists machines (
  id                 bigint      generated always as identity primary key,
  name               text        not null unique,
  team_id            bigint      references teams (id) on delete set null,
  token_hash         text        not null unique, -- HMAC-SHA256 of the token; the token itself is never stored
  created_at         timestamptz not null default now(),
  revoked_at         timestamptz,
  last_scan_at       timestamptz,
  last_rejected_at   timestamptz,                 -- last upload, if it was rejected; cleared by an accepted one
  last_rejected_code text,
  upload_window_at   timestamptz,                 -- upload limit: start of the current hour window
  upload_count       integer     not null default 0
);

create table if not exists scans (
  id             bigint      generated always as identity primary key,
  machine_id     bigint      not null references machines (id) on delete cascade,
  received_at    timestamptz not null default now(),
  doctor_version text        not null,
  headline       integer     not null check (headline between 0 and 100),
  security       integer     not null check (security between 0 and 100),
  cost           integer     not null check (cost between 0 and 100),
  auth           integer     not null check (auth between 0 and 100),
  reliability    integer     not null check (reliability between 0 and 100),
  report         jsonb       not null
);
-- Latest scan per machine, and a machine's history.
create index if not exists scans_machine_latest on scans (machine_id, received_at desc, id desc);

create table if not exists findings (
  id       bigint generated always as identity primary key,
  scan_id  bigint not null references scans (id) on delete cascade,
  check_id text   not null,
  severity text   not null check (severity in ('critical', 'high', 'medium', 'low')),
  category text   not null check (category in ('security', 'cost', 'auth', 'reliability')),
  server   text   not null,
  client   text   not null
);
create index if not exists findings_scan on findings (scan_id);

-- Team-level cost only: one row per provider workspace or project per day.
create table if not exists cost_buckets (
  provider  text   not null check (provider in ('anthropic', 'openai')),
  source_id text   not null,
  day       date   not null,
  usd_cents bigint not null,
  primary key (provider, source_id, day)
);

create table if not exists cost_sources (
  provider  text   not null check (provider in ('anthropic', 'openai')),
  source_id text   not null,
  label     text   not null,
  team_id   bigint references teams (id) on delete set null,
  primary key (provider, source_id)
);

alter table teams        enable row level security;
alter table machines     enable row level security;
alter table scans        enable row level security;
alter table findings     enable row level security;
alter table cost_buckets enable row level security;
alter table cost_sources enable row level security;
