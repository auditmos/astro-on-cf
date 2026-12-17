# Astro API Endpoints

## File layout

- `src/pages/api/<name>.ts` → `/api/<name>` route.
- `src/pages/api/<resource>/[id].ts` → dynamic segment.
- `src/pages/api/<resource>/[...slug].ts` → catch-all when sub-routing in one file.

## Handler shape

The endpoint hands raw input to the domain module and answers its data through `unwrap` (`src/pages/api/health.ts` is the shipped example):

```ts
import type { APIRoute } from "astro";
import { createClient } from "@/clients";
import { unwrap } from "@/core/errors";

export const POST: APIRoute = async ({ request }) =>
	Response.json(unwrap(await createClient(await request.json().catch(() => null))), {
		status: 201,
	});
```

## Conventions

- The domain module validates the raw input with Zod and returns a 400 `VALIDATION` `AppError` on failure (a body that is not JSON arrives as `null` and fails the same way); the endpoint never parses a schema itself.
- `unwrap` throws a failure's `AppError`; `withApiErrors` in `src/api-errors/`, called from `src/middleware.ts`, renders it. An endpoint never writes error JSON. Bodies and codes: `.claude/rules/error-handling.md`.
- Always set explicit `status` on a success `Response` other than 200.
- Don't share request state via module-level mutables — Workers reuse isolates across requests.
- For DB access, call `getDb()` (initialized once per isolate from `src/db/setup.ts` if the data layer is enabled).
- Unexpected errors propagate to `withApiErrors`: logged once, redacted, answered with a generic 500 `INTERNAL`. Don't catch one to log it or to answer it yourself.

## When to add Hono

This template uses native Astro endpoints. Reach for Hono only when:
- You need shared middleware across many routes (auth, logging, CORS, rate limiting).
- You're building a JSON API with 10+ endpoints and want one router file.
- You want type-safe RPC via `hc<typeof router>`.

In that case mount a single Hono instance under `src/pages/api/[...slug].ts` and call `app.fetch(request, env, ctx)` from the handler. Move the renderer into the same change: Hono's default error handler catches every thrown `Error`, logs it raw with `console.error(err)` and answers a text 500, so `withApiErrors` never sees it. Give the app an `onError` that renders as hono-on-cf's `onErrorHandler` does (`route` from `routePath(c, -1)`, `HTTPException` codes by status, JSON 404 `NOT_FOUND` for an unknown route): `docs/decisions/error-handling.md`, "Decide differently when".

## Don't

- Don't answer a failure with a `Response` of your own, whatever its status: return a `Result` failure from the module and `unwrap` it, so it gets the contract's body and `requestId`.
- Don't read `process.env` at runtime. It carries only text vars and secrets as untyped strings; `env` from `cloudflare:workers` is typed and also holds KV/D1/R2 bindings.
