/**
 * Contract test for the CI workflow set.
 *
 * The gap this closes: the release pipeline ran lint, types, test and knip but
 * never the build, so a change that type-checked and did not compile merged green
 * and was only discovered on a laptop at deploy time. The build is the check that
 * matters here — the others cannot substitute for it.
 *
 * The checks live in ci.yml alone. A pull request runs them, and release.yml
 * calls the same file before it releases, so the two lists cannot drift apart.
 *
 * Asserting over the parsed YAML (rather than trusting review) means the gate
 * cannot be silently removed by a later edit to the workflow files. See issue #18.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "yaml";

type Step = {
	id?: string;
	if?: string;
	background?: boolean;
	wait?: string;
	"continue-on-error"?: boolean;
	name?: string;
	run?: string;
	uses?: string;
	with?: Record<string, unknown>;
	env?: Record<string, unknown>;
};
type Job = {
	steps?: Step[];
	uses?: string;
	needs?: string | string[];
	permissions?: Record<string, string>;
};
type Workflow = {
	permissions?: Record<string, string>;
	on?: Record<string, unknown>;
	env?: Record<string, unknown>;
	jobs?: Record<string, Job>;
};

const WORKFLOW_DIR = resolve(import.meta.dirname, "..", ".github", "workflows");

function readWorkflow(file: string): Workflow {
	return parse(readFileSync(resolve(WORKFLOW_DIR, file), "utf8")) as Workflow;
}

function steps(workflow: Workflow): Step[] {
	return Object.values(workflow.jobs ?? {}).flatMap((job) => job.steps ?? []);
}

function runCommands(workflow: Workflow): string[] {
	return steps(workflow)
		.map((step) => step.run)
		.filter((run): run is string => typeof run === "string");
}

function runsCommand(workflow: Workflow, command: string): boolean {
	return runCommands(workflow).some((run) => run.includes(command));
}

/** Every check a change must pass. `build` is the point of issue #18. */
const REQUIRED_CHECKS = [
	["peer dependency check", "pnpm peers check"],
	["lint", "pnpm run lint:ci"],
	["type check", "pnpm run types"],
	["test", "pnpm run test"],
	["dead-code check", "pnpm run knip"],
	["build", "pnpm run build"],
] as const;

describe("ci workflow", () => {
	const ci = readWorkflow("ci.yml");

	it("triggers on pull requests", () => {
		expect(ci.on).toHaveProperty("pull_request");
	});

	// A push to main is a release, and release.yml runs these checks by calling
	// this file. A push trigger here would run them a second time.
	it("has no push trigger, and can be called by the release workflow", () => {
		expect(ci.on).not.toHaveProperty("push");
		expect(ci.on).toHaveProperty("workflow_call");
	});

	it("puts every step in the one job the other templates name the same", () => {
		expect(Object.keys(ci.jobs ?? {})).toEqual(["checks"]);
		expect((ci.jobs?.checks as { name?: string } | undefined)?.name).toBe("Checks");
	});

	it.each(REQUIRED_CHECKS)("runs the %s", (_label, command) => {
		expect(runsCommand(ci, command)).toBe(true);
	});

	// pnpm skips its peer check when it installs from a lockfile, so an unmet
	// peer installs cleanly and only shows as a broken build.
	it("checks peer dependencies after the install and before the build", () => {
		const commands = runCommands(ci);
		const install = commands.indexOf("pnpm install --frozen-lockfile");
		const peers = commands.indexOf("pnpm peers check");
		expect(install).toBeGreaterThanOrEqual(0);
		expect(peers).toBeGreaterThan(install);
		expect(peers).toBeLessThan(commands.indexOf("pnpm run build"));
	});

	it("reports client asset sizes after the build in the checks job", () => {
		const commands = ci.jobs?.checks?.steps?.map((step) => step.run) ?? [];
		const build = commands.indexOf("pnpm run build");
		const report = commands.findIndex((run) => run?.includes("run perf:report"));
		expect(build).toBeGreaterThanOrEqual(0);
		expect(report).toBeGreaterThan(build);
		expect(commands[report]).toContain("$GITHUB_STEP_SUMMARY");
	});

	it("does not install git hooks into the runner", () => {
		expect(ci.env?.SKIP_SIMPLE_GIT_HOOKS).toBe("1");
	});
});

