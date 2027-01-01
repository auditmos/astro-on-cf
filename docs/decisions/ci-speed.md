# Decision: a merge skips the checks its pull request passed on the same tree, and CI runs in one job

**Status:** accepted · **Applies to:** `.github/workflows/ci.yml`, `.github/workflows/release.yml`, `scripts/tested-tree.ts`, `scripts/init-project.test.ts`, `scripts/biome-plugins.test.ts`

## Problem

Every merge ran the whole of CI again on code its pull request had just checked, and
the tests waited for one file whose cases ran one after another.

## Decision

**1. A push to main skips the checks when its tree already passed them.**
A passing pull request run leaves an artifact named `checked-tree-<tree>`, where
`<tree>` is the git tree it checked out: the merge of the pull request into main, not
the branch alone. On a push, `scripts/tested-tree.ts find` skips only when all of
this holds:

| Evidence | Otherwise |
|---|---|
| The pushed commit is the merge of exactly one pull request into this branch | A direct push runs every check |
| CI ran on that pull request's last commit, and every run that had a job is green | A red, cancelled or unfinished run means every check runs |
| One of those runs left an unexpired artifact that names the pushed commit's tree | If main moved on since, the tree differs and every check runs |

- An error, a timeout, a missing permission or a cut-short list runs every check, and
  the job summary says why
- A run GitHub parked for approval has no job and checked nothing, so it is ignored.
  The weekly bots' checks come from a dispatched run
- The artifact's name alone proves nothing, since a pull request can edit its own
  workflow. It counts only when it comes from a run of the pull request that was merged
- Artifacts expire after 7 days, so an older result is never trusted

**2. The tests run beside the type check, knip and the build, in the same job.** The
lint finishes first: `src/__fixtures__/floating-promise.test.ts` stages a file under
`src/` that the lint must reject. The type check, knip and the build stay in sequence,
because the type check and the build both write `.astro/`.

**3. The slow test files start fewer processes and wait for none.** The runner has 4
vCPUs (2 in a private repository), so once the steps overlap, processor time is the limit.
`scripts/init-project.test.ts` runs its cases concurrently, each in a sandbox of its own.
`scripts/biome-plugins.test.ts` lints all its probes in one Biome run, not one run each.

## Alternatives

- **A second job for the tests.** An estimated 7 s faster, since the two halves would not
  share a processor. But each job repeats about 17 s of setup, and a private project pays
  for every started minute of each job: two per run instead of one. Worth another look
  when the tests alone take over a minute
- **Comparing the merge with the branch's own tree.** The run checks the merge with
  main, which differs from the branch when main is ahead
- **Dropping the pnpm cache.** Restoring it takes about as long as it saves, so it is
  neither a gain nor a loss worth a change

## What this does not cover

Nothing here deploys: a release ends at the GitHub release, and deploys are manual. A
project that adds a deploy job to CI decides there what to skip, against the commit that
is live, and keeps its own health check and rollback.
