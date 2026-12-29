# Support

## Getting Help

### Documentation

- **Project setup**: See `README.md`
- **Contributing**: See `CONTRIBUTING.md`
- **Project context**: `AGENTS.md` + `.claude/rules/*`
- **Design docs and decisions**: `docs/` and `docs/decisions/`

### Questions

- **GitHub Issues**: For bugs and feature requests
- **GitHub Discussions**: For questions and ideas (if enabled)

## Before Asking

1. Check existing issues for similar questions
2. Read `AGENTS.md` and the relevant `.claude/rules/` files
3. Check `README.md` → "Project Structure" for layout, and "Cloudflare Integration" for configuration, secrets and deploys

## Reporting Bugs

Include:
- Steps to reproduce
- Expected vs actual behavior
- Environment (OS, Node version, pnpm version)
- The command that failed (`pnpm dev`, `pnpm build`, `pnpm deploy:staging`, …) and its mode
- Relevant error messages/logs, with secrets removed. An `/api` error carries an `X-Request-Id` header: include it

## Feature Requests

Open an issue with:
- Use case description
- Proposed solution (optional)
- Alternatives considered