// docs/decisions/ci-speed.md: a merge skips the checks its pull request passed, and
// the tests run beside the other checks.
describe("ci workflow shortcuts", () => {
	const ci = readWorkflow("ci.yml");
	const all = steps(ci);
	const indexOf = (run: string): number => all.findIndex((step) => step.run === run);
	const find = indexOf("node scripts/tested-tree.ts find");
	const record = indexOf("node scripts/tested-tree.ts record");
	const test = indexOf("pnpm run test");
	const wait = all.findIndex((step) => step.wait !== undefined);

	it("looks for an earlier pass on a push only, and survives a lookup that fails", () => {
		expect(all[find]).toMatchObject({
			id: "tested",
			if: "github.event_name == 'push'",
			"continue-on-error": true,
		});
	});

	// `!= 'true'` and not `== 'false'`: a lookup that said nothing runs every check.
	it("skips a check for that reason and no other", () => {
		expect(find).toBe(1);
		const checks = all.slice(find + 1, wait);
		expect(checks.length).toBeGreaterThan(REQUIRED_CHECKS.length);
		expect(checks.map((step) => step.if)).toEqual(
			checks.map(() => "steps.tested.outputs.skip != 'true'"),
		);
	});

	it("lets no check but the lookup and the upload fail quietly", () => {
		const quiet = all.filter((step) => step["continue-on-error"] !== undefined);
		expect(quiet).toEqual([all[find], all.at(-1)]);
	});

	// src/__fixtures__/floating-promise.test.ts stages a file under src/ that the
	// lint must reject, so a lint running at the same time would fail at random.
	it("starts the tests in the background, after the lint has finished", () => {
		const background = all.filter((step) => step.background);
		expect(background).toEqual([all[test]]);
		expect(test).toBeGreaterThan(indexOf("pnpm run lint:ci"));
	});

	it("waits for the tests before it records the tree as checked", () => {
		expect(all[wait]?.wait).toBe(all[test]?.id);
		expect(wait).toBeGreaterThan(all.findIndex((step) => step.run?.includes("perf:report")));
		expect(record).toBe(wait + 1);
		expect(all[record]?.if).toBe("github.event_name != 'push'");
		expect(all[record + 1]?.with?.name).toMatch(/steps\.tree\.outputs\.name/);
		expect(all.slice(record)).toHaveLength(2);
	});

	// A called workflow that asks for more than its caller grants does not start.
	it("asks for read access only, which the release workflow grants it", () => {
		expect(ci.permissions).toEqual({
			actions: "read",
			contents: "read",
			"pull-requests": "read",
		});
		expect(readWorkflow("release.yml").jobs?.ci?.permissions).toEqual(ci.permissions);
	});
});

describe("release workflow", () => {
	const release = readWorkflow("release.yml");
	const jobs = Object.entries(release.jobs ?? {});
	const [ciJob] = jobs.find(([, job]) => job.uses === "./.github/workflows/ci.yml") ?? [];
	const [, releaseJob] =
		jobs.find(([, job]) => job.steps?.some((step) => step.run?.includes("semantic-release"))) ?? [];

	it("triggers on pushes to main", () => {
		const push = release.on?.push as { branches?: string[] } | undefined;
		expect(push?.branches).toEqual(["main"]);
	});

	it("gets its checks by calling the CI workflow", () => {
		expect(ciJob).toBeDefined();
	});

	// Nothing is released that a pull request would not have been allowed to
	// merge: the build of issue #18 included.
	it("releases only after those checks passed", () => {
		expect(releaseJob).toBeDefined();
		expect([releaseJob?.needs].flat()).toContain(ciJob);
	});

	it.each(REQUIRED_CHECKS)("repeats no %s of its own", (_label, command) => {
		expect(runsCommand(release, command)).toBe(false);
	});

	it("does not install git hooks into the runner", () => {
		expect(release.env?.SKIP_SIMPLE_GIT_HOOKS).toBe("1");
	});
});

