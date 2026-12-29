/**
 * Contract test for the CI workflow set.
 *
 * The gap this closes: the release pipeline ran lint, types, test and knip but
 * never the production build, so a change that compiled locally-but-not-in-prod
 * merged green and was only discovered on a laptop at deploy time. The build is
 * the check that matters here — the others cannot substitute for it.
 *
 * Asserting over the parsed YAML (rather than trusting review) means the gate
 * cannot be silently removed by a later edit to the workflow files. See issue #18.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "yaml";

type Step = {
	name?: string;
	run?: string;
	uses?: string;
	with?: Record<string, unknown>;
	env?: Record<string, unknown>;
};
type Job = { steps?: Step[] };
type Workflow = {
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

/** The full check list every pipeline must run. `build` is the point of issue #18. */
const REQUIRED_CHECKS = [
	["lint", "pnpm run lint:ci"],
	["type check", "pnpm run types"],
	["test", "pnpm run test"],
	["dead-code check", "pnpm run knip"],
	["production build", "pnpm run build"],
] as const;

describe("ci workflow", () => {
	const ci = readWorkflow("ci.yml");

	it("triggers on pull requests", () => {
		expect(ci.on).toHaveProperty("pull_request");
	});

	it("triggers on pushes to main", () => {
		const push = ci.on?.push as { branches?: string[] } | undefined;
		expect(push?.branches).toContain("main");
	});

	it.each(REQUIRED_CHECKS)("runs the %s", (_label, command) => {
		expect(runsCommand(ci, command)).toBe(true);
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

describe("release workflow", () => {
	const release = readWorkflow("release.yml");

	it.each(REQUIRED_CHECKS)("runs the %s", (_label, command) => {
		expect(runsCommand(release, command)).toBe(true);
	});

	it("runs the build before releasing", () => {
		const commands = runCommands(release);
		const build = commands.findIndex((run) => run.includes("pnpm run build"));
		const semanticRelease = commands.findIndex((run) => run.includes("semantic-release"));
		expect(build).toBeGreaterThanOrEqual(0);
		expect(semanticRelease).toBeGreaterThan(build);
	});

	it("does not install git hooks into the runner", () => {
		expect(release.env?.SKIP_SIMPLE_GIT_HOOKS).toBe("1");
	});
});

// The weekly job checks nothing itself. A check that failed there ended the job
// before the pull request existed, so the bump reached nobody. The pull request
// always opens, and CI runs on its branch, where a failure is a red check on a
// diff. The same job runs in all four templates.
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
		expect((deps as { permissions?: Record<string, string> }).permissions?.actions).toBe("write");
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
 * The majors-report workflow (issue #27).
 *
 * It exists because the weekly bot runs in minor mode, so majors accumulate where
 * nobody looks. Two properties are asserted rather than reviewed: it runs on a
 * schedule, and it *reports* — a step that wrote package.json would turn a
 * surfacing job into an unreviewed upgrade, which is the one thing the phase
 * promised not to do.
 */
describe("majors-report workflow", () => {
	const majors = readWorkflow("majors-report.yml");
	const commands = runCommands(majors);

	it("runs on a schedule, so majors surface without anyone remembering to look", () => {
		const schedule = majors.on?.schedule as { cron?: string }[] | undefined;
		expect(schedule?.[0]?.cron).toBeTruthy();
	});

	it("can also be run by hand, so the report is reproducible on demand", () => {
		expect(majors.on).toHaveProperty("workflow_dispatch");
	});

	it("may write issues, and only issues", () => {
		const permissions = (majors as { permissions?: Record<string, string> }).permissions;
		expect(permissions?.issues).toBe("write");
		expect(permissions?.contents).toBe("read");
	});

	it("runs the reporter", () => {
		expect(runsCommand(majors, "deps:major:report")).toBe(true);
	});

	it("performs no upgrade — this job makes majors visible, it does not take them", () => {
		const writes = commands.filter((run) =>
			/deps:major:update|deps:update|taze[^\n]*(-w\b|--write)/.test(run),
		);
		expect(writes).toEqual([]);
	});

	it("opens no pull request, since there is no change to propose", () => {
		expect(steps(majors).filter((step) => step.uses?.includes("create-pull-request"))).toEqual([]);
	});

	it("does not install git hooks into the runner", () => {
		expect(majors.env?.SKIP_SIMPLE_GIT_HOOKS).toBe("1");
	});
});

/**
 * The compat-date workflow.
 *
 * It bumped straight to today and failed every week from 2026-10-19: the adapter's
 * workerd refused any date past its own. The target now comes from
 * `scripts/compat-date.ts`, which caps it at the oldest installed runtime — so the
 * plan has to run after the install, and every later step has to use its target.
 */
describe("compat-date workflow", () => {
	const compat = readWorkflow("compat-date.yml");
	const all = steps(compat);
	const indexOfRun = (command: string) => all.findIndex((step) => step.run?.includes(command));

	it.each(REQUIRED_CHECKS)("validates the bump with the %s", (_label, command) => {
		expect(runsCommand(compat, command)).toBe(true);
	});

	it("plans after installing, since the cap reads the installed workerd runtimes", () => {
		const install = indexOfRun("pnpm install");
		expect(install).toBeGreaterThanOrEqual(0);
		expect(indexOfRun("scripts/compat-date.ts")).toBeGreaterThan(install);
	});

	it("writes the planned target into cloudflare.config.ts", () => {
		const bump = all.find((step) => step.run?.includes("cloudflare.config.ts"));
		expect(String(bump?.env?.TARGET)).toContain("steps.plan.outputs.target");
	});

	it("never bumps straight to today", () => {
		const source = readFileSync(resolve(WORKFLOW_DIR, "compat-date.yml"), "utf8");
		expect(source).not.toMatch(/outputs\.today/);
	});

	it("does not install git hooks into the runner", () => {
		expect(compat.env?.SKIP_SIMPLE_GIT_HOOKS).toBe("1");
	});
});
