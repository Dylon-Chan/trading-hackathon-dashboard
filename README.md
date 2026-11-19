# Trading evidence dashboard

A read-only dashboard for the Moomoo x Qoder paper-trading entry in [qoder-moomoo-trading-hackathon](https://github.com/Dylon-Chan/qoder-moomoo-trading-hackathon). It shows equity, decisions, trades, risk controls and agent runs, recomputed from the agents' own records and checked against the Moomoo paper account.

It never writes to Qoder, the Memory Store or Moomoo. Every request it sends is a GET.

## Run it

You need Node 22.12 or later, pnpm, and a Qoder personal access token.

1. Install the dependencies.

   ```bash
   pnpm install
   ```

2. Copy `.env.example` to `.env` and set `QODER_PAT`. If you leave it empty, the server reads `QODER_PAT` from the trading repo's `.env` instead. The token stays in the server process and never reaches the browser.

   ```bash
   cp .env.example .env
   ```

3. Start the dashboard. It syncs from Qoder, serves the page and keeps refreshing.

   ```bash
   pnpm dev
   ```

The first sync of a cold cache takes about ten seconds. Until it finishes, every panel says it has no data.

The trading repo is expected at `../qoder-moomoo-trading-hackathon`. To use another path, set `TRADING_REPO_DIR`. The server reads two files there: `.env` for the token when this repo has none, and `config/account.json` for the paper account id, which it uses only to mask that id in published text.

## Commands

| Command | What it does |
|---|---|
| `pnpm dev` | One process on one port: Vite for the page, the engine for `data/*`, refreshing in the background. |
| `pnpm build` | Builds the page into `dist/web` and the server and export commands into `dist/server`. |
| `pnpm start` | Serves `dist/web` and `data/*` on `127.0.0.1:4173` (set `PORT` to change it). |
| `pnpm export` | Syncs once and writes a static copy to `dist/site`. Run `pnpm build` first. |
| `pnpm verify:live` | Syncs from Qoder and checks the published document against the raw responses. Exits non-zero on any failure. |
| `pnpm check:bundle` | Fails if `dist/web` or `dist/site` contains the token, the account id or the string `QODER_PAT`. |
| `pnpm test`, `pnpm typecheck`, `pnpm lint` | Tests run offline against fixtures in `test/fixtures`. |
| `pnpm config:pin`, `pnpm config:check` | Copy the trading repo's limits, calendar, schedules and agent names into `trading-config.pin.json`, or check the copy is current. |
| `pnpm cache:prune` | Deletes Memory Store files the cache no longer needs. |

The server refreshes about every minute while a Qoder session is running or a schedule is due within ten minutes, and every fifteen minutes otherwise.

## The static export is a frozen copy

`pnpm export` writes the page and the data as plain files. Any static host can serve `dist/site`, and `dist/site/index.html` also opens straight from disk. That copy shows the data as of the export and never updates. No token is on the host.

A live monitor needs the server: `pnpm start` (or `pnpm dev`) on a machine that holds the token.

## Where the numbers come from

| Source | Read through | Used for |
|---|---|---|
| Memory Store `trader/` files | `GET /memory_stores/{store}/memories` | The decision journal, `equity.csv`, day opens, stop plans, watchlists, cycle signals, Watchdog snapshots and the Reporter's reports. |
| Qoder sessions | `GET /sessions`, `/sessions/{id}/threads`, `/sessions/{id}/events` | Agent runs, credits, hop latency, and the Moomoo results the Watchdog fetched: cash, positions and the order list. |
| Executor threads | `GET /sessions/{id}/threads/{thread}/events` | The moment each order was sent. |
| Qoder schedules | `GET /schedules` | The Watchdog heartbeat and the refresh cadence. |
| `trading-config.pin.json` | `pnpm config:pin` | Limits (every version, with the commit that set it), calendar, schedules, agent names and start equity. The trading repo owns them. |

The dashboard cannot call Moomoo. The paper account's state reaches it only through what the Watchdog wrote to the Memory Store and the raw Moomoo results in the Watchdog's Qoder sessions.

Trading figures are recomputed rather than copied:

- P&L comes from fill prices. Risk is quantity times the distance from the entry fill to the stop.
- Fees come from the gap between P&L and the change in equity on a day that ends flat.
- A close logged by two Watchdog runs counts once.
- Lines and runs from the 17 Nov setup checks are kept in the decision log and the run list, marked, and left out of every trading figure.

Where the Reporter's own report disagrees, the Reconciliation card on the Trades page shows both numbers and the cause. Every defect the readers absorbed is counted in the document's `issues`.

Raw responses are cached in `.cache/qoder` (set `DASHBOARD_CACHE_DIR` to move it). Only one process writes there at a time.