// The weekly job checks nothing itself. A check that failed there ended the job
// before the pull request existed, so the bump reached nobody. The pull request
// always opens, and CI runs on its branch, where a failure is a red check on a
// diff. The same job runs in all five templates.
describe("deps-update workflow", () => {
	const deps = readWorkflow("deps-update.yml");
	const raw = readFileSync(resolve(WORKFLOW_DIR, "deps-update.yml"), "utf8");
	const all = steps(deps);
	const open = all.findIndex((step) => step.uses?.startsWith("peter-evans/create-pull-request"));
	const indexOfRun = (fragment: string): number =>
		all.findIndex((step) => step.run?.includes(fragment));

	it("bumps, resolves the lockfile, then syncs what follows the bumped packages", () => {
		expect(runCommands(deps).slice(0, 4)).toEqual([
			"pnpm install --frozen-lockfile",
			"pnpm run deps:update",
			"pnpm install --no-frozen-lockfile",
			"pnpm run --if-present deps:sync",
		]);
		expect(open).toBeGreaterThan(indexOfRun("deps:sync"));
	});

	// The bump installs releases nobody has reviewed, and their install scripts run.
	it("gives the job that installs packages no token that can write", () => {
		const [bump = "", openPr = ""] = raw.split(/^ {2}open-pr:$/m);
		expect(bump).toMatch(/^permissions:\n {2}contents: read$/m);
		expect(bump).toContain("persist-credentials: false");
		expect(bump).not.toMatch(/^\s*[\w-]+:\s*write/m);
		expect(bump).not.toContain("secrets.");
		expect(openPr).toMatch(/^ {6}contents: write$/m);
		expect(openPr).not.toMatch(/uses: (pnpm\/|actions\/setup-node)|run: (pnpm|npm|npx|node)\b/);
	});

	it.each(REQUIRED_CHECKS)(
		"leaves the %s to CI, so a failure cannot stop the pull request",
		(_label, command) => {
			expect(all.slice(0, open).map((step) => step.run ?? "")).not.toContain(command);
		},
	);

	it("opens the pull request as github-actions[bot], so CODEOWNERS requests the review", () => {
		// A personal token would make its owner the author, and GitHub requests
		// no review from the author: that request is the email.
		expect(String(all[open]?.with?.token)).toMatch(/^\$\{\{ secrets\.GITHUB_TOKEN \}\}$/);
		expect(raw).not.toMatch(/secrets\.(?!GITHUB_TOKEN\b)\w+/);
		expect(readFileSync(resolve(WORKFLOW_DIR, "..", "CODEOWNERS"), "utf8")).toMatch(/^\*\s+@\S+/m);
	});

	it("starts CI on its branch once the pull request is open", () => {
		// GitHub parks the `pull_request` run of a GITHUB_TOKEN pull request
		// until someone approves it. A dispatched run needs no approval.
		expect(indexOfRun("gh workflow run ci.yml --ref chore/deps-update")).toBeGreaterThan(open);
		expect(deps.jobs?.["open-pr"]?.permissions?.actions).toBe("write");
		expect(readWorkflow("ci.yml").on).toHaveProperty("workflow_dispatch");
	});

	it("comments on a pull request it updated, so the owner hears of it again", () => {
		const comment = all[indexOfRun("gh pr comment")] as (Step & { if?: string }) | undefined;
		expect(comment?.if).toBe("steps.pr.outputs.pull-request-operation == 'updated'");
	});

	it("is scheduled weekly, off the top of the hour", () => {
		// GitHub delays scheduled runs the most at minute 0.
		const schedule = deps.on?.schedule as { cron?: string }[] | undefined;
		const [minute, , , , weekday] = String(schedule?.[0]?.cron).split(" ");
		expect(minute).not.toBe("0");
		expect(weekday).toBe("1");
	});

	it("does not install git hooks into the runner", () => {
		expect(deps.env?.SKIP_SIMPLE_GIT_HOOKS).toBe("1");
	});
});

/**
 * The deps-report workflow (issue #27). Its schedule, permissions and script are
 * tested in scripts/deps-report.test.ts, a file all five templates share.
 *
 * It exists because the weekly bot runs in minor mode, so majors accumulate where
 * nobody looks. What is asserted here is that it only *reports*: a step that wrote
 * package.json would turn a surfacing job into an unreviewed upgrade.
 */
describe("deps-report workflow", () => {
	// Read per test: a missing file then fails these tests, not the whole file.
	const report = (): Workflow => readWorkflow("deps-report.yml");

	it("performs no upgrade — this job makes majors visible, it does not take them", () => {
		const writes = runCommands(report()).filter((run) =>
			/deps:major:update|deps:update|taze[^\n]*(-w\b|--write)/.test(run),
		);
		expect(writes).toEqual([]);
	});

	it("opens no pull request, since there is no change to propose", () => {
		expect(steps(report()).filter((step) => step.uses?.includes("create-pull-request"))).toEqual(
			[],
		);
	});

	it("does not install git hooks into the runner", () => {
		expect(report().env?.SKIP_SIMPLE_GIT_HOOKS).toBe("1");
	});
});

/**
 * The compat-date workflow. What it runs, and in which order, is tested in
 * scripts/compat-date.test.ts, a file all five templates share.
 */
describe("compat-date workflow", () => {
	it("does not install git hooks into the runner", () => {
		expect(readWorkflow("compat-date.yml").env?.SKIP_SIMPLE_GIT_HOOKS).toBe("1");
	});
});
