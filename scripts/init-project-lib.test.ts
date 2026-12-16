/**
 * Example test suite — pattern reference for this template.
 *
 * Convention:
 *   - Live next to the source they cover (`init-project-lib.ts` ↔
 *     `init-project-lib.test.ts`). Same directory, mirrored name.
 *   - Test only the module's public boundary (exported functions),
 *     not internals — see `.claude/rules/deep-modules.md`.
 *   - One `describe()` per exported function, one `it()` per behavior.
 *   - Vitest globals are enabled in vitest.config.ts, so no imports
 *     for `describe` / `it` / `expect`.
 *   - Pure functions only. Side-effect orchestration is tested via
 *     integration tests (none yet) — never by reaching into a script's
 *     `main()` and mocking fs.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import * as coreErrors from "@/core/errors";
import {
	addKnipEntries,
	DB_ERRORS_TS,
	DB_KNIP_ENTRIES,
	DB_SETUP_TS,
	DB_SOURCE_FILES,
	isValidProjectName,
	missingWranglerEnvs,
	RENAME_TARGETS,
	stripJsonc,
	symbolFor,
} from "./init-project-lib";

describe("RENAME_TARGETS", () => {
	const files = RENAME_TARGETS.map((target) => target.file);

	it.each(["package.json", "wrangler.jsonc", "llms.txt"])(
		"rewrites the project name in %s during scaffolding",
		(file) => {
			expect(files).toContain(file);
		},
	);
});

describe("stripJsonc", () => {
	it("removes line comments", () => {
		expect(stripJsonc(`{ "a": 1 } // trailing`)).toBe(`{ "a": 1 } `);
	});

	it("removes block comments including multi-line", () => {
		const input = `{\n  /* a\n  multi-line note */\n  "a": 1\n}`;
		expect(JSON.parse(stripJsonc(input))).toEqual({ a: 1 });
	});

	it("leaves comment-free JSON untouched", () => {
		const input = `{"a":1,"b":[true,null]}`;
		expect(stripJsonc(input)).toBe(input);
	});

	// A `//` inside a string is not a comment. knip.jsonc declares an https
	// `$schema`, and a naive stripper truncated it to `"https:` and produced
	// unparseable JSON — silently, at the first config that used a URL.
	it("keeps a // that lives inside a string", () => {
		const input = `{"$schema":"https://unpkg.com/knip@6/schema.json"} // note`;
		expect(JSON.parse(stripJsonc(input))).toEqual({
			$schema: "https://unpkg.com/knip@6/schema.json",
		});
	});

	it("keeps a /* that lives inside a string", () => {
		const input = `{"glob":"src/**/*.ts"}`;
		expect(JSON.parse(stripJsonc(input))).toEqual({ glob: "src/**/*.ts" });
	});

	it("is not fooled by an escaped quote before a //", () => {
		const input = String.raw`{"a":"say \"hi\" // not a comment"}`;
		expect(JSON.parse(stripJsonc(input))).toEqual({ a: `say "hi" // not a comment` });
	});
});

describe("isValidProjectName", () => {
	it.each([
		["my-app", true],
		["app", true],
		["a1-b2-c3", true],
		["MyApp", false], // uppercase not allowed
		["-leading", false],
		["trailing-", false],
		["double--dash", false],
		["1starts-with-digit", false],
		["", false],
	])("returns %s for %s", (input, expected) => {
		expect(isValidProjectName(input)).toBe(expected);
	});
});

describe("missingWranglerEnvs", () => {
	const required = ["dev", "staging", "production"] as const;

	it("returns empty when all required blocks exist", () => {
		const parsed = { env: { dev: {}, staging: {}, production: {} } };
		expect(missingWranglerEnvs(parsed, required)).toEqual([]);
	});

	it("flags every missing block", () => {
		expect(missingWranglerEnvs({ env: { dev: {} } }, required)).toEqual(["staging", "production"]);
	});

	it("flags every block when env is absent", () => {
		expect(missingWranglerEnvs({}, required)).toEqual(["dev", "staging", "production"]);
		expect(missingWranglerEnvs(null, required)).toEqual(["dev", "staging", "production"]);
	});
});

describe("symbolFor", () => {
	it("maps success states to a checkmark", () => {
		expect(symbolFor("renamed")).toBe("✓");
		expect(symbolFor("copied")).toBe("✓");
	});

	it("maps skipped to a neutral dot", () => {
		expect(symbolFor("skipped")).toBe("·");
	});

	it("maps everything else to a failure mark", () => {
		expect(symbolFor("missing")).toBe("✗");
		expect(symbolFor("no-template")).toBe("✗");
	});
});

/** Runs generated TypeScript as CommonJS, resolving `require` from `stubs` by module id. */
function runGenerated(source: string, stubs: Record<string, unknown>): unknown {
	const { outputText } = ts.transpileModule(source, {
		compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
	});
	const cjs = { exports: {} };
	new Function("require", "module", "exports", outputText)(
		(id: string) => stubs[id],
		cjs,
		cjs.exports,
	);
	return cjs.exports;
}

