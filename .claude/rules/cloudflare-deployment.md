---
paths:
  - "cloudflare.config.ts"
  - ".dev.vars*"
---

# Cloudflare Deployment Rules

The config is `cloudflare.config.ts` and the CLI is `cf`. Cloudflare's docs often show Wrangler: translate with `pnpm cf cli search "<task>"`, and never add a `wrangler.jsonc`.

## Environments

- `--mode` selects the environment: `dev`, `staging`, `production`. Nothing else does; the `CLOUDFLARE_ENV` binding is a label for the app to read
- `production` is also the mode of a build that names none, so `astro.config.mjs` refuses it unless `--mode production` is on the command line. Never loosen that guard: it is all that stops a bare `cf deploy` from shipping to production
- A value that differs per environment is an expression on `environment` in the config. Everything else is shared by all three

## Secrets

- Declare every secret in the config's `secrets`. `pnpm dev` drops an undeclared key and warns; `--secrets-file` uploads it, so it works deployed and not locally
- Add a new secret's name to the three `.dev.vars*.example` files and to `SECRET_ENV_NAMES` in `src/api-errors/redaction.ts`. `scripts/cloudflare-config.test.ts` checks both
- Keep each `.dev.vars.<mode>` complete. It replaces `.dev.vars`; the two are never merged
- `astro check` (so `pnpm types`) and `astro sync` always run in mode `production`: they load `.dev.vars.production`, when it exists, into `process.env`. Code that runs there and reads `process.env` gets production's secrets
- A missing or empty secret does not fail the build, and `pnpm dev` only warns. Code that needs one throws an `InvariantError` when it is absent
- Never read a secret in a page with `export const prerender = true`: the build runs it with the local values and writes the result into public HTML
- Never put a secret in `bindings.text()`: it is committed, and readable in the dashboard
- Deployed Worker: `pnpm cf workers secrets update <NAME> --worker <worker> --type secret_text`, value on standard input. First deploy: `pnpm deploy:staging --secrets-file .dev.vars.staging`. It fails when a declared secret is missing from the file, but uploads an empty one as an empty string. It expands `$VAR` inside values and lets variables of the shell override the file, so set a value containing `$` with the first command

## Custom Domains vs Routes

- Prefer `domains` over a fetch trigger with a `zone` — custom domains auto-create DNS records and SSL certs; routes require manual DNS setup
- A fetch trigger's `zone` needs a pre-existing proxied DNS record or requests fail with `ERR_NAME_NOT_RESOLVED`

```ts
// Good: auto-creates DNS + SSL
domains: ["app.example.com"],

// Fragile: requires manual DNS record
triggers: [triggers.fetch({ pattern: "app.example.com/*", zone: "example.com" })],
```

## HTTP→HTTPS Enforcement

- NEVER use Cloudflare "Redirect from HTTP to HTTPS" redirect rule template — it intercepts requests before Workers and causes 301 self-redirect loops on Worker custom domains
- USE "Always Use HTTPS" toggle in SSL/TLS → Edge Certificates instead — operates at TLS layer, doesn't conflict with Workers

## SSL/TLS Mode

- Zone SSL/TLS encryption mode MUST be **Full** or **Full (strict)**, never Flexible
- Flexible + any HTTPS redirect = infinite redirect loop

## Debugging "Too Many Redirects"

1. `curl -sI https://domain/path` — check if response is 301 to same URL
2. If `server: cloudflare` with no app headers → request never reached Worker
3. Check: Redirect Rules > Page Rules > SSL mode > Worker binding
4. Disable redirect rules first — most common culprit with Workers
