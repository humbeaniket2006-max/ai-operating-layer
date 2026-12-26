# Known limitations

| Area | Limitation | What to do |
|---|---|---|
| Docker | Tested on amd64 (Intel, OrbStack) only. arm64, which includes Apple silicon, is untested. | On arm64, check `docker compose ps` after the first start, or [run from source](self-hosting.md#run-from-source). |
| Sign-in limit | Failed attempts are counted in memory. A restart clears them, and several server processes don't share them. | Run one server process. |
| Brain | Sign-in for the Claude apps needs a public https address. No other AI app can sign in with OAuth; tools that can send a token work. Search matches English word forms and shared words, not meaning. The limit on requests is in memory, like the sign-in limit. Two admins who edit one card at once: the last save wins. | See [brain.md](brain.md). |
| Teams | Teams can't be renamed or deleted. | |
| One administrator | There is one shared password, with no user accounts or roles. | |
| AI cost: period | Cost runs through yesterday (UTC). Today is never included, and a provider may still correct recent days. | |
| AI cost: Anthropic | Uses the `cost_report` endpoint, which Anthropic marks as legacy. No removal date has been announced. | |
| AI cost: OpenAI | OpenAI's documentation doesn't state the unit of an amount. Orgroot reads it as US dollars and refuses any answer whose currency field isn't USD. | Compare the first sync with your OpenAI bill. |
| AI cost: providers | Tested against responses written from the providers' documentation, not yet against a real account. | |
| Windows | Doctor knows the Windows config locations and they are covered by tests, but it has never been run on Windows. | |
| Findings | Doctor checks configuration files only. It doesn't test running MCP servers, and it recognizes secrets by known key formats and by names such as `token` or `password`. | |
| Doctor in the home folder | Run from the home folder, Doctor reads `~/.cursor/mcp.json` as a computer-wide and as a project config. It then reports a duplicate server that isn't there, which lowers the grade. | Run it in a project or in an empty folder. |
| Servers | The list shows names only, because Doctor doesn't upload package names or URLs. Two different servers with the same name, client and connection type appear as one row. | |
| First seen | A finding's age starts at its oldest scan that is still kept, so it is never older than `ORGROOT_SCAN_RETENTION_DAYS`. | |
