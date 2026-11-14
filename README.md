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

## Run

Requires Node 22.13+ (uses the built-in `node:sqlite`) and Python 3 for the Excel import.

```bash
npm install
npm run import -- "/path/to/Masa To Do List.xlsx" data/seed.json   # one-time: Excel -> seed file
npm run build
npm start          # http://localhost:3000; also prints the LAN address to open on a phone
```

The database file is `data/yacht.db`. It is created and loaded from `data/seed.json` the first time the server starts.
`npm run reseed` wipes the database and loads the seed again.

Development (API on :3000, Vite with hot reload on :5173): `npm run dev`

## Layout

- `server/`: zero-dependency Node HTTP server and SQLite (`tasks.mjs` holds the status, sub-task and recurrence rules)
- `web/`: React + Vite frontend
- `scripts/import_xlsx.py`: converts the original spreadsheet (To Do List, תחזוקה, Inventory sheets)
