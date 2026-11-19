# live.mjs

`live.mjs` is the trading dashboard's data service as one ES module that imports nothing. A host calls its handler for each request for `dashboard.json` or `decisions/<date>.json`. The handler answers from a store the host provides and refreshes that store from the Qoder Forward API when a request finds the data due.

`pnpm build:function` builds it from `src/portable/live.ts` in the dashboard repo, together with this file. `pnpm verify:function` runs it in Node against the live Qoder API. It has not been run on any other runtime.

## Runtime requirements

The module uses these globals and no others: `fetch`, `Request`, `Response`, `URL`, `AbortController`, `crypto.subtle`, `TextEncoder`, `TextDecoder`, `setTimeout` and `clearTimeout`. Node 20 and later, Deno, Bun and worker runtimes have all of them. Node 18 has no global `crypto` unless it starts with `--experimental-global-webcrypto`.

It sends GET requests to `https://api.qoder.com/api/v1/forward` and nothing else. It sends no other method and never writes to Qoder.

## Exports

```js
import { createLiveHandler, memoryStore } from "./live.mjs";
```

### `createLiveHandler(options)`

Returns `(request: Request) => Promise<Response>`. Throws a `TypeError` when `pat` is empty or `budgetMs` is not a positive number.

| Option | Type | Default | Meaning |
|---|---|---|---|
| `pat` | `string` | required | The Qoder personal access token. The handler sends it only in the `Authorization` header of requests to Qoder. The redactor removes it from published text, and a document that still holds it is not published. |
| `accountId` | `string \| null` | required | The Moomoo paper account id. Published text shows it as `••` and its last two digits. With `null`, agent text that quotes the id shows it in full, and the account label reads `Paper`. |
| `store` | `CacheStore` | required | Where the mirror and the publication live. |
| `budgetMs` | `number` | `20000` | Wall-clock time one request may take, store time included. A call can end up to one second and eight store operations past it. Set it a few seconds below the host's function time limit. |
| `allowOrigin` | `string \| null` | `null` | Sent as `access-control-allow-origin`, with `access-control-expose-headers: etag`. Set it only when the page and the data have different origins. |
| `waitUntil` | `(work: Promise<unknown>) => void` | none | When given, a request that finds the data due gets the last publication at once, and the refresh runs after the response. |
| `now` | `() => number` | `Date.now` | The clock for freshness and for the documents' `generatedAt`. |
| `fetch` | `typeof fetch` | the global `fetch` | For tests. |

### `memoryStore()`

Returns a `CacheStore` that keeps everything in memory. Every cold start begins empty, so the first request after one syncs about 470 GETs again, spread over as many requests as the budget needs.

## Requests and responses

The handler matches the end of the URL path, so it works under any route prefix.

| Request | Status | Body | Headers |
|---|---|---|---|
| GET of a path ending in `/dashboard.json` or `/decisions/YYYY-MM-DD.json` | 200 | the JSON document | `etag`, `cache-control: no-cache`, `content-type: application/json; charset=utf-8` |
| The same, with an `If-None-Match` that matches | 304 | none | `etag`, `cache-control: no-cache` |
| The same, before the first sync has finished | 503 | `{"error":"syncing"}` | `retry-after: 5` |
| GET of a session date with no page, or of any other path | 404 | `{"error":"not-found"}` | |
| Any method other than GET, HEAD and OPTIONS included | 405 | `{"error":"method-not-allowed"}` | `allow: GET` |
| GET before any publication, when a secret survived redaction | 500 | `{"error":"publish-refused"}` | |
| GET when the store fails | 500 | `{"error":"internal"}` | |

Every error response has `cache-control: no-store` and a body that holds one fixed code and nothing else.

## What one request does

1. Reads `live/v1/manifest`. When it is current, answers from it.
2. When it is due and `waitUntil` is given, answers from it and refreshes inside `waitUntil`.
3. Otherwise refreshes and answers the new publication. When the refresh cannot finish, answers the last publication, or 503 when there is none.

The budget starts when the request arrives. A refresh takes the lease `v1/lock` for `budgetMs` plus 10 seconds. Without the lease it does nothing. With it, the refresh syncs, reads the mirror, derives the twelve panels, redacts, checks the redacted bytes for the token and the account id, and writes the publication. The sync and the read both stop at the end of the budget and publish nothing. The sync keeps what it fetched in the store, and the read keeps what it read in the instance's memory, so the next request continues from there. A read that finished in time is always published, which is where the margin past `budgetMs` comes from: the store operations in flight at the deadline, the sync's status, the publication's writes and the lease's release.

The handler keeps every Memory Store file and every finished session file it reads in the instance's memory, because their keys never get a new value. After three trading days that is under 4 MiB of text, at most the size of the store less the publication. A refresh in a warm instance then reads about ten keys. The first refresh in a new instance reads every key once, eight at a time.

A budget too short to list the sessions never finishes, because that list starts over on each request. On the development machine the list took about 2 seconds, and the sync waits on about six store operations one after another besides. When Qoder asks for a wait longer than the budget, the source reports `rate-limited` instead of running out of time. A publication is current for about a minute while a Qoder session runs, a schedule is due within ten minutes, or a source reports an error, and for up to fifteen minutes otherwise. A refresh that fails keeps the last publication current for one more minute.

## `CacheStore`

```ts
interface CacheStore {
	read(key: string): Promise<string | null>;
	write(key: string, value: string): Promise<void>;
	remove(key: string): Promise<void>;
	list(prefix: string): Promise<readonly string[]>;
	lease(name: string, ttlMs: number): Promise<{ release(): Promise<void> } | null>;
}
```

| Method | Contract |
|---|---|
| `read(key)` | The value, or `null` when the key holds none. |
| `write(key, value)` | Replaces the whole value. A concurrent reader sees the old value or the new one, never part of either. |
| `remove(key)` | Deletes the key. Does nothing when the key holds none. |
| `list(prefix)` | Every key that starts with `prefix`, compared as plain strings, in any order. The handler calls it with prefixes that end in `/`. |
| `lease(name, ttlMs)` | Takes the named lease for `ttlMs` and resolves `{ release }`, or resolves `null` while another holder's lease has not expired. An expired lease goes to the next caller. `release()` frees the lease only if this holder still has it. |

Keys are `/`-separated and use letters, digits, `.`, `_` and `-`. Session ids contain `_`, which is a wildcard in SQL `LIKE`. Compare prefixes with `substr` or escape the pattern.

Values are text. After three trading days, a store filled from cold held 466 keys and 4.2 MiB, the publication included. The largest value written was 454 KiB, one session's event log. Both grow with each trading day.

## What the store holds

| Prefix | Contents |
|---|---|
| `v1/` | Raw Qoder responses: Memory Store files, session lists and event logs. These are not redacted. They hold the account id, positions and orders. |
| `live/v1/` | The redacted documents the handler serves, keyed by content, and the manifest that names the current ones. |

Treat the store as private. Only the handler should read it.
