---
paths:
  - "src/db/**"
---

# Drizzle Error Unwrapping

Drizzle wraps every pg error in `DrizzleQueryError`, so constraint details live on `error.cause`, never on `error.message`.

- `error.message` = `"Failed query: <SQL>\nparams: <values>"`: no constraint info
- `error.cause` holds the original Postgres error
- Branch on `error.cause.code` and return it as an `AppError` (e.g. `23505` unique violation → `CONFLICT`, 409)
