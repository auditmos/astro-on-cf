/**
 * The decision to skip a merge's checks (docs/decisions/ci-speed.md). A wrong
 * "skip" releases code nobody checked, so nearly every case here is a refusal.
 *
 * The script itself runs against a local stand-in for GitHub's API.
 */

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execa } from "execa";
import {
	type Artifact,
	artifactName,
	decide,
	mergedPullRequest,
	type PullRequest,
	type Run,
} from "./tested-tree";

const ROOT = resolve(import.meta.dirname, "..");
const TREE = "a".repeat(40);
const MERGE = "b".repeat(40);
const HEAD = "c".repeat(40);

const PULL: PullRequest = {
	number: 7,
	merged_at: "2027-01-01T10:00:00Z",
	merge_commit_sha: MERGE,
	head: { sha: HEAD },
	base: { ref: "main" },
};
const RUN: Run = {
	id: 1,
	event: "pull_request",
	head_sha: HEAD,
	status: "completed",
	conclusion: "success",
	jobs: 1,
};
const ARTIFACT: Artifact = {
	name: artifactName(TREE),
	expired: false,
	workflow_run: { id: 1 },
};

describe("mergedPullRequest", () => {
	it("finds the pull request whose merge is the pushed commit", () => {
		expect(mergedPullRequest([PULL], MERGE, "main")).toBe(PULL);
	});

	it.each<[string, PullRequest[]]>([
		["a direct push", []],
		["a pull request still open", [{ ...PULL, merged_at: null }]],
		["a commit inside a pull request, not its merge", [{ ...PULL, merge_commit_sha: HEAD }]],
		["a merge into another branch", [{ ...PULL, base: { ref: "dev" } }]],
		["two pull requests with one merge commit", [PULL, { ...PULL, number: 8 }]],
	])("finds none for %s", (_, pulls) => {
		expect(mergedPullRequest(pulls, MERGE, "main")).toBeUndefined();
	});
});

describe("decide", () => {
	const evidence = { tree: TREE, pull: PULL, runs: [RUN], artifacts: [ARTIFACT] };

	it("skips when a green run of the pull request checked this very tree", () => {
		expect(decide(evidence)).toEqual({
			skip: true,
			reason: `run 1 of #7 passed on tree ${TREE}`,
		});
	});

	// How the weekly bots get their checks: GitHub parks the pull_request run.
	it("counts a dispatched run, and ignores a parked one that ran no job", () => {
		const parked = { ...RUN, id: 2, conclusion: "action_required", jobs: 0 };
		const runs = [{ ...RUN, event: "workflow_dispatch" }, parked];
		expect(decide({ ...evidence, runs }).skip).toBe(true);
	});

	it.each<[string, Partial<typeof evidence>, RegExp]>([
		["no run", { runs: [] }, /no CI run/],
		["only a parked run", { runs: [{ ...RUN, jobs: 0 }] }, /no CI run/],
		["a run of an older commit only", { runs: [{ ...RUN, head_sha: MERGE }] }, /no CI run/],
		["a failed run", { runs: [{ ...RUN, conclusion: "failure" }] }, /failure, not green/],
		["a cancelled run", { runs: [{ ...RUN, conclusion: "cancelled" }] }, /cancelled, not green/],
		[
			"a run still going",
			{ runs: [{ ...RUN, status: "in_progress", conclusion: null }] },
			/in_progress, not green/,
		],
		[
			"a green run and one queued, with no job yet",
			{ runs: [RUN, { ...RUN, id: 2, status: "queued", conclusion: null, jobs: 0 }] },
			/run 2 .* queued, not green/,
		],
		[
			"a green run and a failed one",
			{ runs: [RUN, { ...RUN, id: 2, conclusion: "failure" }] },
			/run 2 .* not green/,
		],
		["a green run of another event", { runs: [{ ...RUN, event: "push" }] }, /no green run/],
		["no artifact: main moved on, or it expired", { artifacts: [] }, /no green run/],
		["an expired artifact", { artifacts: [{ ...ARTIFACT, expired: true }] }, /no green run/],
		[
			"an artifact of another tree",
			{ artifacts: [{ ...ARTIFACT, name: artifactName(HEAD) }] },
			/no green run/,
		],
		[
			"an artifact left by a run of another pull request",
			{ artifacts: [{ ...ARTIFACT, workflow_run: { id: 99 } }] },
			/no green run/,
		],
		["an artifact of no run", { artifacts: [{ ...ARTIFACT, workflow_run: null }] }, /no green run/],
	])("runs every check on %s", (_, change, reason) => {
		const decision = decide({ ...evidence, ...change });
		expect(decision.skip).toBe(false);
		expect(decision.reason).toMatch(reason);
	});
});

