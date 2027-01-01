/**
 * Integration test for init-project.ts (issue #38).
 *
 * Runs the real script with tsx in a scratch copy, never in this repository: it
 * rewrites package.json, knip.jsonc and cloudflare.config.ts beside it. All are fixtures, not copies:
 * these tests ship with every project init-project makes, whose own files it has
 * edited. biome.json, .biome-plugins and a link to node_modules let the script
 * run the project's biome. The other steps report the files they lack and carry on.
 *
 * Nearly all the time goes to child processes, so the tests run concurrently, each in
 * a sandbox of its own. One after another they took as long as the rest of the suite
 * in parallel, and the whole suite waited for this file.
 */

import { spawn } from "node:child_process";
import {
	cpSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { execa } from "execa";
import { addKnipEntries, DB_KNIP_ENTRIES, stripJsonc } from "./init-project-lib";

const ROOT = resolve(import.meta.dirname, "..");
/** tsx as a loader: its CLI starts a second Node process for every run. */
const TSX = pathToFileURL(createRequire(import.meta.url).resolve("tsx")).href;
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
const CLOUDFLARE_CONFIG = `import { bindings, defineConfig } from "cf/config";

const secrets = {
	// API_TOKEN: bindings.secret(),
};

export default defineConfig({
	worker: { name: "astro-on-cf-dev", compatibilityDate: "2026-11-17", env: { ...secrets } },
});
`;
const PACKAGE_JSON = `${JSON.stringify({ name: "astro-on-cf", scripts: { test: "vitest run" } }, null, "\t")}\n`;
const HINT = 'add "src/db/index.ts" and "src/db/errors.ts" to its "entry" array by hand';

const sandboxes: string[] = [];

function createSandbox(): string {
	const sandbox = mkdtempSync(join(tmpdir(), "init-project-"));
	sandboxes.push(sandbox);
	mkdirSync(join(sandbox, "scripts"));
	for (const file of ["init-project.ts", "init-project-lib.ts", "init-project-types.ts"]) {
		cpSync(join(ROOT, "scripts", file), join(sandbox, "scripts", file));
	}
	cpSync(join(ROOT, "biome.json"), join(sandbox, "biome.json"));
	cpSync(join(ROOT, ".biome-plugins"), join(sandbox, ".biome-plugins"), { recursive: true });
	// rmSync removes the link, never what it points at.
	symlinkSync(join(ROOT, "node_modules"), join(sandbox, "node_modules"));
	writeFileSync(join(sandbox, "package.json"), PACKAGE_JSON);
	writeFileSync(join(sandbox, "knip.jsonc"), KNIP_JSONC);
	writeFileSync(join(sandbox, "cloudflare.config.ts"), CLOUDFLARE_CONFIG);
	return sandbox;
}

afterAll(() => {
	for (const sandbox of sandboxes) rmSync(sandbox, { recursive: true, force: true });
});

/**
 * Runs init-project in the sandbox, typing each answer once its prompt appears:
 * each prompt reads stdin through a readline of its own, so a second answer piped
 * in with the first is lost and the script exits 0 having done nothing.
 */
async function initProject(sandbox: string, args: string[], answers: string[]) {
	const command = ["--import", TSX, "scripts/init-project.ts", ...args];
	const child = spawn(process.execPath, command, { cwd: sandbox });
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

function read(sandbox: string, file: string): string {
	return readFileSync(join(sandbox, file), "utf8");
}

function dbScripts(sandbox: string): string[] {
	const pkg = JSON.parse(read(sandbox, "package.json")) as { scripts: Record<string, string> };
	return Object.keys(pkg.scripts).filter((name) => name.startsWith("db:"));
}

/** `text` as this project's biome formats a knip.jsonc. */
async function biomeFormat(text: string): Promise<string> {
	const run = await execa(BIOME, ["format", "--stdin-file-path=knip.jsonc"], {
		cwd: ROOT,
		input: text,
		reject: false,
		stripFinalNewline: false,
		timeout: 30_000,
		killSignal: "SIGKILL",
	});
	expect(run.exitCode, run.stderr).toBe(0);
	return run.stdout;
}

function entriesOf(knip: string): unknown {
	return (JSON.parse(stripJsonc(knip)) as { entry: unknown }).entry;
}

/**
 * Every file below `dir` with its content. Not readdir's `recursive`, which follows
 * the link to node_modules; a Dirent for a link is neither a file nor a directory.
 */
function filesBelow(dir: string): Record<string, string> {
	const files: Record<string, string> = {};
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) Object.assign(files, filesBelow(path));
		else if (entry.isFile()) files[path] = readFileSync(path, "utf8");
	}
	return files;
}

