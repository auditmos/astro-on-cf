# Decision: a merge skips the checks its pull request passed on the same tree, and the tests run in a job of their own

**Status:** accepted · **Applies to:** `.github/workflows/ci.yml`, `.github/workflows/release.yml`, `scripts/tested-tree.ts`, `scripts/init-project.test.ts`, `scripts/biome-plugins.test.ts`

## Problem

Every merge ran the whole of CI again on code its pull request had just checked, and
the tests waited for one file whose cases ran one after another.

## Decision

**1. A push to main skips the checks when its tree already passed them.**
The job `Plan` in `release.yml` runs `scripts/tested-tree.ts` and decides once for the
whole of `ci.yml`. A CI run names the git tree it checked out in a step,
`Tested tree <sha>`, at the end of the job `Checks`. For a pull request that is its
merge into main, not the branch alone. `Plan` skips only when all of this holds:

| Evidence | Otherwise |
|---|---|
| The pushed commit is the merge of exactly one pull request into this branch | A direct push runs every check |
| The pull request comes from this repository | A fork's pull request runs every check |
| Every CI run on the pull request's last commit is finished, and green if it had a job | A red, cancelled or unfinished run means every check runs |
| Those runs can be no other pull request's: same branch, a base that never changed, no other pull request from that branch that has the same commit, is open or changed since this one opened | A run of a weaker `ci.yml` could name any tree, so every check runs |
| One of those runs names the pushed commit's tree, and all its jobs passed, the tests included | If main moved on since, the tree differs and every check runs |

- An error, a timeout, a cut-short list or a failed `Plan` runs every check. The log of
  `Plan` says why
- A run GitHub parked for approval has no job and checked nothing, so it is ignored.
  The weekly bots' checks come from a dispatched run
- `release.yml`, `scripts/tested-tree.ts` and its test are the same in all five
  templates. Change one, change the others

**2. The tests have a job of their own.** They take about as long as the lint, the type
check, knip and the build together, so the two jobs end at about the same time.

**3. The slow test files start fewer processes and wait for none.** The runner has 4
vCPUs (2 in a private repository), and vitest uses all but one.
`scripts/init-project.test.ts` runs its cases concurrently, each in a sandbox of its own.
`scripts/biome-plugins.test.ts` lints all its probes in one Biome run, not one run each.

## Alternatives

- **The tests in the background of one job** (`background: true`). Tried and measured: the
  steps compete for two physical cores, and the job took 38 to 45 s against 42 s before.
  The lint would also have to finish first, because
  `src/__fixtures__/floating-promise.test.ts` stages a file under `src/` that it rejects
- **More test jobs.** Each job repeats about 17 s of setup, more than the tests take
- **Comparing the merge with the branch's own tree.** The run checks the merge with
  main, which differs from the branch when main is ahead
- **Dropping the pnpm cache.** Restoring it takes about as long as it saves, so it is
  neither a gain nor a loss worth a change

## Cost

A private project pays for every started minute of each job, so a run of CI costs two
minutes instead of one. A skipped run costs the one minute of `Plan`. Public repositories
pay nothing. A direct push waits about 10 s for `Plan` before its checks start.

## What this does not cover

Nothing here deploys: a release ends at the GitHub release, and deploys are manual. A
project that adds a deploy job to CI decides there what to skip, against the commit that
is live, and keeps its own health check and rollback.
