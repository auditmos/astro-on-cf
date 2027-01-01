/**
 * Decides whether a push to main may skip the checks its pull request passed,
 * for .github/workflows/ci.yml. Why, and what it refuses:
 * docs/decisions/ci-speed.md.
 *
 *   node scripts/tested-tree.ts record    names the tree this run checked
 *   node scripts/tested-tree.ts find      outputs skip=true when a green run checked this one
 *
 * `find` runs before the install, on the runner's own Node: built-ins only, and
 * no import of another script. It never fails the run. Whatever it cannot
 * establish is a reason to run every check.
 */

import { execFileSync } from "node:child_process";
import { appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const WORKFLOW = "ci.yml";
const REQUEST_TIMEOUT_MS = 10_000;

/**
 * The artifact a run leaves. It is no proof alone: a job writes it, and the run can
 * still fail in the other one. A tree hash covers every tracked file.
 */
export function artifactName(tree: string): string {
	return `checked-tree-${tree}`;
}

export type PullRequest = {
	number: number;
	merged_at: string | null;
	merge_commit_sha: string | null;
	head: { sha: string };
	base: { ref: string };
};
export type Run = {
	id: number;
	event: string;
	head_sha: string;
	status: string | null;
	conclusion: string | null;
	/** 0 in a completed run means GitHub parked it for approval: it checked nothing. */
	jobs: number;
};
export type Artifact = {
	name: string;
	expired: boolean;
	workflow_run: { id: number } | null;
};
export type Decision = { skip: boolean; reason: string };

const full = (reason: string): Decision => ({ skip: false, reason });

/** The one pull request whose merge made `sha` the tip of `branch`. */
export function mergedPullRequest(
	pulls: readonly PullRequest[],
	sha: string,
	branch: string,
): PullRequest | undefined {
	const merged = pulls.filter(
		(pull) => pull.merged_at && pull.merge_commit_sha === sha && pull.base.ref === branch,
	);
	return merged.length === 1 ? merged[0] : undefined;
}

/**
 * Skips only when a green CI run of the pull request's last commit left an
 * artifact that names `tree`, and no other run of that commit says otherwise.
 */
export function decide(evidence: {
	tree: string;
	pull: PullRequest;
	runs: readonly Run[];
	artifacts: readonly Artifact[];
}): Decision {
	const { tree, pull, artifacts } = evidence;
	const runs = evidence.runs.filter(
		(run) => run.head_sha === pull.head.sha && (run.jobs > 0 || run.status !== "completed"),
	);
	const pr = `#${pull.number}`;
	if (runs.length === 0) return full(`no CI run checked the last commit of ${pr}`);

	const notGreen = runs.find((run) => run.status !== "completed" || run.conclusion !== "success");
	if (notGreen) {
		const state = notGreen.conclusion ?? notGreen.status;
		return full(`CI run ${notGreen.id} of ${pr} is ${state}, not green`);
	}

	const green = new Set(
		runs
			.filter((run) => run.event === "pull_request" || run.event === "workflow_dispatch")
			.map((run) => run.id),
	);
	const proof = artifacts.find(
		(artifact) =>
			artifact.name === artifactName(tree) &&
			!artifact.expired &&
			artifact.workflow_run !== null &&
			green.has(artifact.workflow_run.id),
	);
	if (!proof) return full(`no green run of ${pr} checked tree ${tree}`);
	return { skip: true, reason: `run ${proof.workflow_run?.id} of ${pr} passed on tree ${tree}` };
}

function required(name: string): string {
	const value = process.env[name];
	if (!value) throw new Error(`${name} is not set`);
	return value;
}

function headTree(): string {
	return execFileSync("git", ["rev-parse", "HEAD^{tree}"], { encoding: "utf8" }).trim();
}

async function get<T>(path: string): Promise<T> {
	const url = `${required("GITHUB_API_URL")}/repos/${required("GITHUB_REPOSITORY")}/${path}`;
	const response = await fetch(url, {
		headers: {
			accept: "application/vnd.github+json",
			authorization: `Bearer ${required("GITHUB_TOKEN")}`,
		},
		signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
	});
	if (!response.ok) throw new Error(`GET ${path} answered ${response.status}`);
	return (await response.json()) as T;
}

/** Every CI run of `sha`. A list cut short could hide a red one, so it throws. */
async function runsOf(sha: string): Promise<Run[]> {
	const { total_count, workflow_runs } = await get<{
		total_count: number;
		workflow_runs: Omit<Run, "jobs">[];
	}>(`actions/workflows/${WORKFLOW}/runs?head_sha=${sha}&per_page=100`);
	if (total_count !== workflow_runs.length) throw new Error(`${total_count} CI runs of ${sha}`);
	return Promise.all(
		workflow_runs.map(async (run) => {
			if (run.conclusion === "success") return { ...run, jobs: 1 };
			const jobs = await get<{ total_count: number }>(`actions/runs/${run.id}/jobs`);
			return { ...run, jobs: jobs.total_count };
		}),
	);
}

async function find(): Promise<Decision> {
	const sha = required("GITHUB_SHA");
	const tree = headTree();
	const pulls = await get<PullRequest[]>(`commits/${sha}/pulls?per_page=100`);
	const pull = mergedPullRequest(pulls, sha, required("GITHUB_REF_NAME"));
	if (!pull) return full(`${sha} is not the merge of one pull request`);
	const [runs, { artifacts }] = await Promise.all([
		runsOf(pull.head.sha),
		get<{ artifacts: Artifact[] }>(`actions/artifacts?name=${artifactName(tree)}&per_page=100`),
	]);
	return decide({ tree, pull, runs, artifacts });
}

async function findOrRunEverything(): Promise<Decision> {
	try {
		return await find();
	} catch (error) {
		return full(error instanceof Error ? error.message : String(error));
	}
}

async function main(command: string | undefined): Promise<void> {
	if (command === "record") {
		const tree = headTree();
		const file = join(required("RUNNER_TEMP"), "checked-tree.txt");
		writeFileSync(file, `${tree}\n`);
		appendFileSync(required("GITHUB_OUTPUT"), `name=${artifactName(tree)}\nfile=${file}\n`);
		return;
	}
	if (command !== "find") throw new Error("Usage: node scripts/tested-tree.ts record|find");
	const { skip, reason } = await findOrRunEverything();
	const line = `${skip ? "Checks skipped" : "Every check runs"}: ${reason}`;
	console.log(line);
	appendFileSync(required("GITHUB_STEP_SUMMARY"), `${line}\n`);
	appendFileSync(required("GITHUB_OUTPUT"), `skip=${skip}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	await main(process.argv[2]);
}
