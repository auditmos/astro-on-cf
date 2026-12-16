/**
 * Integration test for init-project.ts (issue #38).
 *
 * Runs the real script with tsx in a scratch copy, never in this repository: it
 * rewrites package.json and knip.jsonc beside it. Both are fixtures, not copies:
 * these tests ship with every project init-project makes, whose own files it has
 * edited. The other steps report the files they lack and carry on.
 */

import { spawn, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { addKnipEntries, DB_KNIP_ENTRIES } from "./init-project-lib";

const ROOT = resolve(import.meta.dirname, "..");
const TSX = join(ROOT, "node_modules/.bin/tsx");
const BIOME = join(ROOT, "node_modules/.bin/biome");
/** The template's knip.jsonc before any init-project run. */
const KNIP_JSONC = `{
	"$schema": "https://unpkg.com/knip@6/schema.json",
	"entry": ["src/pages/**/*.{astro,ts}", "scripts/*.ts", "taze.config.ts"],
	"project": ["src/**/*.{ts,tsx,astro}", "scripts/**/*.ts"],
	"ignore": ["src/__fixtures__/**"],
	"ignoreDependencies": [
		// Consumed through CSS (\`@import "tailwindcss"\`), a channel knip does not follow.
		"tailwindcss"
	]
}
`;
const PACKAGE_JSON = `${JSON.stringify({ name: "astro-on-cf", scripts: { test: "vitest run" } }, null, "\t")}\n`;
const HINT = 'add "src/db/index.ts" and "src/db/errors.ts" to its "entry" array by hand';

let sandbox = "";

beforeEach(() => {
	sandbox = mkdtempSync(join(tmpdir(), "init-project-"));
	mkdirSync(join(sandbox, "scripts"));
	for (const file of ["init-project.ts", "init-project-lib.ts", "init-project-types.ts"]) {
		cpSync(join(ROOT, "scripts", file), join(sandbox, "scripts", file));
	}
	writeFileSync(join(sandbox, "package.json"), PACKAGE_JSON);
	writeFileSync(join(sandbox, "knip.jsonc"), KNIP_JSONC);
});

afterEach(() => {
	rmSync(sandbox, { recursive: true, force: true });
});

/**
 * Runs init-project in the sandbox, typing each answer once its prompt appears:
 * each prompt reads stdin through a readline of its own, so a second answer piped
 * in with the first is lost and the script exits 0 having done nothing.
 */
async function initProject(args: string[], answers: string[]) {
	const child = spawn(TSX, ["scripts/init-project.ts", ...args], { cwd: sandbox });
	const pending = [...answers];
	let stdout = "";
	let stderr = "";
	child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
		stderr += chunk;
	});
	child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
		stdout += chunk;
		if (!stdout.endsWith(": ")) return;
		const answer = pending.shift();
		if (answer !== undefined) child.stdin.write(`${answer}\n`);
		if (pending.length === 0) child.stdin.end();
	});
	const timer = setTimeout(() => child.kill("SIGKILL"), 30_000);
	const status = await new Promise<number | null>((done) => child.on("close", done));
	clearTimeout(timer);
	return { status, stdout, stderr };
}

function read(file: string): string {
	return readFileSync(join(sandbox, file), "utf8");
}

function dbScripts(): string[] {
	const pkg = JSON.parse(read("package.json")) as { scripts: Record<string, string> };
	return Object.keys(pkg.scripts).filter((name) => name.startsWith("db:"));
}

describe("init-project --with-db", { timeout: 30_000 }, () => {
	it("adds the data layer's entries to knip.jsonc", async () => {
		const run = await initProject(["--with-db"], ["my-app"]);

		expect(run.status, run.stderr).toBe(0);
		expect(run.stdout).toContain("✓ knip.jsonc (merged)");
		expect(read("knip.jsonc")).toBe(addKnipEntries(KNIP_JSONC, DB_KNIP_ENTRIES).content);
		expect(read("knip.jsonc")).toContain('\t\t"src/db/index.ts",\n\t\t"src/db/errors.ts"\n');
	});

	it("skips knip.jsonc, like every step already applied, when re-run", async () => {
		await initProject(["--with-db"], ["my-app"]);
		const once = read("knip.jsonc");

		const rerun = await initProject(["--with-db"], ["my-app"]);

		expect(rerun.status, rerun.stderr).toBe(0);
		expect(rerun.stdout).toContain("· knip.jsonc (skipped)");
		expect(rerun.stdout).toContain("· src/db/index.ts (skipped)");
		expect(rerun.stdout).toContain("· package.json scripts (skipped)");
		expect(read("knip.jsonc")).toBe(once);
	});

	it.each([
		["unrecognised", '{\n\t"project": ["src/**/*.ts"]\n}\n'],
		["missing", undefined],
	])(
		"reports a knip.jsonc %s, names the entries to add by hand and carries on",
		async (result, knip) => {
			if (knip === undefined) rmSync(join(sandbox, "knip.jsonc"));
			else writeFileSync(join(sandbox, "knip.jsonc"), knip);

			const run = await initProject(["--with-db"], ["my-app"]);

			expect(run.status, run.stderr).toBe(0);
			expect(run.stdout).toContain(`✗ knip.jsonc (${result})\n        ${HINT}\n`);
			if (knip !== undefined) expect(read("knip.jsonc")).toBe(knip);
			expect(run.stdout).toContain("✓ package.json scripts (merged)");
			expect(dbScripts()).toContain("db:generate:dev");
			expect(run.stdout).toContain("[5/5] Next steps");
		},
	);
});

describe("init-project without --with-db", { timeout: 30_000 }, () => {
	it("leaves knip.jsonc unchanged", async () => {
		const run = await initProject([], ["my-app", "n"]);

		expect(run.status, run.stderr).toBe(0);
		expect(run.stdout).toContain("[5/5] Next steps");
		expect(run.stdout).not.toContain("knip.jsonc");
		expect(dbScripts()).toEqual([]);
		expect(read("knip.jsonc")).toBe(KNIP_JSONC);
	});
});

describe("addKnipEntries output", () => {
	// biome.json decides how the edited array is laid out: a scaffolded project's
	// `pnpm lint` fails on a knip.jsonc its formatter would rewrite.
	it.each([
		["the template's knip.jsonc", KNIP_JSONC],
		["a 100-column line", `{\n\t"entry": ["${"x".repeat(45)}"],\n\t"x": 1\n}\n`],
		["a 101-column line", `{\n\t"entry": ["${"x".repeat(46)}"],\n\t"x": 1\n}\n`],
		["a multi-line array that fits", '{\n\t"entry": [\n\t\t"a.ts"\n\t],\n\t"x": 1\n}\n'],
		["the last key", '{\n\t"x": 1,\n\t"entry": ["a.ts"]\n}\n'],
	])("for %s is what biome formats it to", (_, content) => {
		const edited = addKnipEntries(content, DB_KNIP_ENTRIES).content;

		const formatted = spawnSync(BIOME, ["format", "--stdin-file-path=knip.jsonc"], {
			cwd: ROOT,
			input: edited,
			encoding: "utf8",
			timeout: 30_000,
			killSignal: "SIGKILL",
		});

		expect(formatted.status, formatted.stderr).toBe(0);
		expect(formatted.stdout).toBe(edited);
	});
});