describe("tested-tree script", { timeout: 30_000 }, () => {
	let dir = "";
	let tree = "";
	/** What the stand-in answers, by path below /repos/o/r/. Anything else is a 404. */
	let answers: Record<string, unknown> = {};
	const server = createServer((request, response) => {
		const path = new URL(request.url ?? "", "http://api").pathname.replace("/repos/o/r/", "");
		const authorized = request.headers.authorization === "Bearer t0ken";
		const answer = authorized ? answers[path] : undefined;
		response.statusCode = answer === undefined ? 404 : 200;
		response.end(JSON.stringify(answer ?? {}));
	});

	beforeAll(async () => {
		dir = mkdtempSync(join(tmpdir(), "tested-tree-"));
		tree = (await execa("git", ["rev-parse", "HEAD^{tree}"], { cwd: ROOT })).stdout;
		await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
	});

	beforeEach(() => {
		answers = {
			[`commits/${MERGE}/pulls`]: [PULL],
			"actions/workflows/ci.yml/runs": { total_count: 1, workflow_runs: [RUN] },
			"actions/artifacts": { artifacts: [{ ...ARTIFACT, name: artifactName(tree) }] },
		};
	});

	afterAll(() => {
		server.close();
		rmSync(dir, { recursive: true, force: true });
	});

	async function script(command: string) {
		const output = join(dir, "output");
		const summary = join(dir, "summary");
		writeFileSync(output, "");
		writeFileSync(summary, "");
		const run = await execa(process.execPath, ["scripts/tested-tree.ts", command], {
			cwd: ROOT,
			reject: false,
			timeout: 30_000,
			killSignal: "SIGKILL",
			env: {
				GITHUB_API_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
				GITHUB_REPOSITORY: "o/r",
				GITHUB_TOKEN: "t0ken",
				GITHUB_SHA: MERGE,
				GITHUB_REF_NAME: "main",
				GITHUB_OUTPUT: output,
				GITHUB_STEP_SUMMARY: summary,
				RUNNER_TEMP: dir,
			},
		});
		const read = (file: string) => readFileSync(file, "utf8");
		return { status: run.exitCode, output: read(output), summary: read(summary), read };
	}

	it("skips on the evidence GitHub gives, and says which run it trusts", async () => {
		const run = await script("find");
		expect(run.output).toBe("skip=true\n");
		expect(run.summary).toBe(`Checks skipped: run 1 of #7 passed on tree ${tree}\n`);
		expect(run.status).toBe(0);
	});

	it("looks up the jobs of a run that is not green", async () => {
		const failed = { ...RUN, id: 2, conclusion: "failure" };
		answers["actions/workflows/ci.yml/runs"] = { total_count: 2, workflow_runs: [RUN, failed] };
		answers["actions/runs/2/jobs"] = { total_count: 1 };
		expect((await script("find")).output).toBe("skip=false\n");
		answers["actions/runs/2/jobs"] = { total_count: 0 };
		expect((await script("find")).output).toBe("skip=true\n");
	});

	it.each([
		["a request fails", () => delete answers["actions/artifacts"], /answered 404/],
		["an answer has another shape", () => Object.assign(answers, { "actions/artifacts": {} }), /./],
		[
			"the list of runs is cut short",
			() =>
				Object.assign(answers, {
					"actions/workflows/ci.yml/runs": { total_count: 101, workflow_runs: [RUN] },
				}),
			/101 CI runs/,
		],
	])("runs every check, and passes, when %s", async (_, breakIt, reason) => {
		breakIt();
		const run = await script("find");
		expect(run.output).toBe("skip=false\n");
		expect(run.summary).toMatch(/^Every check runs: /);
		expect(run.summary).toMatch(reason);
		expect(run.status).toBe(0);
	});

	it("records the artifact `find` looks for", async () => {
		const run = await script("record");
		const file = join(dir, "checked-tree.txt");
		expect(run.output).toBe(`name=${artifactName(tree)}\nfile=${file}\n`);
		expect(run.read(file)).toBe(`${tree}\n`);
	});
});
