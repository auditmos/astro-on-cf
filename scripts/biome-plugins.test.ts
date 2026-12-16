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
import { dirname, join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const BIOME = join(ROOT, "node_modules/.bin/biome");

let sandbox = "";

beforeAll(() => {
	sandbox = mkdtempSync(join(tmpdir(), "biome-plugins-"));
	cpSync(join(ROOT, "biome.json"), join(sandbox, "biome.json"));
	cpSync(join(ROOT, ".biome-plugins"), join(sandbox, ".biome-plugins"), { recursive: true });
});

afterAll(() => {
	rmSync(sandbox, { recursive: true, force: true });
});

type Diagnostic = { category: string; severity: string; message: string };

/** Lints one probe in the sandbox and keeps the diagnostics of one category. */
function diagnostics(relPath: string, source: string, category: string) {
	const file = join(sandbox, relPath);
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, source);
	const result = spawnSync(BIOME, ["lint", "--reporter=json", relPath], {
		cwd: sandbox,
		encoding: "utf8",
		timeout: 30_000,
		killSignal: "SIGKILL",
	});
	expect(result.stdout, result.stderr).not.toBe("");
	const report = JSON.parse(result.stdout) as { diagnostics: Diagnostic[] };
	return report.diagnostics
		.filter((d) => d.category === category)
		.map(({ severity, message }) => ({ severity, message }));
}

const RAW_THROW = `export function probe(): never {
	throw new Error("boom");
}
`;

describe("no-raw-throw plugin", () => {
	it("rejects a bare Error thrown in src/", () => {
		expect(diagnostics("src/probe.ts", RAW_THROW, "plugin")).toEqual([
			{
				severity: "error",
				message: expect.stringMatching(/^Throw a named class from `src\/core\/errors\.ts`/),
			},
		]);
	});

	it.each([
		["src/probe.test.ts", "tests throw to simulate failures"],
		["scripts/probe.ts", "scripts are not app code"],
	])("leaves %s alone (%s)", (relPath) => {
		expect(diagnostics(relPath, RAW_THROW, "plugin")).toEqual([]);
	});
});

const THEN_CHAIN = `export const probe = (p: Promise<number>) => p.then((n) => n + 1);
`;

describe("no-then-chains plugin", () => {
	it.each(["src/probe.ts", "src/probe.test.ts", "scripts/probe.ts"])(
		"rejects a .then() chain in %s",
		(relPath) => {
			expect(diagnostics(relPath, THEN_CHAIN, "plugin")).toEqual([
				{ severity: "error", message: "Use `await` instead of a `.then()` chain." },
			]);
		},
	);
});

// Grit cannot match comments, so `@ts-ignore` is banned by Biome's own rule, and
// `as any` by `noExplicitAny`, which made a plugin for it redundant.
describe("built-in bans", () => {
	it("rejects @ts-ignore as an error, not a warning", () => {
		const source = `// @ts-ignore
export const probe: number = "x";
`;
		expect(diagnostics("src/probe.ts", source, "lint/suspicious/noTsIgnore")).toEqual([
			{ severity: "error", message: expect.any(String) },
		]);
	});

	it("rejects an as-any cast", () => {
		const source = `export const x = 1 as any;
`;
		expect(diagnostics("src/probe.ts", source, "lint/suspicious/noExplicitAny")).toEqual([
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

	it("ships only the two plugins that report", () => {
		expect(readdirSync(join(ROOT, ".biome-plugins")).sort()).toEqual([
			"no-raw-throw.grit",
			"no-then-chains.grit",
		]);
	});

	it("applies no-then-chains everywhere", () => {
		expect(config.plugins).toEqual(["./.biome-plugins/no-then-chains.grit"]);
	});

	it("applies no-raw-throw only to src/ outside tests", () => {
		expect(config.overrides?.filter((o) => o.plugins)).toEqual([
			{
				includes: ["src/**", "!**/*.test.ts", "!**/*.test.tsx"],
				plugins: ["./.biome-plugins/no-raw-throw.grit"],
			},
		]);
	});

	it("sets noTsIgnore to error in the config itself", () => {
		expect(config.linter.rules.suspicious.noTsIgnore).toBe("error");
	});
});

describe(".claude/rules/general.md", () => {
	const opening = readFileSync(join(ROOT, ".claude/rules/general.md"), "utf8").split("\n")[2] ?? "";

	it.each([
		"(`noExplicitAny`)",
		"(`noTsIgnore`)",
		"(`noUncheckedIndexedAccess`)",
		"in `src/` outside tests (`no-raw-throw` plugin)",
		"anywhere (`no-then-chains` plugin)",
	])("opens by naming %s", (ban) => {
		expect(opening).toMatch(/^Biome and `tsc` already enforce:/);
		expect(opening).toContain(ban);
	});

	it("names no ban this template does not ship", () => {
		expect(opening).not.toContain("no-middleware-json-response");
	});
});
