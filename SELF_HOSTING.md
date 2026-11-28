# Moving the yacht app to your own server and domain

Today the app runs on Render (free plan) with its database on Neon. This guide moves both onto
a Linux server you control, served at your own address, for example `https://boat.example.com`.
It is written for someone comfortable with Linux administration. No Node.js or React knowledge is needed.

**What you end up with**

```
 phone / browser ──HTTPS──▶ your web server (nginx / Apache / Caddy, already running)
                                 │  reverse proxy to 127.0.0.1:3000
                                 ▼
                         ┌────────────── Docker ──────────────┐
                         │  app  (Node 22, port 3000)         │
                         │  db   (PostgreSQL, private volume) │
                         └────────────────────────────────────┘
```

The app is one Node process plus one PostgreSQL database. Photos are stored inside the database,
so the database is the only thing that needs backing up.

---

## 0. What you need

- **A Linux server with root/SSH access** (a VPS: Hetzner, DigitalOcean, OVH, or the machine that already
  hosts your website). 1 vCPU / 1 GB RAM / 10 GB disk is plenty.
  *Shared web hosting (cPanel-only, PHP-only) will not work*: the app needs to run its own process.
- **Your domain's DNS** (to add one record).
- Docker with the compose plugin: `docker compose version` should work.
  Debian/Ubuntu: `curl -fsSL https://get.docker.com | sh`
- Git: `apt install git`

## 1. Point a name at the server

In your DNS provider, add an **A record** (and **AAAA** if the server has IPv6):

| Name   | Type | Value               |
|--------|------|---------------------|
| `boat` | A    | your server's IP    |

Wait until `dig +short boat.example.com` returns the server IP. Use any subdomain you like; the rest of
this guide says `boat.example.com`.

## 2. Get the code

```bash
sudo mkdir -p /opt/yacht && sudo chown $USER /opt/yacht
git clone https://github.com/OmriNR/yacht-tasks.git /opt/yacht/app
cd /opt/yacht/app
```

(If the repository is private, ask the developer to add you as a collaborator, or to send you a zip.
Better still, ask them to transfer the repository to your own GitHub account so you own the code too.)

## 3. Set the passwords

The repository already contains the two files that run the app: `Dockerfile` (builds the app image)
and `compose.prod.yaml` (the app plus PostgreSQL, data kept in a Docker volume, app listening only on
`127.0.0.1:3000`). The only thing to create is the file with the secrets.

Create **`/opt/yacht/app/.env`** (keep it private: `chmod 600 .env`):

```bash
DB_PASSWORD=<long random string, e.g. from: openssl rand -hex 24>
APP_PASSWORD=<the password people type to log in to the app>
```

Notes:
- `APP_PASSWORD` is required. The app refuses to start in production without it.
  Changing it later logs every device out.
- The database port is not published at all, so PostgreSQL is not reachable from the internet.

## 4. Start the database and copy the data from Neon

Start only the database first:

```bash
cd /opt/yacht/app
docker compose -f compose.prod.yaml up -d db
```

Get the Neon connection string (Neon dashboard → your project → **Connect**; it looks like
`postgresql://user:pass@ep-xxx.eu-central-1.aws.neon.tech/neondb?sslmode=require`).

Check Neon's PostgreSQL version, because `pg_dump` must be at least as new as the server it reads from:

```bash
docker compose -f compose.prod.yaml exec db psql 'NEON_CONNECTION_STRING' -c 'show server_version'
```

If it says 18.x, change `postgres:17` to `postgres:18` in `compose.prod.yaml`, then
`docker compose -f compose.prod.yaml down -v && docker compose -f compose.prod.yaml up -d db`.

Copy everything across (it reads from Neon and writes into the new local database):

```bash
docker compose -f compose.prod.yaml exec db sh -c \
  'pg_dump --no-owner --no-privileges "$0" | psql -U yacht -d yacht -v ON_ERROR_STOP=1' \
  'NEON_CONNECTION_STRING'
```

Quick check that the rows arrived:

```bash
docker compose -f compose.prod.yaml exec db psql -U yacht -d yacht \
  -c 'select (select count(*) from tasks) tasks, (select count(*) from sails) sails'
```

Do this while nobody is using the app, so nothing written on Render after the copy gets lost.

