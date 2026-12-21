# Error Handling

`/api` errors follow the contract shared with tstack-on-cf, saas-on-cf and hono-on-cf. Why, and what this template adapts: `docs/decisions/error-handling.md`. `src/health/` with `src/pages/api/health.ts` is the worked example.

## Classes (`src/core/errors.ts`)

- `AppError(message, code, status, field?)`: an expected failure. Its message, code and field reach the client
- `InvariantError(message)`: the code or its wiring is wrong (not initialised, missing config, broken contract). Not an `AppError`, so it becomes a logged, generic 500. Use it instead of a class of your own: app source has no other class extending `Error` (`no-error-subclass`), and never throws a built-in `Error` or one of its subclasses, with `new` or without (`no-raw-throw`). **(2026-12-17)** Both count the class reached through `globalThis`, `self` or `window` (`throw new globalThis.Error(…)`, `extends globalThis.Error`). Lint catches both in `src/` outside tests; Biome skips `.astro` files, so there only review does. The plugins match syntax, not types: an alias of `Error` (`const E = Error`) or a base reached another way (`extends errors.Base`) passes them, and review owns those
- `Result<T> = { ok: true; data: T } | { ok: false; error: AppError }` and `unwrap(result)`, which returns `data` or throws the `AppError`
- No `ApiError` / `toApiError`: no frontend calls this API

## Codes (`ErrorCode`)

| Code | Status | When |
|---|---|---|
| `VALIDATION` | 400 | input fails its schema, or the body is not JSON |
| `UNAUTHORIZED` | 401 | no valid credentials |
| `FORBIDDEN` | 403 | valid credentials, action not allowed |
| `NOT_FOUND` | 404 | |
| `CONFLICT` | 409 | e.g. a unique violation |
| `RATE_LIMITED` | 429 | |
| `BAD_REQUEST` | other 4xx | |
| `INTERNAL` | 5xx | anything unexpected |

Add a domain code to the union when a client must branch on it; never rename a core one.

## One renderer

Domain modules return `Result<T>` for every failure a caller should expect, and never throw it. Endpoints `unwrap` it; a middleware throws an `AppError`. Neither writes error JSON. `withApiErrors` in `src/api-errors/`, called from `src/middleware.ts` for `/api` and `/api/*` only, is the one function that writes an error body:

| Thrown | Status | Body | Logged |
|---|---|---|---|
| `AppError` whose status is an integer from 400 to 599 | its `status` | `{ error, code, field?, requestId }`; `field` whenever it is a string, `""` included | never, a 5xx included |
| `AppError` whose status is not an integer from 400 to 599 (e.g. 600, 200, 302), or whose body will not serialise: a wiring mistake, like an `InvariantError` | 500 | the generic body below | as below |
| anything else (`InvariantError`, a Drizzle error, a non-`Error`) | 500 | `{ error: "Internal server error", code: "INTERNAL", requestId }` | once, `console.error(JSON.stringify({ message: "unhandled_error", requestId, method, route, error }))`, the `DATABASE_*` values and a failed query's parameters redacted |

- The logged `error` is `{ name, message, stack?, cause? }`, with `stack` only when the error's own is a non-empty string (never `stack: ""`). `name` is the error's own, or its class's when that is empty, not a string or `"Error"` (`DrizzleQueryError`), else `"Error"`; a thrown value that is not an `Error` logs as `{ name: "NonError", message }` (its text, redacted) and is answered as the generic 500
- **(2026-12-17)** `cause` is `{ name, message, code? }` when the error has one: `name` and `message` by the same rules, `code` the cause's own when it is a string (a SQLSTATE such as `23505` or `28P01`). One level deep, no `stack`. A cause that is not an `Error` logs `{ name: "NonError", message }`; one that cannot be read, or is `undefined`, is left out. A Drizzle query error's database reason is only there: its own message holds the SQL (`src/api-errors/redaction-cause.test.ts`)
- In every field, `cause`'s included, every occurrence of a `DATABASE_*` value of 8+ characters, as written or URL-encoded, becomes `[redacted]` (overlapping occurrences merge into one), and so does everything after `\nparams: ` in Drizzle's `Failed query: <SQL>\nparams: <values>` (the SQL stays, and so do the stack's frames when the stack holds the message verbatim). The rule and its limits: `docs/decisions/error-handling.md`, point 6. A new secret's name goes into `SECRET_ENV_NAMES` in `src/api-errors/redaction.ts`
- `route` is the matched route pattern (`context.routePattern`, `/api/users/[id]`), never the URL
- Log nothing yourself: no `console.error(err)`, no catch that logs and rethrows. The renderer's record is the one line per error, and only it is redacted. `noConsole` is an error in app source; the renderer's record is its one `biome-ignore`, and `scripts/biome-plugins.test.ts` fails if another appears in `src/`. Biome skips `.astro` files, so a console call in a page's frontmatter only review catches
- **(2026-12-17)** A health check that catches a failure, rather than letting it propagate, logs one line, `console.error(JSON.stringify({ message: "health_check_failed", check, error }))`, through a `logHealthCheckFailure({ check, error, env })` that never throws, `error` described and redacted as the record's. `src/health/` catches nothing today, so none exists: the first such check adds it beside the record in `src/api-errors/`, with its own `biome-ignore`
- **(2026-12-17)** A seed that fails writes one stderr line, `{ message: "seed_failed", error }`, `error` described and redacted as the record's with the process's env, and exits 1; never the raw error, never nothing. No seed ships: `--with-db`'s `db:seed:*` run a `scripts/seed.ts` the project writes
- The renderer never throws, whatever was thrown: a field it cannot read is replaced or left out, and the record and the JSON 500 still go out (`src/api-errors/index.test.ts`, "whatever an /api handler throws")
- Every `/api` response carries `X-Request-Id`, equal to the body's `requestId` and the record's. `src/api-errors/` draws it once per request: the caller's when it is 1–255 characters of `[A-Za-z0-9_=-]`, else `cf-ray`, else `crypto.randomUUID()`. Nothing else computes one
- A middleware you add (auth, say) goes after the renderer in `sequence()` from `astro:middleware`, so its thrown `AppError` reaches `withApiErrors`. One placed before it, or one that returns its own error `Response`, bypasses the contract
- Validation: the module's Zod `safeParse` fails → `AppError` with the first issue's own message, `"VALIDATION"`, 400, and `field` = the issue's path joined by `.` (`undefined` when the path is empty). Never Zod's `error.message` or its pretty-printed summary
- Pages outside `/api` keep Astro's error page: Astro logs the error and answers with `src/pages/500.astro`, which shows nothing of it. Keep that page free of data fetching: if it throws too, the visitor gets an empty 500
- An unknown `/api` path or an unhandled method keeps Astro's HTML 404, with `X-Request-Id`. Deliberate: the Hono siblings answer the contract's JSON 404 `NOT_FOUND` there; this template does not
- Postgres errors (with `--with-db`): `.claude/rules/db/drizzle-errors.md`

## Success Responses

- The module's data as-is: `Response.json(unwrap(result))`; a delete returns `new Response(null, { status: 204 })`
- Lists: `{ data, pagination: { total, limit, offset, hasMore } }`
