---
paths:
  - "src/db/**"
---

# Drizzle Error Unwrapping

Drizzle wraps every pg error in `DrizzleQueryError`, so constraint details live on `error.cause`, never on `error.message`.

- `error.message` = `"Failed query: <SQL>\nparams: <values>"`: no constraint info, and never sent to a client (`src/api-errors/` logs it as `DrizzleQueryError` with the SQL kept, the `<values>` and the `DATABASE_*` values redacted, and answers a generic 500). **(2026-12-17)** The record also logs `error.cause` as `{ name, message, code }`: the Postgres reason and its SQLSTATE, redacted the same way. Don't put a query's values into the SQL text itself: only what follows `params: ` is withheld
- `error.cause` holds the original Postgres error
- A unique violation: catch it in the domain module and return it as a `Result` failure, never a thrown error:

```ts
import { AppError, type Result } from "@/core/errors";
import { isUniqueViolation } from "@/db/errors";

try {
	return { ok: true, data: await insertClient(input) };
} catch (error) {
	if (isUniqueViolation(error)) {
		return { ok: false, error: new AppError("Email already in use", "CONFLICT", 409, "email") };
	}
	throw error;
}
```

- `isUniqueViolation` (`src/db/errors.ts`, written by `init-project --with-db`) is true only for an `Error` whose `cause` is an `Error` with `code === "23505"`
- Anything else: rethrow it. It is unexpected, and `src/api-errors/` renders it
- `getDb()` before `initDatabase()` throws `InvariantError` from `@/core/errors`: a wiring mistake, a logged generic 500