describe("init-project refuses a name", { timeout: 30_000, concurrent: true }, () => {
	const TEMPLATE_NAME = /"astro-on-cf" is the template's own name.*another/;
	const KEBAB_CASE = /Must be kebab-case/;

	it.each([
		["the template's own, with --with-db", ["--with-db"], "astro-on-cf", TEMPLATE_NAME],
		["the template's own, without --with-db", [], "astro-on-cf", TEMPLATE_NAME],
		["not in kebab-case, with --with-db", ["--with-db"], "MyApp", KEBAB_CASE],
		["not in kebab-case, without --with-db", [], "MyApp", KEBAB_CASE],
	])("%s: asks nothing more and touches no file", async (_, args, name, message) => {
		const sandbox = createSandbox();
		// Files the env step would copy, so a run that got that far shows.
		writeFileSync(join(sandbox, ".env.example"), "A=1\n");
		writeFileSync(join(sandbox, ".dev.vars.example"), "B=1\n");
		const before = filesBelow(sandbox);

		const run = await initProject(sandbox, args, [name]);

		expect(run.status).toBe(1);
		expect(run.stderr).toMatch(message);
		expect(run.stdout).toBe("Project name (kebab-case): ");
		expect(filesBelow(sandbox)).toEqual(before);
	});
});

