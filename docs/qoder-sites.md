# How to serve live data from Qoder Sites

A copy published from `pnpm export` alone shows the data as of the export and never changes. These steps add a server function to the same Qoder Site. The function holds the Qoder token as a Secret, answers the page's requests for `dashboard.json` and the decision pages, and refreshes from Qoder when a request finds the data due. No laptop has to stay on.

This path is verified only as far as the bundled handler against the live Qoder API. `pnpm verify:function` ran `dist/function/live.mjs` in Node on a development machine, over an in-memory store that can wait before each operation to stand in for a database. Nothing here has run on the Qoder Sites runtime, whose language, handler signature, routing, secrets, database and time limit this repo does not know. Qoder's own Sites agent writes the glue, and the checks at the end of this page are the first test of it.

## Decide who can open the site

A live copy shows the paper account's open positions, open orders and the agents' decisions while the entry runs, about a minute after Qoder has them. Qoder Sites offers three access scopes: **Only you**, **Only invited users** and **Anyone**. Pick **Only you** or **Only invited users** unless you mean to publish the positions as they happen.

Keep the site database private, whatever scope you pick. The function keeps raw Qoder responses there, unredacted, and they hold the account id, positions and orders. Only the documents the function serves are redacted.

## Build the function and the page

The function will serve the data under `/api/data/` on the site. To build both pieces for that route, run:

```bash
pnpm build && pnpm build:function && DASHBOARD_DATA_BASE=/api/data/ pnpm export
```

The last lines read:

```text
check:function: dist/function/live.mjs is 329 KiB, imports nothing, names no Node module or global, and exports createLiveHandler and memoryStore
export: wrote dist/site with 4 resources, polling /api/data/
```

`dist/site` is the page. It still embeds a snapshot of the data, so the first paint never waits on the function. `dist/function/live.mjs` is the data service, and `dist/function/README.md` is its reference: options, responses and the store contract.

## Create the two Secrets

In the Qoder IDE, open the Sites panel for this site and create these Secrets:

| Secret | Value |
|---|---|
| `QODER_PAT` | The Qoder personal access token the dashboard already uses. The function sends it only in the `Authorization` header of GET requests to `api.qoder.com`. |
| `PAPER_ACCOUNT_ID` | The `account_id` in the trading repo's `config/account.json`. Published text shows it as `••` and its last two digits. Without it, agent text that quotes the id shows it in full, and the account label reads `Paper`. |

## Ask Qoder's agent to add the function

Paste this prompt into the Sites composer in the Qoder IDE:

```text
This repo has a built static site in dist/site and a built data service in dist/function/live.mjs.
live.mjs is one ES module with no imports. Read dist/function/README.md before you start. It is the
reference for the module: what it exports, what it needs from the runtime, and the CacheStore contract.
Do not edit, rebuild or re-bundle live.mjs. Do not change any file outside the new function.

1. Serve dist/site as this site's static content, unchanged.

2. Add one server function:
   - Import createLiveHandler from live.mjs. Copy live.mjs next to the function's source if the runtime
     needs it there.
   - In the site database, create one table:
       create table if not exists dashboard_cache (key text primary key, value text not null, updated_at bigint not null)
   - Build a CacheStore over that table, as the README's contract says:
       read(key)          select value by key, or null
       write(key, value)  upsert the whole value, updated_at = now in milliseconds
       remove(key)        delete by key
       list(prefix)       keys whose first length(prefix) characters equal prefix. Do not use LIKE,
                          because session ids contain "_", which LIKE treats as a wildcard.
       lease(name, ttlMs) a row with key "lease:" + name, value = a random holder token, and
                          updated_at = the expiry (now + ttlMs). Take it with one insert that, on a key
                          conflict, overwrites the row only when its updated_at is in the past. Then read
                          the row back: if its value is this holder's token, return { release }, else null.
                          release() deletes the row only when its value is still this holder's token.
   - Read the Secrets QODER_PAT and PAPER_ACCOUNT_ID the way this runtime exposes secrets. Pass
     PAPER_ACCOUNT_ID as accountId, or null when it is not set.
   - Create the handler once per instance, not per request:
       createLiveHandler({ pat, accountId, store, budgetMs, waitUntil })
     Set budgetMs to the function's time limit minus 5000. If the limit is under 10 seconds, say so in
     your report, because each call needs a few seconds to list what changed. If the runtime offers
     waitUntil (or an equivalent that keeps work alive after the response), pass it. Otherwise leave it out.
   - Route GET requests for /api/data/* to the handler. Pass it a standard Request with the method, the
     full URL and the headers, and return its Response as it is: status, headers and body.
   - If the site database is not available, use memoryStore() from live.mjs instead of the table, and
     say so in your report.

3. Do not log request headers, the token, the account id, or any value from the table. Do not write
   the token into any file, build output or response.

4. Report back:
   - the function's route from the site root, for example /api/data/
   - the runtime and its version
   - the function's time limit and the budgetMs you set
   - whether you passed waitUntil
   - the database engine, or that you used memoryStore()
   - how long one `select value from dashboard_cache where key = ...` takes from inside the function,
     in milliseconds
```

