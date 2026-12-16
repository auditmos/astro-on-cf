# Error Handling

Domain modules return `Result<T>` from `src/types/result.ts` for every failure a caller should handle, and never throw it. `AppError` is `{ code, message, status, field? }`: the module picks the status, the endpoint only copies it. `src/health/` with `src/pages/api/health.ts` is the worked example.

## Errors

| Source | How | Body |
|---|---|---|
| Domain module | return `{ ok: false, error: AppError }` with an UPPER_SNAKE `code` (`NOT_FOUND`, `CONFLICT`) | `{ error, code }` with the `AppError` status, written by the endpoint's `resultToResponse` |
| Validation failure | the module's Zod `safeParse` fails: `AppError` `VALIDATION_ERROR`, status 400, message from `z.prettifyError()` | `{ error, code }` |
| Anything unexpected | let it propagate | Astro's default error handler, 500 |

- Don't add an `ApiError` class: `Result<T>` covers every expected failure in a request
- Code that runs outside a request (Worker startup, `getDb()` before `initDatabase()`) throws its own typed class extending `Error`, e.g. `DatabaseNotInitializedError`. Never `throw new Error(...)`
- Postgres errors (with `--with-db`): `.claude/rules/db/drizzle-errors.md`

## Success Responses

- The module's data as-is: `Response.json(result.data, { status })`; a delete returns `new Response(null, { status: 204 })`
- Lists: `{ data, pagination: { total, limit, offset, hasMore } }`
