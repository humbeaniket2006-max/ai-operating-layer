# Self-hosting Orgroot Server

You need PostgreSQL 13 or newer with the `ltree` extension available, and a database role that owns the
database. No superuser is needed. The server creates and updates its tables when it starts.

The server also needs a second database role, `orgroot_reader`, which can only read Brain cards. It creates
the role itself if its own user may create roles, as with Docker Compose. Otherwise the server shows
`ORG-CFG-006` until a database administrator runs this, with the user from `DATABASE_URL`:

```sql
CREATE ROLE orgroot_reader NOLOGIN;   -- skip if it exists
GRANT orgroot_reader TO your_orgroot_user;
```

## Configure

```bash
cp .env.example .env
openssl rand -base64 48   # a value for ORGROOT_SECRET
```

Fill in the four required values in `.env`. Every variable is described in [configuration.md](configuration.md).
Keep `.env` out of version control and readable only by the account that runs the server.

## Run with Docker Compose

Tested on amd64 (Intel, OrbStack) only; arm64 is untested. The first start builds the image.

```bash
docker compose up -d
docker compose ps           # both containers should become healthy
docker compose logs server
```

After a change to `.env`, run `docker compose up -d` again. `docker compose restart` keeps the old values.
In `.env`, keep comments on their own line: Compose reads `KEY=  # text` as the value `# text`.

`POSTGRES_USER`, `POSTGRES_PASSWORD` and `POSTGRES_DB` in `.env` must match the user, password and database
in `DATABASE_URL`. Use only letters and digits in the database password, or percent-encode it in the URL.

Choose the database password before the first start. Postgres stores it when it creates the volume, so a later
change in `.env` alone doesn't change it.

