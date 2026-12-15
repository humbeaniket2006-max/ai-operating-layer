-- State of the cost sync, one row per provider. Safe to run more than once. Holds no key and no amount.
create table if not exists cost_sync (
  provider        text        primary key check (provider in ('anthropic', 'openai')),
  last_success_at timestamptz,
  error_code      text,                        -- catalog code of the last attempt; null when it worked
  error_at        timestamptz,                 -- when the current run of errors started
  next_attempt_at timestamptz,                 -- set after an error: Retry-After or backoff
  failures        integer     not null default 0,
  running_until   timestamptz                  -- lease: only one sync per provider runs at a time
);

alter table cost_sync enable row level security;
