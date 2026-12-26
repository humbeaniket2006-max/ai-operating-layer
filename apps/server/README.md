# Orgroot Server

Self-hosted dashboard and upload API for Doctor reports, AI cost by team, and Company Brain. Next.js and Postgres.

- [Brain](../../docs/brain.md)
- [Self-hosting](../../docs/self-hosting.md)
- [Configuration](../../docs/configuration.md)
- [Errors and limits](../../docs/errors.md)
- [Security model](../../docs/security.md)
- [Architecture](../../docs/architecture.md)
- [Known limitations](../../docs/known-limitations.md)

## Tests

`pnpm test` in this folder builds the app and runs the tests. The database tests are skipped unless
`ORGROOT_TEST_DATABASE_URL` points to a disposable Postgres server: each suite creates its own database
there and drops it afterwards.

```bash
ORGROOT_TEST_DATABASE_URL=postgres://user:password@127.0.0.1:5432/postgres pnpm test
```

Provider responses come from `test/fixtures/cost`. No test calls a real provider.

## License

Copyright (C) 2026 Aniket Humbe

[AGPL-3.0-only](LICENSE). The rest of the repository is Apache-2.0.