`docker-compose.yml` publishes port 3000 on `127.0.0.1` only. Other machines reach the server through the
[reverse proxy](#tls-and-a-reverse-proxy).

## Run from source

Needs Node 22 or newer, pnpm (`corepack enable pnpm`) and a Postgres database. From the repository root,
with `.env` filled in and `DATABASE_URL` pointing to your database:

```bash
pnpm install
pnpm build
cp -R apps/server/public apps/server/.next/standalone/apps/server/
cp -R apps/server/.next/static apps/server/.next/standalone/apps/server/.next/
PORT=3000 HOSTNAME=127.0.0.1 node --env-file=.env apps/server/.next/standalone/apps/server/server.js
```

Check it from another terminal:

```bash
curl http://127.0.0.1:3000/api/health
```

It answers `{"status":"ok",…}` with HTTP 200 when the server and database are ready. If a required value
is missing or wrong, every page shows what to fix, and the same text is in the log.

## Connect a machine

1. Open the URL in `ORGROOT_PUBLIC_URL` and sign in with `ORGROOT_ADMIN_PASSWORD`.
2. On the Machines page, create a token. It is shown once.
3. On that machine, with Node 22 or newer:

```bash
export ORGROOT_TOKEN=orgr_mt_...
npx @orgroot/doctor doctor --upload https://orgroot.your-company.internal
```

The Machines page shows the shorter `orgroot doctor --upload`. Install that command with
`npm install -g @orgroot/doctor`. In a clone of this repository, after `pnpm install` and `pnpm build`,
`pnpm exec orgroot doctor` works too.

Doctor sends one report each time it runs. To keep a machine current, run it on a schedule, at most 60
times per hour. A machine without an upload for 7 days no longer counts in the dashboard's numbers.

## Connect many machines

Each machine gets its own token, runs one pinned version of Doctor, and uploads once a day. There is no way to
create many tokens at once. Two machines that share a token overwrite each other's reports.

**What a scheduled run sees**

| Config | Seen |
|---|---|
| Set up for the whole computer, in any of the six clients | Yes |
| Claude Code servers added for one project with `claude mcp add` (kept in `~/.claude.json`) | Yes, for every project |
| Files inside a project, such as `.mcp.json` or `.cursor/mcp.json` | Only for the folder Doctor runs in |

The dashboard uses a machine's latest report only, so running Doctor in several projects doesn't add them up.
To check one project, run `orgroot doctor` in it without `--upload`.

The steps below run Doctor in its own folder, `~/.orgroot`, so that no project's files get into the report.
Use 0.1.1 or newer: run from the home folder, 0.1.0 reports duplicate servers that aren't there.

**1. Install Doctor and save the token** (Linux and macOS, Node 22 or newer)

Run this as the person who uses the machine, not as root, because Doctor reads that person's configs. Change
the address first. It asks for the token without showing it, so it stays out of the shell history.

```bash
ORGROOT_URL=https://orgroot.your-company.internal
mkdir -p ~/.orgroot && chmod 700 ~/.orgroot
npm install --prefix ~/.orgroot @orgroot/doctor@0.1.1
cat > ~/.orgroot/scan.sh <<EOF
#!/bin/sh
cd "$HOME/.orgroot" || exit 2
ORGROOT_TOKEN=\$(cat token) || exit 2
export ORGROOT_TOKEN
"$(command -v node)" node_modules/@orgroot/doctor/dist/cli.js doctor --upload "$ORGROOT_URL" > last-run.log 2>&1
EOF
printf 'Machine token: '; read -rs TOKEN; printf '%s\n' "$TOKEN" > ~/.orgroot/token; unset TOKEN; echo
```

Run it once, then look at the result:

```bash
sh ~/.orgroot/scan.sh; echo "exit code $?"
tail -n 3 ~/.orgroot/last-run.log
```

| Exit code | Meaning |
|---|---|
| 0 | Uploaded, no critical findings |
| 1 | Uploaded, at least one critical finding |
| 2 | Doctor couldn't run, or the upload failed. The log says why. |

The script holds the full path of Node, because a schedule doesn't load your shell settings. If Node moves, for
example after an update with nvm, repeat step 1.

**2a. Schedule it on Linux, with cron**

```bash
(crontab -l 2>/dev/null; echo '17 10 * * * /bin/sh "$HOME/.orgroot/scan.sh"') | crontab -
```

This runs every day at 10:17. A computer that is off or asleep then skips that day.

**2b. Schedule it on macOS, with launchd**

```bash
PLIST=~/Library/LaunchAgents/local.orgroot.doctor.plist
mkdir -p ~/Library/LaunchAgents
cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>local.orgroot.doctor</string>
  <key>ProgramArguments</key>
  <array><string>/bin/sh</string><string>$HOME/.orgroot/scan.sh</string></array>
  <key>StartCalendarInterval</key>
  <dict><key>Hour</key><integer>10</integer><key>Minute</key><integer>17</integer></dict>
</dict>
</plist>
EOF
launchctl bootstrap gui/$(id -u) "$PLIST"
launchctl kickstart gui/$(id -u)/local.orgroot.doctor
```

This runs every day at 10:17, or when the Mac wakes up after that. The last line runs it now.

**3. Check that it reports**

The Machines page shows each machine's last upload and what to do about a refused one. A machine that shows no
upload for more than a day needs a look at its `last-run.log`.

**When someone leaves, or a machine is replaced**

1. On the Machines page, open the machine and revoke its token. Its next upload is refused, and it leaves the
   dashboard's numbers at once.
2. On the machine, remove the schedule and the folder. On Linux:

```bash
crontab -l | grep -v .orgroot/scan.sh | crontab -
rm -rf ~/.orgroot
```

On macOS:

```bash
launchctl bootout gui/$(id -u)/local.orgroot.doctor
rm -f ~/Library/LaunchAgents/local.orgroot.doctor.plist
rm -rf ~/.orgroot
```

If they also have a personal token for Brain, mark them as exited on the People page.

**Update Doctor:** run the `npm install` line from step 1 again with the new version.

Tested on 26 December 2026 with Doctor 0.1.0:

| Step | Ubuntu 24.04, bash and zsh | macOS |
|---|---|---|
| 1. Install, run once | Tested | Not tested |
| 2. Schedule | Tested: cron ran it and the report arrived | Not tested. The file it writes is a valid plist. |
| Revoke, then remove everything | Tested | Not tested |

## TLS and a reverse proxy

Doctor uploads only over `https://`, except to localhost, and the session cookie is marked Secure. So put a
proxy with a certificate in front and set `ORGROOT_PUBLIC_URL` to its `https://` address.

A Caddy configuration. It was tested with Caddy 2.11 in a container and a certificate from Caddy's own
authority (`tls internal`), not with a public one:

```
orgroot.example.internal {
  reverse_proxy 127.0.0.1:3000
}
```

Then set `ORGROOT_TRUST_PROXY=true` in `.env`. The sign-in limit counts by the last address in
`X-Forwarded-For`, which must be the one your proxy added. Caddy does this by default.

| `ORGROOT_TRUST_PROXY` | Sign-in limit counts by | Use when |
|---|---|---|
| `false` (default) | The address of the connection. `X-Forwarded-For` is ignored. | Nothing is in front of the server |
| `true` | The last address in `X-Forwarded-For` | A proxy is in front, and clients can't reach port 3000 around it |

With `false` behind a proxy or in Docker, all visitors can share one address, so five wrong passwords lock
sign-in for everyone for 60 seconds.

If the certificate comes from your own authority, set `NODE_EXTRA_CA_CERTS` to its root certificate on each
machine that runs Doctor. Otherwise the upload is refused.

Run one server process. The sign-in limit and the limit on Brain requests are kept in memory, so several
processes wouldn't share them.

## Connecting the Claude apps

Claude on the web, desktop and mobile connects from Anthropic's servers, so `ORGROOT_PUBLIC_URL` must be a
public `https://` address with a certificate from a public authority. This is needed only for those apps, not
for Claude Code, Cursor or Codex on your network.

Publish only what they need, so that the admin sign-in stays on your network:

| Path | For |
|---|---|
| `/mcp` | Reading cards |
| `/oauth/*`, `/.well-known/oauth-*` | Signing in |
| `/_next/static/*`, `/fonts/*`, `/images/*`, `/icon.svg` | The look of the Connect page |

A Caddy configuration, written from its documentation and not tested:

```
orgroot.example.com {
  @claude path /mcp /oauth/* /.well-known/oauth-* /_next/static/* /fonts/* /images/* /icon.svg
  handle @claude {
    reverse_proxy 127.0.0.1:3000
  }
  handle {
    respond 404
  }
}
```

You then open the dashboard through an address on your network. Changes in the dashboard are accepted only
from `ORGROOT_PUBLIC_URL`, so that name must lead to the server inside your network too.

## Backups

Everything is in Postgres. Back up the database, and keep `.env` somewhere safe and separate: without the
same `ORGROOT_SECRET`, the tokens in a restored database no longer work.

With `DATABASE_URL` set in your shell, and `pg_dump` at least as new as the server:

```bash
pg_dump --format=custom --file=orgroot.dump "$DATABASE_URL"
```

A backup doesn't include database roles. On a new Postgres server, first create `orgroot_reader` (see the top
of this page). Without it, `pg_restore` reports errors and the restored database lacks the rules for reading
cards: create the role, then restore again.