## 5. Start the app

```bash
docker compose -f compose.prod.yaml up -d --build
docker compose -f compose.prod.yaml logs -f app     # Ctrl-C to stop watching
curl http://127.0.0.1:3000/healthz                   # should answer
```

## 6. Put it behind your web server with HTTPS

Use whichever web server already runs your website. Two headers matter:
**`X-Forwarded-Proto`** (the app marks the login cookie `Secure` only when it sees `https`) and
**`X-Forwarded-For`** (used to rate-limit wrong password attempts per visitor).

### nginx

`/etc/nginx/sites-available/boat.example.com`:

```nginx
server {
    listen 80;
    server_name boat.example.com;

    client_max_body_size 15m;          # photo uploads

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host              $host;
        proxy_set_header X-Forwarded-For   $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/boat.example.com /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo apt install certbot python3-certbot-nginx
sudo certbot --nginx -d boat.example.com     # gets the certificate and adds the HTTPS server block
```

### Apache

Enable the modules: `sudo a2enmod proxy proxy_http headers ssl`, then
`/etc/apache2/sites-available/boat.example.com.conf`:

```apache
<VirtualHost *:80>
    ServerName boat.example.com
    ProxyPreserveHost On
    ProxyPass        / http://127.0.0.1:3000/
    ProxyPassReverse / http://127.0.0.1:3000/
    RequestHeader set X-Forwarded-Proto "https" env=HTTPS
    LimitRequestBody 15728640
</VirtualHost>
```

```bash
sudo a2ensite boat.example.com && sudo systemctl reload apache2
sudo apt install certbot python3-certbot-apache
sudo certbot --apache -d boat.example.com
```

(Apache adds `X-Forwarded-For` by itself.)

### Caddy

```caddy
boat.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

Caddy fetches the certificate and sets both headers by itself.

Open `https://boat.example.com`, log in, and check that the tasks, sails and photos are there.

## 7. Switch over

1. Tell everyone the new address. On phones: open it in the browser and **Add to Home Screen** again,
   then delete the old Render icon.
2. Each device has to log in once on the new address.
3. After a week or two of the new server working, delete the Render service and the Neon project.

## 8. Backups (important)

All data, including photos, is in PostgreSQL. A nightly dump:

```bash
sudo mkdir -p /var/backups/yacht
sudo tee /etc/cron.daily/yacht-backup >/dev/null <<'EOF'
#!/bin/sh
cd /opt/yacht/app || exit 1
docker compose -f compose.prod.yaml exec -T db pg_dump -U yacht -Fc yacht \
  > /var/backups/yacht/yacht-$(date +%F).dump
find /var/backups/yacht -name '*.dump' -mtime +30 -delete
EOF
sudo chmod +x /etc/cron.daily/yacht-backup
```

Copy `/var/backups/yacht` off the server too (rsync, restic, your usual backup system).

Restore a dump:

```bash
docker compose -f compose.prod.yaml exec -T db pg_restore -U yacht -d yacht --clean --if-exists \
  < /var/backups/yacht/yacht-2026-11-28.dump
docker compose -f compose.prod.yaml restart app
```

## 9. Updates

When the developer ships a change:

```bash
cd /opt/yacht/app
git pull
docker compose -f compose.prod.yaml up -d --build
```

The app creates or updates its own tables on startup, so there is no separate migration step.
To change the app password: edit `.env`, then `docker compose -f compose.prod.yaml up -d`.

## Troubleshooting

| Symptom | Look at |
|---|---|
| 502 Bad Gateway | `docker compose -f compose.prod.yaml ps` and `logs app`; is the app running on 127.0.0.1:3000? |
| `APP_PASSWORD is not set` in the logs | `.env` is missing or not next to `compose.prod.yaml` |
| `Cannot connect to PostgreSQL` | `logs db`; `DB_PASSWORD` changed after the database was first created (the password is set only on first start) |
| Logged out after every visit | The proxy is not sending `X-Forwarded-Proto: https`, or the site is opened over plain http |
| Photo upload fails | Raise `client_max_body_size` (nginx) / `LimitRequestBody` (Apache) |
| `pg_dump: server version mismatch` | Use the same PostgreSQL major version as Neon in `compose.prod.yaml` (step 4) |
