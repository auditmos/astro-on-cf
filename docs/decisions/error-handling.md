# Decision: one `/api` error renderer in middleware, domain modules return `Result<T>`, every error body carries `requestId`

**Status:** accepted · **Applies to:** `src/core/errors.ts`, `src/api-errors/`, `src/middleware.ts`, `src/health/`, `src/pages/api/`, the `--with-db` scaffold in `scripts/init-project-lib.ts`

## Decision

`/api` errors follow the error contract shared by the four Cloudflare templates
(tstack-on-cf, saas-on-cf, hono-on-cf, astro-on-cf), tracked here as
[#32](https://github.com/auditmos/astro-on-cf/issues/32) and implemented in
[#34](https://github.com/auditmos/astro-on-cf/issues/34).

**The contract**, as it applies to this template:

1. **One error body.** Every error an API route answers is JSON
   `{ error, code, field?, requestId }`. `error` is safe to show a user; clients
   branch on `code`, never on `error`; `field` is the dot path of the input at
   fault, present whenever it is a string, `""` included (owner, 2026-12-17,
   for all four templates); `requestId` equals the `X-Request-Id` header and
   the log record's.
2. **Codes.** `VALIDATION` 400, `UNAUTHORIZED` 401, `FORBIDDEN` 403,
   `NOT_FOUND` 404, `CONFLICT` 409, `RATE_LIMITED` 429, `BAD_REQUEST` other 4xx,
   `INTERNAL` 5xx. A template may add domain codes to `ErrorCode`; it never
   renames a core one.
3. **Classes,** in `src/core/errors.ts`: `AppError(message, code, status, field?)`
   for an expected failure, `InvariantError(message)` for code that is wrong (not
   an `AppError`, so a logged generic 500), `Result<T>` and `unwrap`. With
   `--with-db`, `isUniqueViolation` (Postgres `23505` on `error.cause.code`) is
   scaffolded into `src/db/errors.ts`. App source has no other class extending
   `Error` (`no-error-subclass`, point 9).
4. **One renderer.** Domain modules return `Result<T>` and never throw it.
   Endpoints `unwrap`. A middleware throws an `AppError` and never writes error
   JSON; one added beside the renderer runs after it in `sequence()`, so its
   throw reaches it. Exactly one function writes error bodies: `withApiErrors`
   in `src/api-errors/`, called from `src/middleware.ts`.
5. **Validation.** 400 `VALIDATION` with the first failing issue's own message
   and `field` = its path joined by `.` (omitted when the path is empty). Never
   Zod's `error.message` or its pretty-printed summary of every issue.
6. **Unexpected errors** are logged once as
   `console.error(JSON.stringify({ message: "unhandled_error", requestId, method, route, error: { name, message, stack, cause } }))`,
   with `route` the matched route pattern (`context.routePattern`,
   `/api/users/[id]`), never the URL. `error.name` is the error's own
   `name`; its constructor's name when that is empty, not a string, unreadable
   or `"Error"` (so a Drizzle failed query logs as `DrizzleQueryError`); else
   `"Error"`. **(2026-12-17)** A thrown value that is not an `Error` is logged
   with `error: { name: "NonError", message }` (its text, redacted) and
   answered as the generic 500.
   `error.stack` is there only when the error's `stack` is a non-empty string;
   an empty, missing, non-string or unreadable one leaves the key out, never
   `stack: ""` (owner, 2026-12-17, for all four templates; until then an empty
   stack logged as `stack: ""`). **(2026-12-17)** `error.cause` is
   `{ name, message, code? }` when the error has a `cause`: `name` and
   `message` described and redacted as the error's own, `code` the cause's
   `code` when it is a string (a Postgres SQLSTATE such as `23505` or
   `28P01`). One level deep, no `stack`. A cause that is not an `Error` logs
   `{ name: "NonError", message }`; a cause that cannot be read is left out.
   A Drizzle query error keeps the database's reason there: its own message
   holds only the SQL. Here a `cause` of `undefined` counts as none. Until
   2026-12-17 the record dropped the cause. Two things never reach
   `error.name`, `error.message`, `error.stack` or a field of `error.cause`
   (`src/api-errors/redaction.ts`):
   - **Secrets.** Values of `DATABASE_USERNAME`, `DATABASE_PASSWORD` and
     `DATABASE_HOST` of 8 or more characters (counted as written), both as
     written and as `encodeURIComponent` encodes them, the form the generated
     `initDatabase()` puts into the connection URL. A value
     `encodeURIComponent` rejects is redacted as written. Every occurrence of
     every form is found on the original text, overlapping occurrences of one
     value included, so no secret's tail survives the redaction of another.
     Spans that share a character become one `[redacted]`; spans that only
     touch stay separate.
   - **A failed query's parameters.** With `--with-db`, Drizzle's message is
     `Failed query: <SQL>\nparams: <values>`, and the values are the caller's
     data. Everything after the first `\nparams: ` that follows a
     `Failed query: ` becomes `[redacted]`; the SQL stays. In `error.stack`,
     each verbatim occurrence of the message loses only its own parameters and
     the frames stay; a stack without the message verbatim loses everything
     after `params: `. Parameter spans merge with secret spans in the same pass.

   The answer is 500
   `{ error: "Internal server error", code: "INTERNAL", requestId }`.

   - An `AppError` whose status is an integer from 400 to 599 is never logged,
     a 5xx included.
   - **(2026-12-17)** An `AppError` whose status is not an integer from 400 to
     599 (e.g. 600, 200, 302) is a wiring mistake, like an `InvariantError`:
     the renderer logs the record and answers the generic 500 `INTERNAL`. So
     is one whose body will not serialise. Until 2026-12-17 any status
     `Response` accepts with a body (200–599 except 204, 205, 304) was sent as
     is, so an `AppError` with status 200 answered a success.
   - **(2026-12-17)** A health check that catches a failure, rather than
     letting it propagate, logs it as one line,
     `console.error(JSON.stringify({ message: "health_check_failed", check, error }))`,
     written by `logHealthCheckFailure({ check, error, env })` in the errors
     module: `check` names what failed (`database`, `dataServiceBinding`),
     `error` is described and redacted as the record's `error`. It never
     throws, and a health check logs no other way. The health response itself
     stays outside the contract. Not built here: `checkHealth` in
     `src/health/` checks nothing that can fail and catches nothing. A check
     that does adds `logHealthCheckFailure` beside the record in
     `src/api-errors/`.
   - **(2026-12-17)** A seed script that fails writes one line to stderr,
     `{ message: "seed_failed", error }`, `error` described and redacted as the
     record's `error` (with the process's env), and exits 1. Never the raw
     error, and never nothing. Not built here: the template ships no seed;
     `--with-db` adds `db:seed:*` scripts for a `scripts/seed.ts` the project
     writes, and that script follows this rule.

   The renderer never throws, whatever was thrown, so every `/api` error is
   JSON with `X-Request-Id` and the security headers.
7. **Request id.** A caller's `X-Request-Id` is kept when it is 1–255 characters
   of `[A-Za-z0-9_=-]`; otherwise Cloudflare's `cf-ray`, else
   `crypto.randomUUID()`. It is echoed as `X-Request-Id` on every `/api`
   response, successes included.
8. **Server functions** are TanStack Start's; this template has none.
9. **Lint.** **(2026-12-17)** `no-raw-throw` (app source, tests exempt)
   reports `throw new Error(…)` and `throw Error(…)` with any arguments, and
   the same for the built-in subclasses (`TypeError`, `RangeError`,
   `SyntaxError`, `ReferenceError`, `EvalError`, `URIError`,
   `AggregateError`). **(2026-12-17)** It also reports the class reached
   through `globalThis`, `self` or `window` (`throw new globalThis.Error(…)`).
   `no-error-subclass` (app source except
   `src/core/errors.ts`, tests exempt) reports a class that extends `Error`, a
   built-in subclass, or one of the contract's error classes (`AppError`,
   `InvariantError`, `ApiError`, `HTTPException`). **(2026-12-17)** The same
   qualified forms count (`extends globalThis.Error`). `no-then-chains`
   (everywhere). Biome's `noConsole` is an error in app source; a console
   call that stays is a deliberate structured log line (`JSON.stringify`,
   redacted when it carries an error) with a `biome-ignore` naming why:
   the renderer's record, `logHealthCheckFailure`, and a seed's line where
   the seed sits in app source. Here the only one is the renderer's record in
   `src/api-errors/` (no health check catches a failure; no seed ships, and
   `noConsole` is off in `scripts/`). The plugins match syntax, not types: an
   alias of `Error` (`const E = Error`) or a base reached another way
   (`extends errors.Base`) passes them, and review owns those. Each plugin calls
   `register_diagnostic` (#33), and `scripts/biome-plugins.test.ts` proves it
   reports on a probe of every form it covers and stays silent on the allowed
   forms. Biome skips `.astro` files, so none of these reaches a page's
   frontmatter; there only review does.

**This template's adaptation:**

- **The renderer is a module the middleware calls, for `/api` only.** Astro has
  no `onError`. `withApiErrors(context, next, env)` wraps `await next()` in
  `try`/`catch` for a path of `/api` or `/api/*`; for any other path it returns
  `next()` untouched, so pages keep Astro's error page. The scope rule and the
  header name live in the module; `src/middleware.ts` only composes it with the
  security baseline: `applySecurityHeaders(await withApiErrors(context, next, env))`.
- **`env` is passed in by the middleware**, which imports it from
  `cloudflare:workers`. The module never imports `cloudflare:workers`, so Vitest
  runs it without a stub.
- **Validation runs in the domain module's `safeParse`**, as the endpoint rules
  already required. The module returns the `AppError`; the endpoint never parses
  a schema itself.
- **No `ApiError` or `toApiError`.** No frontend calls this API.
- **No `HTTPException` mapping.** Astro has none.
- **No Hono, so none of the contract's Hono-only parts.** No
  `no-middleware-json-response` plugin (nor its 2026-12-17 widening to any
  context name and a returned `new Response(…)`) and no middleware that hands
  a thrown non-`Error` to `onError`: `withApiErrors` catches whatever `next()`
  rejects with, an `Error` or not. So the 2026-12-17 rule on where that
  middleware sits (after the middlewares that only add headers, so its 500
  carries their headers) holds here by construction: `src/middleware.ts`
  applies the security headers to whatever `withApiErrors` answers, a
  non-`Error`'s 500 included.

**Out of scope, unchanged:**

- **An unknown `/api` path or an unhandled method** (`GET /api/nope`,
  `POST /api/health`). Astro answers its HTML 404 page through the middleware;
  it keeps it, now with `X-Request-Id`. Here this template differs from the
  Hono siblings on purpose: tstack-on-cf (#53), saas-on-cf (#82) and, from
  2026-12-17, hono-on-cf answer an unknown route with the contract's JSON 404
  `{ error, code: "NOT_FOUND", requestId }` (owner, 2026-12-17).
- **Requests stopped by Astro's origin check** (e.g. `DELETE /api/health`
  without a body: 403, `text/plain`). Astro answers them before
  `src/middleware.ts` runs, so they carry no JSON, no `X-Request-Id` and no
  security headers.

## Context

Before #34, `AppError` was a plain interface. A validation failure answered
`{ error, code }` with a code outside the contract, Zod's pretty-printed
summary of every issue as `error`, and no `field`. No response carried a request
id. A thrown error got Astro's default 500. `src/pages/api/health.ts` mapped its
own `Result` with a local helper, and the `--with-db` scaffold wrote its own
error class for an uninitialised database. A client written against a sibling
template's errors could not read this one's.

## Alternatives considered

- **Keep a `Result`-to-`Response` helper per endpoint**, as the rules prescribed. Rejected.
  Every endpoint would be a second renderer, and a thrown error would still
  reach Astro's 500. `unwrap` sends every failure to the one renderer.
- **Mount Hono under `src/pages/api/[...slug].ts` and reuse `onError`.**
  Rejected for one endpoint: it adds a router and a dependency to a template
  whose rules reserve Hono for 10+ endpoints or shared middleware.
- **Import `env` from `cloudflare:workers` inside `src/api-errors/`.** Rejected.
  Vitest cannot resolve it and `vitest.config.ts` has no stub; passing it in is
  the split `checkHealth` already uses.
- **Render every error in the middleware, pages included.** Rejected. Pages
  answer HTML; Astro's error page is the right answer there.
- **Log an `AppError` with status ≥ 500.** Rejected. Contract point 6 logs only
  unexpected errors; an `AppError` was chosen by the code that threw it. The
  owner confirmed this for all four templates on 2026-12-17.
- **Replace each secret in turn, longest first** (#36). Replaced on
  2026-12-17: once one secret is replaced, a second that overlaps it no longer
  matches, and its tail is logged (username `abcdefgh12345678`, password
  `12345678ijklmnop`: `abcdefgh12345678ijklmnop` logged as
  `[redacted]ijklmnop`). Finding every occurrence on the original text and
  merging the spans is saas-on-cf's rule (#81), as the parameter rule is its
  #88.

## Why

The `requestId` a user reads off an error body is the one in the
`X-Request-Id` header and in the logged line, so "it failed" becomes one log
search. That holds only when every `/api` error passes through one function,
which is why endpoints `unwrap` instead of rendering. A Drizzle error's message
carries the SQL and its parameters, so it is never answered, and it is logged
with its parameters and the secrets the scaffold writes redacted: the SQL is
what a reader of the log needs, the values are the caller's data.

## Trade-offs accepted

- **`unwrap` throws.** A failure is a return value from the domain module to the
  endpoint only; past that it is an exception.
- **A caller chooses its own `requestId`.** A well-formed `X-Request-Id` is
  trusted, so ids can collide in logs. It is a correlation aid, not an audit
  identifier.
- **Redaction knows two forms.** Only the three `DATABASE_*` values of 8 or
  more characters, as written and as `encodeURIComponent` encodes them: the two
  the template produces. Any other encoding (lower-case `%2f`, base64, JSON
  escaping), a shorter value in either form, and any other secret are logged as
  they are.
- **Parameters are known by one shape.** Only what follows Drizzle's
  `Failed query: …\nparams: ` is withheld; a driver that echoes a value in any
  other shape logs it. A stack that does not hold the message verbatim loses
  its frames after `params: `, since where the parameters end is unknown.
- **Astro's own 404 and origin-check answers stay outside the contract** (see
  "Out of scope").

## Decide differently when

- **The API grows past ten endpoints or needs shared route middleware** (auth,
  rate limits). Mount Hono under `src/pages/api/[...slug].ts`, move the
  renderer to `onError` as in hono-on-cf (Hono's default handler catches every
  thrown `Error` first, logs it raw and answers a text 500), map
  `HTTPException` per contract point 2, and answer an unknown route with the
  contract's JSON 404 as the Hono siblings do.
- **A frontend in this app calls the API.** Add `ApiError` and `toApiError`
  from tstack-on-cf so the UI branches on `code` and `field`.
- **A proxy in front of the Worker forwards untrusted `X-Request-Id` headers
  and log correlation must be tamper-proof.** Stop trusting the caller's id.
- **The project adds secrets beyond the `DATABASE_*` three.** Add their names
  to `SECRET_ENV_NAMES` in `src/api-errors/redaction.ts`.