If the route that Qoder's agent reports is not `/api/data/`, export again with that route and ask the agent to publish `dist/site` again:

```bash
DASHBOARD_DATA_BASE=/the/reported/route/ pnpm export
```

If the function lives on another origin, set `DASHBOARD_DATA_BASE` to its full `https://` URL and ask the agent to pass `allowOrigin` set to the site's origin, so the browser can read the responses and their ETag.

## Publish

Publish the site with the access scope you picked. After a deploy, the first request for `dashboard.json` syncs about 470 GETs from Qoder and writes about 700 keys to the table. Until the first sync finishes, the function answers `503` with `{"error":"syncing"}`, the page shows its embedded snapshot, and the header chip reads **Unreachable**. The next section gives how long that takes.

## The database's speed sets the refresh time

Each call to the function stops at `budgetMs` and keeps what it did, so the next call continues. A call can end up to one second and eight store operations past `budgetMs`: the operations still running at the deadline, the sync's status, the publication's writes and the lease's release.

`pnpm verify:function --store-delay-ms <ms>` makes every store operation wait that long first, as a site database would. These are its call times with the default 20-second budget, one run at each delay, on the development machine during market hours on 2026-11-19:

| Delay per store operation | Cold store until the first 200 | Due refresh, same instance | Due refresh, new instance |
|---|---|---|---|
| 0 ms | 1 call, 5.1 s | 2.4 s, 9 reads | 2.4 s, 464 reads |
| 20 ms | 1 call, 8.8 s | 2.6 s, 9 reads | 3.4 s, 464 reads |
| 100 ms | 2 calls: 503 after 20.5 s, then 200 after 9.0 s | 3.9 s, 9 reads | 7.1 s, 466 reads |
| 1000 ms | 20 calls of 21 to 27 s | 18.5 s, 9 reads | not in one call: the old document after 22.4 s |

About 2.3 seconds of every due refresh is Qoder listing what changed. The same instance keeps the files that never change in memory, so a due refresh waits on about 15 store operations one after another, about 2.4 seconds plus 15 times the delay. A new instance, which every cold start brings, first reads all of about 460 keys, eight at a time, about 2.4 seconds plus 48 times the delay.

The function keeps a one-minute refresh while a due refresh fits in one call. With the default 20-second budget, a warm instance keeps it up to about 1 second per store operation: at 1000 ms, four due refreshes each finished in one call of 18.5 to 21.6 seconds. Above that, the data falls behind. The first refresh after a cold start fits in one call up to about 370 ms, a limit worked out from the slope above, not measured. Above it, that first refresh takes more than one call, and the refreshes after it take one. A shorter budget lowers both limits. Compare them with the select time that Qoder's agent reports.

## Check that the data is live

1. Open the site. Next to the day pills, the header chip shows a dot and the age of the data. The frozen copy shows an age in hours. The live copy shows **just now** or **1 min ago**, and the chip's tooltip reads **Live** while the market is open. If the dot is orange-red and the tooltip reads **Unreachable**, the page cannot read the function's route. It shows the snapshot from the export, with that snapshot's age, and tries again every 15 seconds.
2. During market hours, open `/api/data/dashboard.json` on the site in the browser, then again two minutes later. `generatedAt` differs between the two, and so does the `etag` response header. The function refreshes once a minute at most, and less often between scheduled runs, so a minute apart can show the same document.
3. In the same document, find `"account":{"label":...`. It must read `Paper ••` and two digits. A bare `Paper` means the `PAPER_ACCOUNT_ID` Secret is missing or empty, so agent text that quotes the account id shows it in full. Create the Secret, then deploy the function again. The page itself does not show this label.
4. Open `/api/data/dashboard.json` in a private window, signed out of Qoder. If the site's access scope is **Only you** or **Only invited users** and the JSON still loads, the function's route does not follow the site's access scope, and anyone with the URL can read the positions and the decisions. Protect the route, or reconsider the scope. This repo has no evidence either way of whether Qoder Sites applies the site's access scope to a server function.

If a check fails, the response body names the cause:

