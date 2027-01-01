# Contributing to Astro on Cloudflare

Thanks for your interest in contributing to Astro on Cloudflare!
This guide will help you get started.

## Setup

Node 24 or newer (CI runs the exact version in `.node-version`) and pnpm 12.

```bash
pnpm install    # also installs the git hooks and generates the Env types
pnpm dev        # http://localhost:3000, or PORT
```

No secret or database is needed to run the template as it ships.

## Code Style

- Use TypeScript
- Follow existing code patterns
- `pnpm lint:fix` formats and fixes what Biome can
- Tests sit next to their source as `*.test.ts`. Files under `src/pages/` are not picked up as tests, so put an endpoint's logic in a `src/<domain>/` module and test that, as `src/health/` does

## Working with Claude Code

| File | Role |
|------|------|
| `AGENTS.md` | Project-wide context: stack, structure, commands |
| `.claude/rules/*` | Topic rules. They load in every session, or once a matching file is read when they have a `paths:` header |
| `docs/` | Business requirements and design docs |
| `docs/decisions/` | Architecture decisions, one file per topic. Read before re-litigating one |
| `plans/` | Phased implementation plans |

`README.md` → "Project Structure" describes the layout of `src/`.

## Checks

CI runs these on every pull request, and all must pass. The tests run in a job of their own:

```bash
pnpm peers check    # no unmet peer dependency
pnpm lint:ci        # Biome
pnpm types          # astro check + tsc --noEmit
pnpm knip           # no unused files, dependencies or exports
pnpm build          # build of the dev environment
pnpm test           # Vitest
```

The git hooks run part of them for you: `pnpm lint:ci` before a commit, `pnpm types` and `pnpm knip` before a push.

## Pull Requests

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/my-feature`)
3. Make your changes
4. Run the checks above locally
5. Commit with a [Conventional Commits](https://www.conventionalcommits.org/) message — `feat:`, `fix:`, etc. The type decides the release (see below)
6. Push and open a PR. Add a detailed description of your changes and attach a screenshot if you made UI changes.

## Releases

A push to `main` is a release. The Release workflow first runs the job `Plan`, which looks up whether the merged pull request passed CI on the same git tree. If it did, the checks are skipped. If not, or in any doubt, the same checks as on a pull request run (`docs/decisions/ci-speed.md`). Then semantic-release reads the commits since the last tag, updates `CHANGELOG.md` and publishes the GitHub release. Nobody sets a version by hand.

| Commit | Release |
|--------|---------|
| `feat:` | minor |
| `fix:`, `perf:`, `revert:`, `refactor:` | patch |
| Any type with a `BREAKING CHANGE:` footer | major |
| `docs:`, `chore:`, `ci:`, `style:`, `test:`, `build:` | none |

The rules are in `.releaserc.json`. Write the footer for a breaking change: `feat!:` without it does not match the commit format and releases nothing.

A release deploys nothing. Deploys are manual: `pnpm deploy:dev`, `pnpm deploy:staging` or `pnpm deploy:production`.

## Dependencies

- A weekly job opens a pull request with the minor and patch updates (`pnpm deps:update`)
- A major is taken on purpose (`pnpm deps:major` shows them). A monthly job lists the ones available in one issue
- Dependabot opens pull requests for GitHub Actions and for npm security advisories only
