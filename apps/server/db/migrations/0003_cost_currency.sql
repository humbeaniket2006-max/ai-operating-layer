-- The currency the provider reported, next to each amount. Safe to run more than once.
-- Only USD is accepted, so rows stored before this column existed are USD.
alter table cost_buckets add column if not exists currency text not null default 'USD' check (currency = 'USD');
alter table cost_buckets alter column currency drop default;

-- Why the last sync failed, where the catalog code alone doesn't say it.
alter table cost_sync add column if not exists error_reason text check (error_reason in ('currency'));
