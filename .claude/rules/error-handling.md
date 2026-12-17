# Error Handling

`/api` errors follow the contract shared with tstack-on-cf, saas-on-cf and hono-on-cf. Why, and what this template adapts: `docs/decisions/error-handling.md`. `src/health/` with `src/pages/api/health.ts` is the worked example.

## Classes (`src/core/errors.ts`)

- `AppError(message, code, status, field?)`: an expected failure. Its message, code and field reach the client
- `InvariantError(message)`: the code or its wiring is wrong (not initialised, missing config, broken contract). Not an `AppError`, so it becomes a logged, generic 500. Use it instead of a class of your own: app source has no other class extending `Error`, and never `throw new Error(...)`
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

Domain modules return `Result<T>` for every failure a caller should expect, and never throw it. Endpoints `unwrap` it and never write error JSON. `withApiErrors` in `src/api-errors/`, called from `src/middleware.ts` for `/api` and `/api/*` only, is the one function that writes an error body:

| Thrown | Status | Body | Logged |
|---|---|---|---|
| `AppError` | its `status` | `{ error, code, field?, requestId }` | never, whatever its status |
| `AppError` whose status cannot carry a body (outside 200–599, or 204, 205, 304) or whose body will not serialise: wrong code | 500 | the generic body below | as below |
| anything else (`InvariantError`, a Drizzle error, a non-`Error`) | 500 | `{ error: "Internal server error", code: "INTERNAL", requestId }` | once, `console.error(JSON.stringify({ message: "unhandled_error", requestId, method, route, error }))`, the `DATABASE_*` values and a failed query's parameters redacted |

- The logged `error` is `{ name, message, stack? }`, with `stack` only when the error's own is a non-empty string (never `stack: ""`). `name` is the error's own, or its class's when that is empty, not a string or `"Error"` (`DrizzleQueryError`). In all three fields, every occurrence of a `DATABASE_*` value of 8+ characters, as written or URL-encoded, becomes `[redacted]` (overlapping occurrences merge into one), and so does everything after `\nparams: ` in Drizzle's `Failed query: <SQL>\nparams: <values>` (the SQL stays, and so do the stack's frames when the stack holds the message verbatim). The rule and its limits: `docs/decisions/error-handling.md`, point 6. A new secret's name goes into `SECRET_ENV_NAMES` in `src/api-errors/redaction.ts`
- Every `/api` response carries `X-Request-Id`, equal to the body's `requestId`
- Validation: the module's Zod `safeParse` fails → `AppError` with the first issue's own message, `"VALIDATION"`, 400, and `field` = the issue's path joined by `.` (`undefined` when the path is empty). Never Zod's `error.message` or its pretty-printed summary
- Pages outside `/api` keep Astro's error page
- An unknown `/api` path or an unhandled method keeps Astro's HTML 404, with `X-Request-Id`. Deliberate: the Hono siblings answer the contract's JSON 404 `NOT_FOUND` there; this template does not
- Postgres errors (with `--with-db`): `.claude/rules/db/drizzle-errors.md`

## Success Responses

- The module's data as-is: `Response.json(unwrap(result))`; a delete returns `new Response(null, { status: 204 })`
- Lists: `{ data, pagination: { total, limit, offset, hasMore } }`
