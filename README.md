# Astro on Cloudflare

*AI agent index: [llms.txt](./llms.txt) — generated from `AGENTS.md` and `.claude/` by `pnpm gen:llms-txt`, served at `/llms.txt`*

A production-ready **template** for building content-first sites and SSR apps on Cloudflare Workers with Astro. Ships with Tailwind CSS v4, native Astro API endpoints, a strict Biome + Vitest toolchain, an optional Drizzle + Neon data layer, and the full Auditmos baseline (simple-git-hooks, knip, taze, semantic-release, `.claude/` rules).

Use it as the starting point for your next project — clone it, rename it, decide whether you want the data layer, and start shipping.

## Using this Template

1. Click **Use this template** on GitHub (or `gh repo create --template`).
2. `pnpm install`.
3. `pnpm run init-project` — prompts for a kebab-case project name, renames `cloudflare.config.ts` + `package.json`, and fans out `.env.example` → `.env` and `.dev.vars{,.staging,.production}.example` → `.dev.vars` / `.dev.vars.staging` / `.dev.vars.production`. Pass `--with-db` to add the Drizzle/Neon data layer scaffolding. Idempotent — re-runnable, never overwrites filled-in files.
4. *(Only if `--with-db`)* Provision a Neon database and fill `DATABASE_HOST/USERNAME/PASSWORD` in `.dev.vars` (and the staging/production variants when you deploy them).
5. Run `pnpm cf-typegen && pnpm dev`.