describe("DB_SETUP_TS", () => {
	type DbConfig = { host: string; username: string; password: string };
	type SetupModule = { initDatabase(config: DbConfig): void; getDb(): URL };

	/**
	 * Runs the generated setup.ts with `neon()` parsing its connection string the way the
	 * driver does (`new URL`), and `@/core/errors` as the real module so `instanceof` holds.
	 */
	function loadSetup(): SetupModule {
		return runGenerated(DB_SETUP_TS, {
			"@neondatabase/serverless": { neon: (url: string) => new URL(url) },
			"drizzle-orm/neon-http": { drizzle: (client: URL) => client },
			"./schema": {},
			"@/core/errors": coreErrors,
		}) as SetupModule;
	}

	it("throws an InvariantError from getDb() before initDatabase()", () => {
		const setup = loadSetup();

		expect(() => setup.getDb()).toThrow(coreErrors.InvariantError);
		expect(() => setup.getDb()).toThrow(
			new coreErrors.InvariantError("Database not initialized — call initDatabase() first."),
		);
	});

	it.each([
		["a password with /", { username: "neondb_owner", password: "pa/ss" }],
		["a password with #", { username: "neondb_owner", password: "pa#ss" }],
		["a password with ?", { username: "neondb_owner", password: "pa?ss" }],
		["a password with %", { username: "neondb_owner", password: "100%sure" }],
		["a password with @ and :", { username: "neondb_owner", password: "p@ss:word" }],
		["a username with /", { username: "team/owner", password: "secret" }],
	])("passes %s to the driver intact", (_, credentials) => {
		const setup = loadSetup();
		setup.initDatabase({ host: "ep-cool-name.eu-central-1.aws.neon.tech", ...credentials });
		const url = setup.getDb();
		expect(url.hostname).toBe("ep-cool-name.eu-central-1.aws.neon.tech");
		expect(decodeURIComponent(url.username)).toBe(credentials.username);
		expect(decodeURIComponent(url.password)).toBe(credentials.password);
	});
});

describe("DB_ERRORS_TS", () => {
	const { isUniqueViolation } = runGenerated(DB_ERRORS_TS, {}) as {
		isUniqueViolation(error: unknown): boolean;
	};
	const pgError = (code: string) => Object.assign(new Error("dup"), { code });

	it.each([
		[
			"an Error caused by a 23505 Error",
			new Error("Failed query", { cause: pgError("23505") }),
			true,
		],
		[
			"an Error caused by a 23503 Error",
			new Error("Failed query", { cause: pgError("23503") }),
			false,
		],
		["an Error without a cause", new Error("x"), false],
		["a non-Error with a 23505 cause", { cause: { code: "23505" } }, false],
		["an Error whose cause is not an Error", new Error("x", { cause: { code: "23505" } }), false],
		["the string 23505", "23505", false],
		["null", null, false],
	])("answers %s with %s", (_, error, expected) => {
		expect(isUniqueViolation(error)).toBe(expected);
	});
});

describe("DB_SOURCE_FILES", () => {
	it("has init-project --with-db write DB_ERRORS_TS to src/db/errors.ts", () => {
		expect(DB_SOURCE_FILES).toContainEqual(["src/db/errors.ts", DB_ERRORS_TS]);
	});

	it("writes DB_SETUP_TS to src/db/setup.ts", () => {
		expect(DB_SOURCE_FILES).toContainEqual(["src/db/setup.ts", DB_SETUP_TS]);
	});

	it("re-exports no error class from src/db/index.ts", () => {
		const index = DB_SOURCE_FILES.find(([file]) => file === "src/db/index.ts");

		expect(index?.[1]).toBe('export { type DbConfig, getDb, initDatabase } from "./setup";\n');
	});
});

describe("DB_KNIP_ENTRIES", () => {
	it("names files init-project --with-db writes", () => {
		const written = DB_SOURCE_FILES.map(([file]) => file);

		expect(DB_KNIP_ENTRIES).toEqual(["src/db/index.ts", "src/db/errors.ts"]);
		for (const entry of DB_KNIP_ENTRIES) expect(written).toContain(entry);
	});
});

describe("addKnipEntries", () => {
	const knipJsonc = readFileSync(resolve(import.meta.dirname, "../knip.jsonc"), "utf8");
	const entryStart = knipJsonc.indexOf('\t"entry"');
	const entryLine = knipJsonc.slice(entryStart, knipJsonc.indexOf("\n", entryStart) + 1);
	const [before = "", after = ""] = knipJsonc.split(entryLine);

	it("appends the entries to this repository's knip.jsonc and changes no other line", () => {
		expect(entryLine).toBe(
			'\t"entry": ["src/pages/**/*.{astro,ts}", "scripts/*.ts", "taze.config.ts"],\n',
		);
		expect(after).toContain("// Consumed through CSS");

		expect(addKnipEntries(knipJsonc, DB_KNIP_ENTRIES)).toEqual({
			content: `${before}\t"entry": [
		"src/pages/**/*.{astro,ts}",
		"scripts/*.ts",
		"taze.config.ts",
		"src/db/index.ts",
		"src/db/errors.ts"
	],
${after}`,
			result: "merged",
		});
	});

	it("changes nothing and reports skipped when applied to its own result", () => {
		const once = addKnipEntries(knipJsonc, DB_KNIP_ENTRIES).content;

		expect(addKnipEntries(once, DB_KNIP_ENTRIES)).toEqual({ content: once, result: "skipped" });
	});

	it("appends only the entries the array lacks", () => {
		const content = '{\n\t"entry": ["src/db/errors.ts", "a.ts"]\n}\n';

		expect(addKnipEntries(content, DB_KNIP_ENTRIES)).toEqual({
			content: '{\n\t"entry": ["src/db/errors.ts", "a.ts", "src/db/index.ts"]\n}\n',
			result: "merged",
		});
	});
});