Restore into an empty database, with Orgroot stopped:

```bash
pg_restore --no-owner --dbname="$DATABASE_URL" orgroot.dump
```

A restore also brings back personal and machine tokens that were revoked since the backup, and people who have
exited since then. Check the People and Machines pages before you give others access again.

With Compose, back up and restore. The restore replaces what is in the database:

```bash
docker compose exec -T db sh -c 'pg_dump --format=custom -U "$POSTGRES_USER" "$POSTGRES_DB"' > orgroot.dump
```

```bash
docker compose stop server
docker compose exec -T db sh -c 'pg_restore --clean --if-exists --no-owner -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < orgroot.dump
docker compose start server
```

## Upgrades

Back up first. Migrations run at startup, each file once, in one transaction: if one fails, nothing changes
and the server shows `ORG-CFG-005` with the file name. There is no downgrade; to go back, restore the backup.

From source, pull and then repeat the steps in [Run from source](#run-from-source):

```bash
git pull
```

With Compose. This also fetches the newest builds of the Node and Postgres images, which bring security fixes:

```bash
git pull
docker compose pull db
docker compose build --pull server
docker compose up -d
```

## Rotate secrets

| What | How | Effect |
|---|---|---|
| A machine token | Revoke it on the Machines page, then create a token with the same machine name | The old token stops at once. The machine keeps its history. |
| `ORGROOT_ADMIN_PASSWORD` | Change it in `.env`, restart | People already signed in stay signed in for up to 12 hours. Change `ORGROOT_SECRET` too to end their sessions. |
| `ORGROOT_SECRET` | Change it in `.env`, restart | Everyone is signed out and **every machine token and personal token stops working**. Revoke each one and create a new one. |
| Provider keys | Replace them in `.env`, restart | If the old key had been rejected, the new one is tried right after the restart. |
