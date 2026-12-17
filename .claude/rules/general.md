# Universal TypeScript Rules

Biome and `tsc` already enforce: no explicit `any` (`noExplicitAny`), no `@ts-ignore` (`noTsIgnore`), guarded index access (`noUncheckedIndexedAccess`), no `throw new Error(…)` or `throw Error(…)`, with any arguments, nor the same for a built-in subclass (`TypeError`, `RangeError` …), each also reached through `globalThis`, `self` or `window`, in `src/` outside tests (`no-raw-throw` plugin), no class extending `Error`, a built-in subclass, `AppError` or `InvariantError`, by name or through `globalThis`, `self` or `window`, in `src/` outside tests and outside `src/core/errors.ts` (`no-error-subclass` plugin), no `.then()` chains anywhere (`no-then-chains` plugin), no `console` call in app source, where only the error renderer's one record carries a `biome-ignore` (`noConsole`). Biome skips `.astro` files, so in a page's frontmatter only review enforces the Biome rules. The plugins match syntax, not types: an alias of `Error` (`const E = Error`) or a base reached another way (`extends errors.Base`) passes them, and review owns those. Fix the cause; never silence them.

## Type Safety

- Use `unknown` and narrow with type guards; biome rejects `any`
- Use `satisfies` for type-safe object literals with inference
- Use `as const` for readonly literal types
- Prefer discriminated unions over boolean flags

```ts
// Good: discriminated union (the project's own is `Result<T>` in src/core/errors.ts)
type Result<T, E> = { ok: true; data: T } | { ok: false; error: E }

// Bad: boolean flag
type Result<T, E> = { success: boolean; data?: T; error?: E }
```

## Naming

- Interfaces: `PascalCase` (no `I` prefix)
- Types: `PascalCase`
- Functions/variables: `camelCase`
- Constants: `UPPER_SNAKE_CASE` for true constants
- Files: `kebab-case.ts`
- Explicit return types on public APIs

## Array Access

`noUncheckedIndexedAccess` is on, so `array[i]` is `T | undefined`. Prefer `for...of`; when you need the index, guard the element instead of asserting it with `!`.

# Universal Programming Rules

## Bug Fix Workflow

When a bug is reported:
1. Write a failing test that reproduces the bug — do not touch implementation yet
2. Show the failing test and propose a fix — wait for approval
3. Implement the fix — the test should now pass
4. Run full test suite to confirm no regressions
