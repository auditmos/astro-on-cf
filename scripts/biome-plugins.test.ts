/**
 * Contract test for the lint bans (issue #33).
 *
 * The `.grit` plugins once only rewrote matches to nothing and never called
 * `register_diagnostic`, so `biome check` passed `throw new Error` and `.then()`
 * for as long as they existed. A green lint proves nothing about a ban; a probe
 * it must flag does.
 *
 * Probes run against copies of `biome.json` and `.biome-plugins/` in a scratch
 * directory, never in this repository's `src/`: plugins are scoped by path, and a
 * probe written into `src/` would be read by the tests that scan the source tree.
 * One lint run covers every probe: starting Biome once per probe took 74 times the
 * processor time. Each probe is a file of its own, so none affects another.
 * Approach copied from tstack-on-cf's `src/biome-plugins.test.ts`.
 */

import { spawnSync } from "node:child_process";
import {
	cpSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const BIOME = join(ROOT, "node_modules/.bin/biome");

let sandbox = "";

type Diagnostic = { category: string; severity: string; message: string };
type Report = {
	summary: { changed: number; unchanged: number };
	diagnostics: (Diagnostic & { location: { path: string } })[];
};

/** Source by path, filled while the tests are collected. */
const probes = new Map<string, string>();
let report: Report;

/**
 * Registers `source` as a probe at `relPath` and returns the path to ask about. A
 * path already taken gets a directory of its own, in the same place for the globs.
 */
function probe(relPath: string, source: string): string {
	let path = relPath;
	for (let n = 1; probes.has(path); n++) path = join(dirname(relPath), `${n}`, basename(relPath));
	probes.set(path, source);
	return path;
}

beforeAll(() => {
	sandbox = mkdtempSync(join(tmpdir(), "biome-plugins-"));
	cpSync(join(ROOT, "biome.json"), join(sandbox, "biome.json"));
	cpSync(join(ROOT, ".biome-plugins"), join(sandbox, ".biome-plugins"), { recursive: true });
	for (const [path, source] of probes) {
		mkdirSync(dirname(join(sandbox, path)), { recursive: true });
		writeFileSync(join(sandbox, path), source);
	}
	const args = ["lint", "--reporter=json", "--max-diagnostics=none", ...probes.keys()];
	const result = spawnSync(BIOME, args, {
		cwd: sandbox,
		encoding: "utf8",
		timeout: 30_000,
		killSignal: "SIGKILL",
	});
	expect(result.stdout, result.stderr).not.toBe("");
	report = JSON.parse(result.stdout) as Report;
	// A probe Biome skipped has no diagnostics either, and would pass as accepted.
	expect(report.summary.changed + report.summary.unchanged).toBe(probes.size);
});

afterAll(() => {
	rmSync(sandbox, { recursive: true, force: true });
});

/** The diagnostics of one category in one probe. */
function diagnostics(path: string, category: string) {
	expect(probes.has(path)).toBe(true);
	return report.diagnostics
		.filter((d) => d.location.path === path && d.category === category)
		.map(({ severity, message }) => ({ severity, message }));
}

/** A probe whose one statement is `statement`; `cause` gives a rethrow something to throw. */
const throwing = (statement: string) => `export function probe(cause: unknown): never {
	${statement};
}
`;

const RAW_THROW = throwing('throw new Error("boom")');

// Every form contract point 9 names (2026-12-17), not only `throw new Error(msg)`.
describe("no-raw-throw plugin", () => {
	it.each(
		[
			'throw new Error("boom")',
			"throw new Error()",
			"throw new Error",
			'throw new Error("boom", { cause })',
			'throw Error("boom")',
			"throw Error()",
			'throw new TypeError("boom")',
			'throw new RangeError("boom")',
			'throw new SyntaxError("boom")',
			'throw new ReferenceError("boom")',
			'throw new EvalError("boom")',
			'throw new URIError("boom")',
			'throw new AggregateError([cause], "boom")',
			// The class reached through `globalThis`, `self` or `window` (2026-12-17).
			'throw new globalThis.Error("boom")',
			'throw globalThis.TypeError("boom")',
			"throw new self.RangeError()",
			"throw new globalThis.Error",
			'throw new window.AggregateError([cause], "boom")',
		].map((statement) => [statement, probe("src/probe.ts", throwing(statement))]),
	)("rejects `%s` in src/", (_, path) => {
		expect(diagnostics(path, "plugin")).toEqual([
			{
				severity: "error",
				message: expect.stringMatching(/^Throw a named class from `src\/core\/errors\.ts`/),
			},
		]);
	});

	it.each(
		[
			'throw new AppError("boom", "INTERNAL", 500)',
			'throw new InvariantError("boom")',
			"throw cause",
			'throw new errors.Error("boom")',
			'throw new globalThis.Other("boom")',
		].map((statement) => [statement, probe("src/probe.ts", throwing(statement))]),
	)("accepts `%s` in src/", (_, path) => {
		expect(diagnostics(path, "plugin")).toEqual([]);
	});

	it.each(
		[
			["src/probe.test.ts", "tests throw to simulate failures"],
			["scripts/probe.ts", "scripts are not app code"],
		].map(([relPath = "", why]) => [relPath, why, probe(relPath, RAW_THROW)]),
	)("leaves %s alone (%s)", (_, __, path) => {
		expect(diagnostics(path, "plugin")).toEqual([]);
	});
});

const SUBCLASS = "export class DomainError extends Error {}\n";

describe("no-error-subclass plugin", () => {
	it.each(
		[
			"class A extends Error {}",
			"export class A extends Error {}",
			"export default class extends Error {}",
			"export abstract class A<T> extends Error {\n\tvalue?: T;\n}",
			"export const A = class extends Error {};",
			"export const A = class Named extends Error {};",
			"class A extends TypeError {}",
			"class A extends AggregateError {}",
			"class A extends AppError {}",
			"class A extends InvariantError {}",
			"class A extends ApiError {}",
			"class A extends HTTPException {}",
			// The same classes reached through `globalThis`, `self` or `window` (2026-12-17).
			"class A extends globalThis.Error {}",
			"class A extends self.TypeError {}",
			"class A extends window.AppError {}",
			"export abstract class A<T> extends globalThis.Error {\n\tvalue?: T;\n}",
			"export const A = class extends globalThis.Error {};",
			"export const A = class Named extends self.RangeError {};",
		].map((source) => [source, probe("src/probe.ts", `${source}\n`)]),
	)("rejects `%s` in src/", (_, path) => {
		expect(diagnostics(path, "plugin")).toEqual([
			{
				severity: "error",
				message: expect.stringMatching(
					/^Use `AppError` or `InvariantError` from `src\/core\/errors\.ts`/,
				),
			},
		]);
	});

	it.each(
		[
			"export class A {}",
			"export class A extends Base {}",
			"export class A extends errors.Error {}",
			"export class A extends globalThis.Other {}",
		].map((source) => [source, probe("src/probe.ts", `${source}\n`)]),
	)("accepts `%s` in src/", (_, path) => {
		expect(diagnostics(path, "plugin")).toEqual([]);
	});

	it.each(
		[
			["src/core/errors.ts", "the errors module defines the classes"],
			["src/probe.test.ts", "tests build their own failures"],
			["scripts/probe.ts", "scripts are not app code"],
		].map(([relPath = "", why]) => [relPath, why, probe(relPath, SUBCLASS)]),
	)("leaves %s alone (%s)", (_, __, path) => {
		expect(diagnostics(path, "plugin")).toEqual([]);
	});
});

const CONSOLE = `export function probe(err: unknown): void {
	console.error(err);
}
`;

// Biome skips `.astro` files, so a console call in a page's frontmatter only review catches.
describe("noConsole", () => {
	const consoleCall = probe("src/probe.ts", CONSOLE);

	it("rejects a console call in src/ as an error, not a warning", () => {
		expect(diagnostics(consoleCall, "lint/suspicious/noConsole")).toEqual([
			{ severity: "error", message: expect.any(String) },
		]);
	});

	it.each(
		[
			["src/probe.test.ts", "tests spy on the log"],
			["scripts/probe.ts", "scripts report to a terminal"],
		].map(([relPath = "", why]) => [relPath, why, probe(relPath, CONSOLE)]),
	)("leaves %s alone (%s)", (_, __, path) => {
		expect(diagnostics(path, "lint/suspicious/noConsole")).toEqual([]);
	});

	it("is suppressed only in the renderer, whose record is the one log line", () => {
		const suppressing = readdirSync(join(ROOT, "src"), { recursive: true, withFileTypes: true })
			.filter((entry) => entry.isFile() && !/\.test\.tsx?$/.test(entry.name))
			.map((entry) => join(entry.parentPath, entry.name))
			.filter((path) => readFileSync(path, "utf8").includes("lint/suspicious/noConsole"))
			.map((path) => relative(ROOT, path));
		expect(suppressing).toEqual(["src/api-errors/index.ts"]);
	});
});

const THEN_CHAIN = `export const probe = (p: Promise<number>) => p.then((n) => n + 1);
`;

describe("no-then-chains plugin", () => {
	it.each(
		["src/probe.ts", "src/probe.test.ts", "scripts/probe.ts"].map((relPath) => [
			relPath,
			probe(relPath, THEN_CHAIN),
		]),
	)("rejects a .then() chain in %s", (_, path) => {
		expect(diagnostics(path, "plugin")).toEqual([
			{ severity: "error", message: "Use `await` instead of a `.then()` chain." },
		]);
	});
});

// Grit cannot match comments, so `@ts-ignore` is banned by Biome's own rule, and
// `as any` by `noExplicitAny`, which made a plugin for it redundant.
describe("built-in bans", () => {
	const tsIgnore = probe("src/probe.ts", '// @ts-ignore\nexport const probe: number = "x";\n');
	const asAny = probe("src/probe.ts", "export const x = 1 as any;\n");

	it("rejects @ts-ignore as an error, not a warning", () => {
		expect(diagnostics(tsIgnore, "lint/suspicious/noTsIgnore")).toEqual([
			{ severity: "error", message: expect.any(String) },
		]);
	});

	it("rejects an as-any cast", () => {
		expect(diagnostics(asAny, "lint/suspicious/noExplicitAny")).toEqual([
			{ severity: "error", message: expect.any(String) },
		]);
	});
});

describe("plugin configuration", () => {
	const config = JSON.parse(readFileSync(join(ROOT, "biome.json"), "utf8")) as {
		plugins?: string[];
		overrides?: { includes?: string[]; plugins?: string[] }[];
		linter: { rules: { suspicious: Record<string, unknown> } };
	};

	it("ships only the three plugins that report", () => {
		expect(readdirSync(join(ROOT, ".biome-plugins")).sort()).toEqual([
			"no-error-subclass.grit",
			"no-raw-throw.grit",
			"no-then-chains.grit",
		]);
	});

	it("applies no-then-chains everywhere", () => {
		expect(config.plugins).toEqual(["./.biome-plugins/no-then-chains.grit"]);
	});

	it("applies no-raw-throw to src/ outside tests, and no-error-subclass outside the errors module too", () => {
		expect(config.overrides?.filter((o) => o.plugins)).toEqual([
			{
				includes: ["src/**", "!**/*.test.ts", "!**/*.test.tsx"],
				plugins: ["./.biome-plugins/no-raw-throw.grit"],
			},
			{
				includes: ["src/**", "!**/*.test.ts", "!**/*.test.tsx", "!src/core/errors.ts"],
				plugins: ["./.biome-plugins/no-error-subclass.grit"],
			},
		]);
	});

	it.each(["noTsIgnore", "noConsole"])("sets %s to error in the config itself", (rule) => {
		expect(config.linter.rules.suspicious[rule]).toBe("error");
	});
});

describe(".claude/rules/general.md", () => {
	const opening = readFileSync(join(ROOT, ".claude/rules/general.md"), "utf8").split("\n")[2] ?? "";

	it.each([
		"(`noExplicitAny`)",
		"(`noTsIgnore`)",
		"(`noUncheckedIndexedAccess`)",
		"`throw Error(…)`, with any arguments, nor the same for a built-in subclass",
		"each also reached through `globalThis`, `self` or `window`, in `src/` outside tests (`no-raw-throw` plugin)",
		"by name or through `globalThis`, `self` or `window`, in `src/` outside tests and outside `src/core/errors.ts` (`no-error-subclass` plugin)",
		"anywhere (`no-then-chains` plugin)",
		"only the error renderer's one record carries a `biome-ignore` (`noConsole`)",
		"Biome skips `.astro` files",
	])("opens by naming %s", (ban) => {
		expect(opening).toMatch(/^Biome and `tsc` already enforce:/);
		expect(opening).toContain(ban);
	});

	it("names no ban this template does not ship", () => {
		expect(opening).not.toContain("no-middleware-json-response");
	});
});
