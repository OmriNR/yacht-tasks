# יומן הסירה — Yacht task manager

A small Jira-style task manager for the boat. Hebrew, right-to-left, and works on both phone and desktop.

- **Board**: New / In progress / Completed. Drag cards between columns on desktop; on a phone, use the tabs.
  Cards are sorted by priority, so fixes (תקלה, תקלה חמורה) come first.
- **Sub-tasks**: a task can't be completed while it has open sub-tasks. It closes automatically when the last one is done.
- **Repeating tasks**: a task can repeat by time (every N days/weeks/months/years), by engine hours,
  by nautical miles (whichever comes first), at every haul-out, before every sail, or as needed.
  When you complete one, the next occurrence is created with its sub-tasks reset.
- **Maintenance tab**: repeating tasks grouped as overdue / due soon / planned, with the latest engine-hours and miles readings.
- **Inventory tab**: spare parts with part numbers, quantities and minimum-stock warnings.
- **Sails tab (sail diary)**: voyages are numbered by date (1 = the earliest) and can have a title. A voyage is split into
  legs (e.g. Ashkelon–Larnaca, Larnaca–Rhodes, Rhodes–Kos); legs can be added, removed or moved between voyages. Each leg records departure/destination, times, engine hours, distance, speed,
  wind, waves, weather, fuel, participants (English name, passport number, country and expiry, birth year; each person's role —
  skipper, crew or guest — is set on their card),
  photos and notes. Faults found at sea are opened as tasks linked to the leg. The engine-hours and miles
  meters follow the diary, and each leg's crew list exports as CSV for the marina / border control.
  Photos are shrunk in the browser (about 250 KB each) and stored in PostgreSQL.
- **Reports tab**: spending per month or year, filterable by date range, area, type and status, with a
  per-area breakdown and the largest expenses. Costs are entered in ₪ or €. A euro cost is locked in shekels
  at the Bank of Israel representative rate of the day it's entered (the server fetches it from
  edge.boi.gov.il; if that fails, the rate set in the app is used and marked as manual). Later rate changes
  don't move it. The editable rate in Reports is only used to show shekel costs in euros.

## Run

Requires Node 22.13+, PostgreSQL, and Python 3 for the Excel import.

```bash
npm install
npm run db:up      # starts PostgreSQL 17 in a container (podman or docker, see compose.yaml)
npm run import -- "/path/to/Masa To Do List.xlsx" data/seed.json   # one-time: Excel -> seed file
npm run build
npm start          # http://localhost:3000; also prints the LAN address to open on a phone
```

The server connects to `DATABASE_URL` (default `postgres://yacht:yacht@localhost:5432/yacht`, which matches `compose.yaml`).
The tables are created on startup, and loaded from `data/seed.json` if there are no tasks yet.
`npm run reseed` wipes the tasks and inventory and loads the seed again.

Moving from the old SQLite version: `npm run migrate:sqlite` copies `data/yacht.db` (or a path after `--`)
into PostgreSQL. It replaces what is there and keeps the ids.

Development (API on :3000, Vite with hot reload on :5173): `npm run dev`

### Password

Set `APP_PASSWORD` to require a password. A login lasts a year on each device; changing the password logs
everyone out. Without it the app is open (fine on your own network), and the server refuses to start on Render
or with `NODE_ENV=production`.

## Deploy (free): Render + Neon

The app runs on Render's free plan and the database on Neon's free plan. A free Render app sleeps after
15 minutes without visits, so the first visit after that takes about a minute to load.

1. **Database.** Create a free project at [neon.com](https://neon.com) (region: AWS Frankfurt).
   Copy the connection string and change `sslmode=require` to `sslmode=verify-full`.
2. **Copy your data to Neon** (local Postgres running, Neon still empty):
   ```bash
   podman exec yacht-tasks_db_1 sh -c 'pg_dump -U yacht --no-owner --no-privileges yacht | psql "$0"' \
     'postgresql://...neon connection string...'
   ```
3. **App.** In Render: *New → Blueprint*, pick this GitHub repo. It reads `render.yaml` and asks for
   `DATABASE_URL` (the Neon string) and `APP_PASSWORD` (pick a strong one).
4. Open the `https://yacht-tasks-….onrender.com` URL on your phone and add it to the home screen.

Every push to `master` redeploys.

## Layout

- `server/`: Node HTTP server and PostgreSQL (via `pg`) (`tasks.mjs` holds the status, sub-task and recurrence rules)
- `web/`: React + Vite frontend
- `scripts/import_xlsx.py`: converts the original spreadsheet (To Do List, תחזוקה, Inventory sheets)