See [Quick Start](#quick-start) below for the dev-loop commands.

## Why this template

- **Edge-first** — Astro `output: "server"` running on Cloudflare Workers via `@astrojs/cloudflare`. Bindings typed automatically from `cloudflare.config.ts`.
- **No framework lock-in** — pure Astro by default. Add React/Vue/Svelte islands per project with `pnpm astro add <integration>` only when you actually need them.
- **Type-safe end-to-end** — `astro check` + strict TypeScript, Zod at every endpoint boundary, typed Cloudflare `Env`.
- **Three environments** — `dev`, `staging`, `production` shipped out of the box, one Worker each. Deploy with `pnpm deploy:staging` / `pnpm deploy:production`.
- **Agent-friendly** — project rules in `.claude/rules/` load automatically; the situational ones (deployment, Tailwind, Drizzle) only once the agent opens a matching file. Mirrors the conventions of every other Auditmos template repo (`saas-on-cf`, `tstack-on-cf`, `hono-on-cf`).

## Quick Start

```bash
# Install dependencies
pnpm install

# Generate Cloudflare Env types
pnpm cf-typegen

# Start the dev server
pnpm dev
```

The app runs on http://localhost:3000. Pick another port with `PORT=3111 pnpm dev`.

What happens when another program holds the port depends on the address it listens on:

- `pnpm dev` exits when the port is held on `::1`. It never moves to another port.
- When the port is held only on `127.0.0.1`, `0.0.0.0` or `::`, `pnpm dev` shares the port number: `http://127.0.0.1:<port>` reaches the other program, and the app answers on `http://[::1]:<port>`.
- `pnpm preview` does not fail on a taken port. It shares it or starts on the next one, and the address it prints can be wrong.

To see who holds a port, run `lsof -nP -iTCP:<port> -sTCP:LISTEN`.

### Named local URLs

`pnpm dev:portless` serves the app at `https://<name>.localhost` through [portless](https://portless.sh), so several projects can run at once without sharing a port. `<name>` is the `package.json` name, which `pnpm run init-project` sets. A linked git worktree gets its own URL, `https://<branch>.<name>.localhost`; for a branch such as `feat/fix-ui`, only the part after the last `/` is used.

It is opt-in because the first run changes your machine: it asks for `sudo` to listen on port 443, and adds a local certificate authority to the system trust store.

- **Bypass it:** `PORTLESS=0 pnpm dev:portless` runs plain `pnpm dev`.
- **Undo it:** `pnpm exec portless clean` removes portless's state and its trusted certificate, for every project on the machine.

### Under an AI agent

When an AI agent runs `astro dev`, the server starts in the background and stays up after the command returns. Stop it with `pnpm exec astro dev stop`. While it runs, a second `pnpm dev` in the same checkout reports it instead of starting another.

## Scripts

| Script | Purpose |
|--------|---------|
| `pnpm dev` | Dev server on port 3000, or on `PORT` (Astro + Vite) |
| `pnpm dev:portless` | The same at a [named local URL](#named-local-urls) |
| `pnpm build` | Optimised build of the dev environment, to `.cloudflare/output` |
| `pnpm perf:report` | Report raw and Brotli sizes of built client JS and CSS after `pnpm build` |
| `pnpm preview` | Preview the last build locally, on port 4321 or `PORT` |
| `pnpm deploy:dev` / `pnpm deploy:staging` / `pnpm deploy:production` | Build and deploy to the named Cloudflare environment |
| `pnpm cf-typegen` | Generate `Env` types from `cloudflare.config.ts` |
| `pnpm cf <command>` | Cloudflare's CLI: sign in, secrets, logs, resources |
| `pnpm test` / `pnpm test:watch` / `pnpm test:coverage` | Vitest |
| `pnpm types` | `astro check` + `tsc --noEmit` |
| `pnpm lint` / `pnpm lint:fix` | Biome check / auto-fix |
| `pnpm knip` | Detect unused files, deps, and exports |
| `pnpm deps` / `pnpm deps:update` | Check / apply dependency updates via taze |
| `pnpm deps:major` / `pnpm deps:major:update` | Show / apply major updates — a decision, never automated |
| `pnpm deps:report` | Keep one issue listing the major upgrades available, as the monthly job does (`--dry-run` prints the list and touches no issue) |
| `pnpm release` | semantic-release (CI only) |

If you opted into the data layer with `--with-db`, you also get `db:generate:{dev,staging,production}`, `db:migrate:*`, `db:pull:*`, `db:studio`, and `db:seed:*` — all wired through `@dotenvx/dotenvx`.

CI publishes the client asset report in the job summary after each build. It counts each emitted JS and CSS file in the Worker's assets once, including chunks used only by some routes. To measure a specific route's first view, check a cold browser load of `pnpm preview` for the files it requests and any JS or CSS inlined in the HTML.

## Project Structure

```
src/
├── pages/                       # File-based routes
│   ├── index.astro              # Landing page
│   ├── 500.astro                # Shown when a page throws; /api errors stay JSON
│   ├── sitemap.xml.ts           # Sitemap route (SSR — nothing here is prerendered)
│   ├── robots.txt.ts            # Robots route, pointing at the sitemap
│   └── api/                     # API endpoints (./api/<name>.ts)
│       └── health.ts            # Exemplar: parse, delegate, answer through unwrap
├── health/                      # The pure module it delegates to, plus its tests
├── core/
│   └── errors.ts                # AppError, InvariantError, Result<T>, unwrap
├── api-errors/                  # The one /api error renderer: X-Request-Id, JSON errors
├── seo/                         # Sitemap, robots and link-preview tags
├── middleware.ts                # Renders through api-errors, then applies the security-header baseline
├── security-headers/            # That baseline — the only place a security header is named
├── layouts/
│   └── Layout.astro             # Shared HTML shell
├── styles/
│   └── globals.css              # Tailwind v4 entry
└── env.d.ts                     # App.Locals typed against CF Env
```

Path alias `@/*` resolves to `src/*`.

Reusable components get their own folder under `src/` when a second page needs one,
and a domain module gets `src/<domain>/` when the domain appears — following
`src/health/`. The template ships no empty directories waiting to be filled.
`docs/` holds business requirements and design docs; `plans/` holds phased
implementation plans.

## Cloudflare Integration

### Worker configuration

[`cloudflare.config.ts`](./cloudflare.config.ts) is the source of truth — read the values there,
not here. This README used to reproduce the file inline, which meant the weekly
dependency bot bumped the real compatibility date and left the copy a little more
wrong every time. The copy is gone rather than synced: teaching the bot to rewrite
prose automates a problem better deleted. `scripts/docs-truth.test.ts` fails if a
copy is reintroduced.

What the file declares:

- Worker name, entrypoint, compatibility date and flags (`nodejs_compat`)
- The three environments, one Worker each, and the `--mode` that selects each
- `secrets` — the secrets the Worker reads; `pnpm dev` drops one that is not declared here
- Static assets served through the `ASSETS` binding
- `observability` with an explicit head sampling rate
- Commented examples for the bindings you are most likely to add next

Conventions:

- One CLI: `cf`. Wrangler does not read `cloudflare.config.ts`, so don't add it back.
- Prefer `domains` over fetch triggers with a `zone` — see [`.claude/rules/cloudflare-deployment.md`](./.claude/rules/cloudflare-deployment.md).
- `env` is typed from the file itself. The generated part (`.cloudflare/types/`) is not committed: `pnpm install`, `pnpm dev` and `pnpm build` write it, and so does `pnpm cf-typegen`.

### Accessing bindings

```ts
// src/pages/api/hello.ts
import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";

export const GET: APIRoute = () => Response.json({ env: env.CLOUDFLARE_ENV });
```

The `Astro.locals.runtime` proxy was removed in Astro 6 — `import { env } from "cloudflare:workers"` is the only supported path for bindings and vars.

### Secrets & environments

Local secrets live in files that are never committed, and the mode picks **one** of them:

| Command | Mode | File |
|---------|------|------|
| `pnpm dev` | `development` | `.dev.vars` |
| `pnpm dev --mode staging` | `staging` | `.dev.vars.staging` |
| `pnpm dev --mode production` | `production` | `.dev.vars.production` |

`.dev.vars.<mode>` replaces `.dev.vars`; the two are not merged, so each file holds every key.

To add a secret:

1. Declare it in `cloudflare.config.ts`, in `secrets`: `API_TOKEN: bindings.secret(),`. Undeclared, it has no type and `pnpm dev` drops it.
2. Add its name, without a value, to the three `.dev.vars*.example` files, and to `SECRET_ENV_NAMES` in `src/api-errors/redaction.ts`, which keeps its value out of the error log. A test fails until both are done.
3. Add its value to every `.dev.vars*` file you use.
4. Give each deployed Worker its own value. The command reads the value from standard input:

```bash
pnpm cf workers secrets update API_TOKEN --worker <project>-staging --type secret_text
```

A Worker that does not exist yet cannot take one, so send the secrets with its first deploy: `pnpm deploy:staging --secrets-file .dev.vars.staging`. That uploads every key in the file, declared or not. If a declared secret is missing from the file, the first deploy fails; one left empty is uploaded empty, and the deploy succeeds.

`pnpm dev` only warns about a secret that is missing, empty or undeclared, and a build says nothing, so code that needs one should throw an `InvariantError` without it. More in [`.claude/rules/cloudflare-deployment.md`](./.claude/rules/cloudflare-deployment.md).

### Site URL, sitemap and robots

`astro.config.mjs` reads the site origin from `SITE_URL`, falling back to a
placeholder. It is a **build-time** value — not a Worker binding — so it is set on
the build, and every deploy script builds first:

```bash
SITE_URL=https://staging.example.com pnpm deploy:staging
```

That origin is what canonical URLs, `/sitemap.xml` and `/robots.txt` resolve
against. Left unset, all three fall back to the origin the request arrived on,
which is right often enough to be safe and never as good as configuring it.

Both files are routes rather than static assets ([`src/pages/sitemap.xml.ts`](./src/pages/sitemap.xml.ts),
[`src/pages/robots.txt.ts`](./src/pages/robots.txt.ts)) — this template renders on
demand and prerenders nothing, so a build-time sitemap integration would have no
routes to enumerate. Link-preview tags come from the same module,
[`src/seo/`](./src/seo/), driven by the layout's `title` and `description` props.

### Deploying

```bash
pnpm cf auth login      # once per machine

pnpm deploy:dev         # cf deploy --mode dev
pnpm deploy:staging     # cf deploy --mode staging
pnpm deploy:production  # cf deploy --mode production
```

Each one builds, then deploys. Add `--dry-run` to build and validate without deploying; it needs no sign-in.

Instead of signing in, you can set `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` in `.env`. A token there takes precedence over the login.

Every deploy names its environment, and one that does not fails: a build without `--mode` runs as `production`, and `astro.config.mjs` refuses that mode unless `--mode production` is on the command line. `deploy` alone cannot be a script here, since pnpm has a built-in command of that name. `scripts/deploy-scripts.test.ts` and `scripts/cloudflare-config.test.ts` hold all of this in place.

The first deploy creates the KV namespace Astro sessions use (`SESSION`). Pass `--no-provision` to make it fail instead of creating anything.

**Deploys are manual by design.** CI gates lint, types, tests, dead code and the build, but never ships — a template its consumers clone must not demand a `CLOUDFLARE_API_TOKEN` they have not created. To automate it for your own project, add a workflow step running one of the commands above with `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in the job environment; see [`cf` in CI](https://developers.cloudflare.com/cf/ci/).

## Optional: Drizzle + Neon data layer

Re-run `pnpm run init-project --with-db` (or pass the flag the first time) to scaffold:

- `drizzle-{dev,staging,production}.config.ts`
- `src/db/{setup.ts,errors.ts,schema.ts,index.ts}` (`getDb()` throws `InvariantError` before `initDatabase()`; `errors.ts` holds `isUniqueViolation`) and `src/db/migrations/{dev,staging,production}/`
- `db:*` scripts wired through `@dotenvx/dotenvx`
- `DATABASE_HOST/USERNAME/PASSWORD` declared as secrets in `cloudflare.config.ts`, with keys in every `.dev.vars{,.staging,.production}.example`

Same conventions as `tstack-on-cf` and `hono-on-cf`: domain-per-folder, narrow public API, per-env migration directories.

## Agent Rules & Design Docs

This template is set up for agent-assisted development:

- `AGENTS.md` — project-wide agent guide. Claude Code reads it from version 2.1.277 on, as long as there is no `CLAUDE.md` beside it or in a folder above.
- `.claude/rules/` — topic rules (`general.md`, `deep-modules.md`, `error-handling.md`, `atomic-imports.md`, `frontend/astro.md`, `api/astro-endpoints.md`) that load in every session, plus `cloudflare-deployment.md`, `frontend/tailwind-v4.md` and `db/drizzle-errors.md`, scoped by a `paths:` header to the files they concern.
- `/docs` — single source of truth for business requirements / design docs.
- `llms.txt` — the agent index, **generated** from `AGENTS.md` and `.claude/rules/` by `pnpm gen:llms-txt`. `public/llms.txt` symlinks to it so a deployed clone serves it at `/llms.txt`; there is no second copy to keep in sync. A drift test fails if the committed file falls behind the tree.

## Learn More

- **[Astro](https://docs.astro.build/)** — content-first framework with islands architecture
- **[@astrojs/cloudflare](https://docs.astro.build/en/guides/integrations-guide/cloudflare/)** — Cloudflare Workers adapter
- **[Tailwind CSS v4](https://tailwindcss.com/docs/installation/using-vite)** — utility-first CSS, configured via CSS
- **[Cloudflare Workers](https://developers.cloudflare.com/workers/)** — edge computing platform
- **[Biome](https://biomejs.dev/)** — fast formatter and linter
- **[Drizzle ORM](https://orm.drizzle.team/)** *(when `--with-db`)* — type-safe SQL
- **[Neon](https://neon.tech/)** *(when `--with-db`)* — serverless Postgres

## License

Open source under the [ISC License](LICENSE).