describe("init-project --with-db", { timeout: 30_000, concurrent: true }, () => {
	it("adds the data layer's entries to knip.jsonc", async () => {
		const sandbox = createSandbox();
		const run = await initProject(sandbox, ["--with-db"], ["my-app"]);

		expect(run.status, run.stderr).toBe(0);
		expect(run.stdout).toContain("✓ knip.jsonc (merged)");
		expect(read(sandbox, "knip.jsonc")).toBe(
			KNIP_JSONC.replace(
				'\t"entry": ["src/pages/**/*.{astro,ts}", "scripts/*.ts", "taze.config.ts"],\n',
				`\t"entry": [
		"src/pages/**/*.{astro,ts}",
		"scripts/*.ts",
		"taze.config.ts",
		"src/db/index.ts",
		"src/db/errors.ts"
	],
`,
			),
		);
	});

	it("renames the Worker and declares the data layer's secrets, once", async () => {
		const sandbox = createSandbox();
		const expected = CLOUDFLARE_CONFIG.replace("astro-on-cf", "my-app").replace(
			"\t// API_TOKEN: bindings.secret(),\n",
			"\t// API_TOKEN: bindings.secret(),\n\tDATABASE_HOST: bindings.secret(),\n\tDATABASE_USERNAME: bindings.secret(),\n\tDATABASE_PASSWORD: bindings.secret(),\n",
		);

		const run = await initProject(sandbox, ["--with-db"], ["my-app"]);
		expect(run.stdout).toContain("✓ cloudflare.config.ts (merged)");
		expect(read(sandbox, "cloudflare.config.ts")).toBe(expected);

		const rerun = await initProject(sandbox, ["--with-db"], ["my-app"]);
		expect(rerun.stdout).toContain("· cloudflare.config.ts (skipped)");
		expect(read(sandbox, "cloudflare.config.ts")).toBe(expected);
	});

	it("adds the credentials to a .dev.vars whose comment already names them, once", async () => {
		const sandbox = createSandbox();
		const comment = "# Fill DATABASE_HOST below.\n";
		const expected = `${comment}DATABASE_HOST=""\nDATABASE_USERNAME=""\nDATABASE_PASSWORD=""\n`;
		writeFileSync(join(sandbox, ".dev.vars.example"), comment);

		for (const mark of ["✓ .dev.vars (appended)", "· .dev.vars (skipped)"]) {
			const run = await initProject(sandbox, ["--with-db"], ["my-app"]);
			expect(run.stdout).toContain(mark);
			expect(read(sandbox, ".dev.vars.example")).toBe(expected);
			expect(read(sandbox, ".dev.vars")).toBe(expected);
		}
	});

	it("names the secrets to declare by hand when the config is not laid out as expected", async () => {
		const sandbox = createSandbox();
		writeFileSync(join(sandbox, "cloudflare.config.ts"), "export default {};\n");

		const run = await initProject(sandbox, ["--with-db"], ["my-app"]);

		expect(run.status, run.stderr).toBe(0);
		expect(run.stdout).toContain(
			"✗ cloudflare.config.ts (unrecognised)\n        declare DATABASE_HOST, DATABASE_USERNAME, DATABASE_PASSWORD in it",
		);
		expect(read(sandbox, "cloudflare.config.ts")).toBe("export default {};\n");
	});

	it("skips knip.jsonc, like every step already applied, when re-run", async () => {
		const sandbox = createSandbox();
		await initProject(sandbox, ["--with-db"], ["my-app"]);
		const once = read(sandbox, "knip.jsonc");

		const rerun = await initProject(sandbox, ["--with-db"], ["my-app"]);

		expect(rerun.status, rerun.stderr).toBe(0);
		expect(rerun.stdout).toContain("· knip.jsonc (skipped)");
		expect(rerun.stdout).toContain("· src/db/index.ts (skipped)");
		expect(rerun.stdout).toContain("· package.json scripts (skipped)");
		expect(read(sandbox, "knip.jsonc")).toBe(once);
	});

	it.each([
		["unrecognised", '{\n\t"project": ["src/**/*.ts"]\n}\n'],
		["missing", undefined],
	])(
		"reports a knip.jsonc %s, names the entries to add by hand and carries on",
		async (result, knip) => {
			const sandbox = createSandbox();
			if (knip === undefined) rmSync(join(sandbox, "knip.jsonc"));
			else writeFileSync(join(sandbox, "knip.jsonc"), knip);

			const run = await initProject(sandbox, ["--with-db"], ["my-app"]);

			expect(run.status, run.stderr).toBe(0);
			expect(run.stdout).toContain(`✗ knip.jsonc (${result})\n        ${HINT}\n`);
			if (knip !== undefined) expect(read(sandbox, "knip.jsonc")).toBe(knip);
			expect(run.stdout).toContain("✓ package.json scripts (merged)");
			expect(dbScripts(sandbox)).toContain("db:generate:dev");
			expect(run.stdout).toContain("[4/4] Next steps");
		},
	);
});

