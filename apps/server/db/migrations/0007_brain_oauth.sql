-- Sign-in for the Claude apps (docs/security/brain-oauth.md). Safe to run more than once.

-- An app connected with a personal token. Deleting the row revokes the connection and everything issued to it.
create table if not exists oauth_grants (
  id                bigint generated always as identity primary key,
  personal_token_id bigint not null references personal_tokens (id) on delete cascade,
  client_id         text   not null
);

create table if not exists oauth_secrets (
  hash       text        primary key, -- HMAC-SHA256; the code or token itself is never stored
  kind       text        not null check (kind in ('code', 'access', 'refresh')),
  grant_id   bigint      not null references oauth_grants (id) on delete cascade,
  expires_at timestamptz not null,
  used_at    timestamptz, -- codes and refresh tokens work once
  challenge  text         -- codes only: PKCE S256
);
create index if not exists oauth_secrets_grant on oauth_secrets (grant_id);

alter table oauth_grants  enable row level security;
alter table oauth_secrets enable row level security;