| Response | Cause |
|---|---|
| `503 {"error":"syncing"}` for more than a minute | Each request runs out of budget before the sync finishes. Raise `budgetMs`, but keep it under the function's time limit. A budget under about 2 seconds plus six store operations never finishes, because listing the sessions takes that long and the list starts over on each request. |
| The chip's tooltip reads **Unreachable** | The page's requests to the function's route fail, or answer something other than the dashboard's JSON, such as the site's HTML. Right after a deploy this is expected until the first sync finishes. Open the route as in check 2 to see what it answers. |
| `500 {"error":"publish-refused"}` | The token or the account id survived redaction, so nothing was published. Run `pnpm verify:live` on a laptop to see which document holds it. |
| `500 {"error":"internal"}` | The store failed. Check the table and the CacheStore glue. |
| `sources` in `dashboard.json` holds `"error":"unauthorised"` | The `QODER_PAT` Secret is wrong or expired. |
| `sources` in `dashboard.json` holds `"error":"rate-limited"` | Qoder asked the function to wait, and the wait was longer than `budgetMs`. The function tries again a minute later. |
| The browser's network panel shows requests for `data/dashboard.json`, not the function's route | The export ran without `DASHBOARD_DATA_BASE`. Export again with it. |

## Run without a database

`memoryStore()` keeps everything in the function instance's memory. It needs no table and no glue for the store. Each cold start begins empty, so the first request after one syncs about 470 GETs again and answers later than it would with a table, or answers `503` until the sync finishes. Two instances that run at the same time each sync on their own.

## How the hosted copy differs from the laptop server

- The function refreshes only when a request arrives. A site nobody opens does not call Qoder at all.
- The mirror fetches the event log of a Watchdog run only while that run is the latest of its day. A laptop server that runs all day sees each run while it is the latest. A site that nobody opened during the session does not, so for those runs the equity curve takes its samples from the Watchdog's own files instead of the broker's results, with the file's times. On the development machine, a cold function and a laptop cache that had run all morning gave 13 equity samples for the day against 14. The values matched only because the account did not move that day, so expect the two curves to differ when it does.
- A refresh holds the `lease:v1/lock` row for `budgetMs` plus 10 seconds. If the runtime stops the function in the middle of a refresh, the next refresh waits until that row expires.
- The function keeps the Memory Store files and the finished sessions it has read in the instance's memory, under 4 MiB of text after three trading days. A cold start loses them, and the first refresh after it reads every key again.

## Example glue

This is an example only. It has not run on the Qoder Sites runtime, and the runtime's real interfaces will differ. It assumes `db.query(sql, params)` resolves rows, Postgres-style `$1` placeholders, Secrets on `env`, and a `context.waitUntil`. SQLite uses `?1` placeholders instead.

```js
import { createLiveHandler } from "./live.mjs";

const SCHEMA = "create table if not exists dashboard_cache (key text primary key, value text not null, updated_at bigint not null)";
const UPSERT = "insert into dashboard_cache (key, value, updated_at) values ($1, $2, $3) on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at";

function tableStore(db) {
	const rows = (sql, params) => db.query(sql, params);
	return {
		read: async (key) => (await rows("select value from dashboard_cache where key = $1", [key]))[0]?.value ?? null,
		write: async (key, value) => void (await rows(UPSERT, [key, value, Date.now()])),
		remove: async (key) => void (await rows("delete from dashboard_cache where key = $1", [key])),
		list: async (prefix) => (await rows("select key from dashboard_cache where substr(key, 1, length($1)) = $1", [prefix])).map((row) => row.key),
		async lease(name, ttlMs) {
			const key = `lease:${name}`;
			const holder = crypto.randomUUID();
			await rows(`${UPSERT} where dashboard_cache.updated_at < $4`, [key, holder, Date.now() + ttlMs, Date.now()]);
			const [row] = await rows("select value from dashboard_cache where key = $1", [key]);
			if (row?.value !== holder) return null;
			return { release: async () => void (await rows("delete from dashboard_cache where key = $1 and value = $2", [key, holder])) };
		},
	};
}

let handler;

export default async function onRequest(request, env, context) {
	if (handler === undefined) {
		await env.DB.query(SCHEMA, []);
		handler = createLiveHandler({
			pat: env.QODER_PAT,
			accountId: env.PAPER_ACCOUNT_ID || null,
			store: tableStore(env.DB),
			budgetMs: 25_000,
			waitUntil: context?.waitUntil?.bind(context),
		});
	}
	return handler(request);
}
```

`budgetMs: 25_000` assumes a 30-second time limit. Use the limit that Qoder's agent reports, minus 5 seconds.
