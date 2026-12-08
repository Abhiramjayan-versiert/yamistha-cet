# Deploying YAMISHTA 2027 on a self-hosted server

Notes for whoever builds and publishes this copy. Everything runs as one
Node.js program: it serves the website and the API, and keeps its data in
a SQLite file. There is no external database or cloud service.

## Requirements

- Node.js **22.13 or later** (uses the built-in `node:sqlite`).
- No other system packages. `npm ci` installs only build tools.

## Build and run

```bash
npm ci
npm run build
npm start
```

`npm run build` writes the website to `dist/`. `npm start` serves it.

Environment variables for `npm start`:

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | Port to listen on |
| `HOST` | `127.0.0.1` | Listen address. Keep it local; Cloudflare Tunnel connects to it |
| `DATA_DIR` | `./data` | Folder for `yamishta.db`. **Put this outside the project folder** (for example `/home/adminaj/yamishta-data`) so a fresh copy or rebuild never touches the data |
| `SITE_URL` | `https://yamishta.versiert.in` | Public address, used in admin invite links |

No secrets are needed: nothing goes in a `.env` file.

## Routing

Point `yamishta.versiert.in` at `http://127.0.0.1:<PORT>`. The program
handles everything itself, including `/api/*`, `/admin` and the
pre-rendered `/events/<slug>` pages, so no extra web server rules are
needed. It reads `CF-Connecting-IP` for rate limiting and
`X-Forwarded-Proto` to mark the admin cookie Secure, both of which
Cloudflare Tunnel sends.

## Keep it running (systemd example)

```ini
[Unit]
Description=YAMISHTA 2027
After=network.target

[Service]
User=adminaj
WorkingDirectory=/path/to/yamishta-2027
Environment=PORT=3000 HOST=127.0.0.1 DATA_DIR=/home/adminaj/yamishta-data SITE_URL=https://yamishta.versiert.in
ExecStart=/usr/bin/npm start
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

## First admin

Run on the server, with the same `DATA_DIR`:

```bash
DATA_DIR=/home/adminaj/yamishta-data npm run admin:invite -- someone@example.com
```

It prints a one-time link (valid seven days). Opening it lets that person
choose a password and sign in at `/admin`. Further admins are invited from
the dashboard's Admins tab. Running the command again for an existing
email gives a new link, which is how a forgotten password is reset.

## Backups

```bash
DATA_DIR=/home/adminaj/yamishta-data npm run backup
```

Writes a consistent copy to `DATA_DIR/backups/` (keeps the newest 30).
Safe while the site is running. Suggested: daily, from cron.

## Bringing registrations across from the old Firebase site

Before the old site is deleted, an admin signs in at its `/admin`, clears
any filters and clicks **Export CSV**. Copy that file to the server, then:

```bash
DATA_DIR=/home/adminaj/yamishta-data npm run import:csv -- /path/to/yamishta-registrations.csv
```

Existing codes are skipped, so running it twice is harmless. Wish lanterns
are not part of the export and start empty.

## Checks after publishing

- The home page loads; `/events/event-01` opens an event with its own title.
- A test registration succeeds and shows a code.
- The admin invite link works, the test registration appears in `/admin`,
  and **Verify** saves.
- Delete the test registration afterwards.
