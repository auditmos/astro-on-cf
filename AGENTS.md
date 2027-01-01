# astro-on-cf

Astro (SSR) on Cloudflare Workers, with Tailwind v4 and an optional Drizzle + Neon data layer enabled by `pnpm run init-project --with-db`.

## This repository is a template

auditmos/astro-on-cf is a GitHub template that new projects start from. It is not an application. While `origin` points to it:

- **Never deploy it, and never recommend, offer or plan a deployment**, to staging or production, not even as a next step or as an untested item. The deploy scripts and environments are for the projects made from it.
- Keep the placeholder names, domains and resource IDs. Never ask for real ones, or for secrets.
- Never run `init-project` in this checkout, because it renames the template. Test it in a temporary copy.
- Judge a change by what every new project will inherit, and verify it with the local checks and CI.

In a project made from the template, `origin` is another repository: ignore this section, or delete it.

## Stack

| Layer | Technology |
|-------|-----------|
| Framework | Astro 7 (`output: "server"`) |
| Adapter | `@astrojs/cloudflare` |
| Runtime | Cloudflare Workers (`nodejs_compat`) |
| Styling | Tailwind CSS v4 (`@tailwindcss/vite`) |
| API | Astro endpoints (`src/pages/api/*.ts`) |
| Database (optional) | Neon Postgres + Drizzle ORM |
| Language | TypeScript (strict, `@/*` → `src/*`) |
| Linter | Biome 2 |
| Testing | Vitest |
| Dead-code | knip |
| Release | semantic-release |
| Package manager | pnpm 12 |

## Project Structure