describe("init-project --with-db lays knip.jsonc out as biome does", {
	timeout: 30_000,
	concurrent: true,
}, () => {
	// A project's `pnpm lint` fails on a knip.jsonc its biome would rewrite, so a file
	// biome leaves as it is must still be one after the edit.
	const c = (n: number) => "c".repeat(n);
	const entry = (items: string) => `{\n\t"entry": [${items}],\n\t"x": 1\n}\n`;

	it.each([
		["the template's knip.jsonc", KNIP_JSONC],
		["a line of exactly 100 columns", entry(`"${"x".repeat(45)}"`)],
		["a line of 101 columns", entry(`"${"x".repeat(46)}"`)],
		["the last key", '{\n\t"x": 1,\n\t"entry": ["a.ts"]\n}\n'],
		["a short // comment after the comma", `{\n\t"entry": ["a.ts"], // ${c(30)}\n\t"x": 1\n}\n`],
		["a long // comment after the comma", `{\n\t"entry": ["a.ts"], // ${c(60)}\n\t"x": 1\n}\n`],
		["a long // comment after the last key", `{\n\t"x": 1,\n\t"entry": ["a.ts"] // ${c(60)}\n}\n`],
		["a block comment before the comma", `{\n\t"entry": ["a.ts"] /* ${c(60)} */,\n\t"x": 1\n}\n`],
		["a block comment before the key", `{\n\t/* ${c(60)} */ "entry": ["a.ts"],\n\t"x": 1\n}\n`],
		["a block comment before the array", `{\n\t"entry": /* ${c(60)} */ ["a.ts"],\n\t"x": 1\n}\n`],
		[
			"a 90-character // line above the key",
			`{\n\t// ${c(87)}\n\t"entry": ["a.ts"],\n\t"x": 1\n}\n`,
		],
		[
			"items on lines of their own, then a // comment",
			`{\n\t"entry": [\n\t\t"${"a".repeat(50)}",\n\t\t"${"b".repeat(50)}"\n\t], // ${c(60)}\n\t"x": 1\n}\n`,
		],
		["an item of 22 wide characters (99 columns)", entry(`"${"漢".repeat(22)}"`)],
		["an item of 25 wide characters", entry(`"${"漢".repeat(25)}"`)],
		["an item of 25 emoji", entry(`"${"😀".repeat(25)}"`)],
		[
			"items with a blank line between them",
			`{\n\t"entry": [\n\t\t"${"a".repeat(60)}",\n\n\t\t"${"b".repeat(60)}"\n\t],\n\t"x": 1\n}\n`,
		],
	])("for %s", async (_, knip) => {
		const sandbox = createSandbox();
		expect(await biomeFormat(knip)).toBe(knip);
		writeFileSync(join(sandbox, "knip.jsonc"), knip);

		const run = await initProject(sandbox, ["--with-db"], ["my-app"]);

		expect(run.status, run.stderr).toBe(0);
		expect(run.stdout).toContain("✓ knip.jsonc (merged)");
		const edited = read(sandbox, "knip.jsonc");
		expect(entriesOf(edited)).toEqual([...(entriesOf(knip) as string[]), ...DB_KNIP_ENTRIES]);
		expect(await biomeFormat(edited)).toBe(edited);
	});

	it("leaves the layout to the edit itself when biome would rewrite the file anyway", async () => {
		const sandbox = createSandbox();
		const knip = '{\n  "entry": ["a.ts"],\n  "x": 1\n}\n';
		expect(await biomeFormat(knip)).not.toBe(knip);
		writeFileSync(join(sandbox, "knip.jsonc"), knip);

		const run = await initProject(sandbox, ["--with-db"], ["my-app"]);

		expect(run.status, run.stderr).toBe(0);
		expect(read(sandbox, "knip.jsonc")).toBe(addKnipEntries(knip, DB_KNIP_ENTRIES).content);
	});

	it("leaves the layout to the edit itself when the project has no biome", async () => {
		const sandbox = createSandbox();
		rmSync(join(sandbox, "node_modules"));

		const run = await initProject(sandbox, ["--with-db"], ["my-app"]);

		expect(run.status, run.stderr).toBe(0);
		expect(run.stdout).toContain("✓ knip.jsonc (merged)");
		expect(read(sandbox, "knip.jsonc")).toBe(addKnipEntries(KNIP_JSONC, DB_KNIP_ENTRIES).content);
	});
});

describe("init-project without --with-db", { timeout: 30_000, concurrent: true }, () => {
	it("leaves knip.jsonc unchanged", async () => {
		const sandbox = createSandbox();
		const run = await initProject(sandbox, [], ["my-app", "n"]);

		expect(run.status, run.stderr).toBe(0);
		expect(run.stdout).toContain("[4/4] Next steps");
		expect(run.stdout).not.toContain("knip.jsonc");
		expect(read(sandbox, "cloudflare.config.ts")).toBe(
			CLOUDFLARE_CONFIG.replace("astro-on-cf", "my-app"),
		);
		expect(dbScripts(sandbox)).toEqual([]);
		expect(read(sandbox, "knip.jsonc")).toBe(KNIP_JSONC);
	});
});
