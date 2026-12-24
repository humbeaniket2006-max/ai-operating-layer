-- Personal tokens for the MCP server, and full-text search over cards. Safe to run more than once.

create table if not exists personal_tokens (
  id         bigint      generated always as identity primary key,
  person_id  bigint      not null references people (id) on delete cascade,
  token_hash text        not null unique, -- HMAC-SHA256 of the token; the token itself is never stored
  created_at timestamptz not null default now(),
  revoked_at timestamptz
  -- No last-used time and no count: usage of one person is not recorded.
);
alter table personal_tokens enable row level security;

-- Title words weigh more than body words. No index: Postgres can't use one before the access rule on cards.
alter table cards add column if not exists search tsvector not null
  generated always as (setweight(to_tsvector('english', title), 'A') || setweight(to_tsvector('english', body), 'B')) stored;