- `src/pages/` — file-based routes (`.astro`, `.md`, or `.ts` for endpoints)
- `src/pages/api/` — Astro API endpoints, one file per route or `[...slug].ts` for catch-all
- `src/pages/api/health.ts` — the exemplar endpoint: parses, delegates, answers through `unwrap`, nothing else
- `src/health/` — the pure module beneath it, and the thing that carries the tests
- `src/core/errors.ts` — `ErrorCode`, `AppError`, `InvariantError`, `Result<T>` and `unwrap`: what every domain module returns and every endpoint unwraps (the contract shared with tstack-on-cf, saas-on-cf and hono-on-cf)
- `src/api-errors/` — the one renderer of `/api` errors: `X-Request-Id` on every `/api` response, an `AppError` with a 400–599 status as JSON (never logged), anything else logged once behind a generic 500, with secrets and a failed query's parameters redacted (`src/api-errors/redaction.ts`)
- `src/pages/500.astro` — what a visitor gets when a page throws. `/api` errors stay JSON
- `src/pages/sitemap.xml.ts`, `src/pages/robots.txt.ts` — routes, not static files: nothing is prerendered here for a build-time sitemap to enumerate
- `src/seo/` — the module beneath them, and the source of every link-preview tag the layout emits
- `src/middleware.ts` — the one middleware: renders through `src/api-errors/`, then applies the header baseline. No policy of its own
- `src/security-headers/` — that baseline. Changing a security header is an edit here and nowhere else (`X-Request-Id` is `src/api-errors/`'s)
- `src/layouts/` — shared layouts wrapping page slots
- `src/styles/globals.css` — Tailwind v4 entry, with source detection scoped to `src/`
- `src/env.d.ts` — declares `App.Locals` with the adapter's `cfContext`
- `docs/` — business requirements and design docs
- `docs/decisions/` — architecture decisions, one file per topic (`docs/decisions/error-handling.md`: the `/api` error contract; `docs/decisions/ci-speed.md`: when a merge skips its checks, decided by the `Plan` job in `release.yml`)
- `plans/` — phased implementation plans, one per PRD
- `cloudflare.config.ts` — the Worker of each environment: name, compatibility date, bindings, secrets
- `.cloudflare/` — generated and never committed: build output, `Env` types (`pnpm cf-typegen`), local state
- Path alias `@/*` → `src/*`

Reusable components get a folder of their own under `src/` once a second page needs
one; there is no empty directory waiting for them. Same for domain modules — add
`src/<domain>/` when the domain appears, following `src/health/`.

## Commands

```bash
pnpm dev                  # dev server on http://localhost:3000, or on PORT
pnpm dev:portless         # the same at https://<name>.localhost (see "Local URLs")
pnpm build                # optimised build of the dev environment, to .cloudflare/output
pnpm perf:report          # report build output size for client JS and CSS
pnpm preview              # preview the last build locally
pnpm deploy:dev           # cf deploy --mode dev (builds first; --dry-run deploys nothing)
pnpm deploy:staging       # cf deploy --mode staging
pnpm deploy:production    # cf deploy --mode production
pnpm cf-typegen           # regenerate Env types from cloudflare.config.ts
pnpm cf <command>         # Cloudflare's CLI; find a command with `pnpm cf cli search "<task>"`

pnpm test                 # vitest run
pnpm test:watch           # vitest watch
pnpm test:coverage        # vitest + v8 coverage

pnpm types                # astro check + tsc --noEmit
pnpm lint                 # biome check .
pnpm lint:fix             # biome check --write .
pnpm knip                 # unused files / deps / exports
pnpm gen:llms-txt         # regenerate llms.txt after editing AGENTS.md or .claude/rules/ (a test checks it)

pnpm deps                 # check minor + patch updates
pnpm deps:update          # apply them
pnpm deps:major           # show major updates
pnpm deps:report          # keep one issue listing the major upgrades available (--dry-run prints them)
pnpm release              # semantic-release (CI only)
```

If `--with-db` was passed during `init-project`, you also get `db:generate:{dev,staging,production}`, `db:migrate:*`, `db:pull:*`, `db:studio`, and `db:seed:*` — all wired through `dotenvx run -f .dev.vars{,.staging,.production}`.

## Local URLs

`PORT` sets the port of `pnpm dev` (default 3000) and `pnpm preview` (default 4321), through `scripts/server-port.ts`. Keep `--port` out of the `dev` script.

When another program holds the port, the address it listens on decides:

- `pnpm dev` exits when the port is held on `::1`, and never moves to another port
- When the port is held only on `127.0.0.1`, `0.0.0.0` or `::`, `pnpm dev` shares the port number: `http://127.0.0.1:<port>` reaches the other program, Astro answers on `http://[::1]:<port>`
- `pnpm preview` does not fail on a taken port: it shares it or starts on the next one, and the address it prints can be wrong
- `lsof -nP -iTCP:<port> -sTCP:LISTEN` shows who holds a port

`pnpm dev:portless` (opt-in, [portless](https://portless.sh)) serves the app at `https://<name>.localhost`, where `<name>` is the `package.json` name. A linked git worktree gets `https://<branch>.<name>.localhost`, with the part of the branch after its last `/`.

- The first run asks for `sudo` (port 443) and adds a local certificate authority to the system trust store, so leave it to a person
- `PORTLESS=0 pnpm dev:portless` bypasses portless and runs plain `pnpm dev`
- `pnpm exec portless clean` undoes the setup: portless's state and its trusted certificate, for every project on the machine

Under an AI agent `astro dev` runs in the background: the command returns and the server stays. Stop it with `pnpm exec astro dev stop`. While it runs, a second `pnpm dev` in the same checkout reports it instead of starting another.

## Architecture

Prefer **deep modules** (Ousterhout): small interface hiding large implementation. Test at module boundaries, not internals. See `.claude/rules/deep-modules.md`.

Topic rules live in `.claude/rules/` and load in every session, except those with a `paths:` header, which load once a matching file is read: `.claude/rules/cloudflare-deployment.md` (`cloudflare.config.ts`), `.claude/rules/frontend/tailwind-v4.md` (`*.css`, `*.astro`), `.claude/rules/db/drizzle-errors.md` (the `--with-db` data layer).

## Cloudflare runtime

Access bindings through `import { env } from "cloudflare:workers"` — this is the only supported pattern (`Astro.locals.runtime.env` was removed in Astro 6 and throws). `env` is typed from `cloudflare.config.ts`. Secrets, custom domains, HTTPS and redirect loops: `.claude/rules/cloudflare-deployment.md`.

`cloudflare.config.ts` declares three environments, each its own Worker, selected by mode: `--mode dev`, `--mode staging`, `--mode production`. A build that names no mode runs as `production` too; `astro.config.mjs` refuses that mode unless the command line names it, so a build or deploy without `--mode` fails instead of shipping (`scripts/cloudflare-config.test.ts`). Deploy with `pnpm deploy:staging` / `pnpm deploy:production`. Deploys are manual by design — CI gates the build but never ships. The CLI is `cf`; Wrangler does not read this config, so don't add it.

Secrets live in `.dev.vars` / `.dev.vars.staging` / `.dev.vars.production` locally (never committed) and in each deployed Worker (`pnpm cf workers secrets update`). `.dev.vars.<mode>` replaces `.dev.vars`, never merges with it. Declare every secret in the config's `secrets`: `pnpm dev` drops an undeclared key, while `--secrets-file` uploads it. Add its name to the three `.dev.vars*.example` files and to `SECRET_ENV_NAMES` too (`scripts/cloudflare-config.test.ts` checks both).

## Verification

Max 500 lines per source file — split if exceeding.

<important if="you have finished implementing or modifying code">
Run manually before declaring done:
1. `pnpm types` — astro check + tsc --noEmit
2. `pnpm test` — vitest
3. `pnpm lint` — biome
4. `pnpm knip` — no unused files/deps/exports
</important>

<important if="you are writing or modifying tests">
- Tests live next to source as `*.test.ts`, mirrored name (`foo.ts` ↔ `foo.test.ts`)
- Vitest with globals enabled — no need to import `describe` / `it` / `expect`
- Globals are typed via `"vitest/globals"` in `tsconfig.json` (`types` array)
- Path alias `@` resolves to `src/`
- `src/pages/**` excluded from test discovery — extract endpoint logic into a `src/<domain>/` module and test that instead. `src/health/` and `src/pages/api/health.ts` are the shipped example of the split
- **Test only the module's public boundary** (exported functions), not internals — see `.claude/rules/deep-modules.md`
- **Pure functions only** in unit tests. For code that touches fs / network / process, extract a pure helper and test it; cover the side-effecting orchestrator with a separate integration test (`scripts/init-project.test.ts` runs `scripts/init-project.ts` in a scratch copy)
- Reference: `scripts/init-project-lib.test.ts` shows the convention — `describe` per exported function, `it.each` for parametric cases
</important>

<important if="you are creating or reviewing design documents">
- `/docs` is the single source of truth for business requirements
- Apply review notes/status updates directly in the corresponding design doc
- Never create separate md files for reviews/audits/analyses unless explicitly asked
</important>
