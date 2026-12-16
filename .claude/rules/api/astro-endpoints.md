# Astro API Endpoints

## File layout

- `src/pages/api/<name>.ts` → `/api/<name>` route.
- `src/pages/api/<resource>/[id].ts` → dynamic segment.
- `src/pages/api/<resource>/[...slug].ts` → catch-all when sub-routing in one file.

## Handler shape

The endpoint hands raw input to the domain module and maps the `Result<T>` it returns (`src/pages/api/health.ts` is the shipped example):

```ts
import type { APIRoute } from "astro";
import { createClient } from "@/clients";
import type { Result } from "@/types/result";

function resultToResponse<T>(result: Result<T>, successStatus = 200): Response {
	if (!result.ok) {
		return Response.json(
			{ error: result.error.message, code: result.error.code },
			{ status: result.error.status },
		);
	}
	return Response.json(result.data, { status: successStatus });
}

export const POST: APIRoute = async ({ request }) =>
	resultToResponse(await createClient(await request.json().catch(() => null)), 201);
```

## Conventions

- The domain module validates the raw input with Zod and returns a 400 `VALIDATION_ERROR` on failure; the endpoint never parses a schema itself. Bodies and codes: `.claude/rules/error-handling.md`.
- `resultToResponse` stays local to the endpoint file, as in hono-on-cf; once a second endpoint needs it, move it into a module under `src/`.
- Always set explicit `status` on the `Response`.
- Don't share request state via module-level mutables — Workers reuse isolates across requests.
- For DB access, call `getDb()` (initialized once per isolate from `src/db/setup.ts` if the data layer is enabled).
- Unexpected errors propagate to Astro's default error handler.

## When to add Hono

This template uses native Astro endpoints. Reach for Hono only when:
- You need shared middleware across many routes (auth, logging, CORS, rate limiting).
- You're building a JSON API with 10+ endpoints and want one router file.
- You want type-safe RPC via `hc<typeof router>`.

In that case mount a single Hono instance under `src/pages/api/[...slug].ts` and call `app.fetch(request, env, ctx)` from the handler.

## Don't

- Don't return raw strings without a `status` — the default 200 hides errors.
- Don't read `process.env` at runtime. It carries only text vars and secrets as untyped strings; `env` from `cloudflare:workers` is typed and also holds KV/D1/R2 bindings.
