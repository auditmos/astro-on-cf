/**
 * Pure helpers extracted from init-project.ts for testability.
 *
 * Nothing in this file touches the filesystem, network, or process —
 * each function is referentially transparent and tested via
 * scripts/init-project-lib.test.ts. Side-effect orchestration stays
 * in init-project.ts.
 */

import type { FanoutResult, MergeResult, RenameResult, RenameTarget } from "./init-project-types";

/** The template's own name, carried by every file listed in RENAME_TARGETS. */
export const ORIGINAL_WORKER_NAME = "astro-on-cf";

/**
 * Every file that carries the project name and must be rewritten during
 * scaffolding. llms.txt is generated from the tree but ships pre-built, so a
 * scaffolded project would otherwise announce itself as the template until
 * someone ran `pnpm gen:llms-txt`.
 */
export const RENAME_TARGETS: readonly RenameTarget[] = [
	{ file: "package.json", mode: "package-name" },
	{ file: "cloudflare.config.ts", mode: "all-occurrences", needle: ORIGINAL_WORKER_NAME },
	{ file: "llms.txt", mode: "all-occurrences", needle: ORIGINAL_WORKER_NAME },
];

/**
 * Strip JSON-with-comments down to plain JSON so JSON.parse can handle it.
 * Handles both block and line comments. Does NOT handle trailing commas
 * (our templates have none).
 *
 * Scans rather than regex-replaces because a comment marker is only a comment
 * outside a string: `"https://unpkg.com/..."` and `"src/**\/*.ts"` are values,
 * and the previous regex truncated both, producing unparseable JSON from a
 * perfectly valid config.
 */
/** Index just past the string literal whose opening quote sits at `openQuote`. */
function endOfString(content: string, openQuote: number): number {
	let index = openQuote + 1;
	while (index < content.length) {
		// Skip escape pairs whole, so a `\"` never reads as the closing quote.
		if (content[index] === "\\") {
			index += 2;
			continue;
		}
		if (content[index] === '"') return index + 1;
		index += 1;
	}
	return index;
}

function isCommentStart(content: string, index: number): boolean {
	return content[index] === "/" && (content[index + 1] === "/" || content[index + 1] === "*");
}

/** Index just past the comment starting at `start`, for either comment style. */
function endOfComment(content: string, start: number): number {
	if (content[start + 1] === "/") {
		const newline = content.indexOf("\n", start);
		return newline === -1 ? content.length : newline;
	}
	const close = content.indexOf("*/", start + 2);
	return close === -1 ? content.length : close + 2;
}

export function stripJsonc(content: string): string {
	let result = "";
	let index = 0;

	while (index < content.length) {
		const char = content[index] as string;

		if (char === '"') {
			const end = endOfString(content, index);
			result += content.slice(index, end);
			index = end;
			continue;
		}

		if (isCommentStart(content, index)) {
			index = endOfComment(content, index);
			continue;
		}

		result += char;
		index += 1;
	}

	return result;
}

/**
 * Project names must be kebab-case: lowercase letters, digits, single dashes,
 * starting with a letter. Matches npm naming for non-scoped packages.
 */
const KEBAB_CASE = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
export function isValidProjectName(name: string): boolean {
	return KEBAB_CASE.test(name);
}

/**
 * UX symbol for a step result. Consistent across the script output.
 */
export function symbolFor(result: RenameResult | FanoutResult | MergeResult): string {
	if (result === "renamed" || result === "copied" || result === "merged") return "✓";
	if (result === "skipped") return "·";
	return "✗";
}

/** `src/db/setup.ts` as `--with-db` writes it. Lives here, not in init-project.ts, so a test can run it. */
export const DB_SETUP_TS = `import { neon } from "@neondatabase/serverless";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import { InvariantError } from "@/core/errors";
import * as schema from "./schema";

let db: NeonHttpDatabase<typeof schema> | undefined;

export type DbConfig = {
	host: string;
	username: string;
	password: string;
};

export function initDatabase(config: DbConfig): void {
	if (db) return;
	const username = encodeURIComponent(config.username);
	const password = encodeURIComponent(config.password);
	const url = \`postgresql://\${username}:\${password}@\${config.host}\`;
	db = drizzle(neon(url), { schema });
}

export function getDb(): NeonHttpDatabase<typeof schema> {
	if (!db) throw new InvariantError("Database not initialized — call initDatabase() first.");
	return db;
}
`;

/** `src/db/errors.ts` as `--with-db` writes it: tstack-on-cf's `isUniqueViolation`. */
export const DB_ERRORS_TS = `/**
 * Drizzle wraps every Postgres error in \`DrizzleQueryError\`, whose message holds
 * only the SQL and its parameters. The Postgres code is on \`error.cause\`.
 */
export function isUniqueViolation(error: unknown): boolean {
	if (!(error instanceof Error)) return false;
	const cause = error.cause;
	if (cause instanceof Error) {
		const pgCode = (cause as Error & { code?: string }).code;
		if (pgCode === "23505") return true;
	}
	return false;
}
`;

/** The `src/db/` source files `--with-db` writes, as [path, contents]. */
export const DB_SOURCE_FILES: ReadonlyArray<readonly [string, string]> = [
	["src/db/setup.ts", DB_SETUP_TS],
	["src/db/errors.ts", DB_ERRORS_TS],
	[
		"src/db/schema.ts",
		`// Re-export all per-domain tables.
// Example: export * from "./client/table";
export {};
`,
	],
	["src/db/index.ts", `export { type DbConfig, getDb, initDatabase } from "./setup";\n`],
];

/**
 * knip entry points for the files `--with-db` writes. Nothing imports `src/db/`
 * until the project uses it, so without them knip reports the data layer and its
 * dependencies as unused. Entries, not ignores: knip still reports any other file
 * under `src/db/` that nothing imports.
 */
export const DB_KNIP_ENTRIES = ["src/db/index.ts", "src/db/errors.ts"] as const;

/**
 * The Worker secrets `--with-db` adds: keys in every `.dev.vars*`, and declarations in
 * cloudflare.config.ts. `src/api-errors/redaction.ts` redacts the same names.
 */
export const DB_SECRETS = ["DATABASE_HOST", "DATABASE_USERNAME", "DATABASE_PASSWORD"] as const;

/**
 * Declare the `names` missing from the `const secrets = { … }` object of a
 * cloudflare.config.ts, editing its text so every other line stays as it is: a secret
 * not declared there is missing from `env` in `pnpm dev`. Text without that object, on
 * lines of its own as the template has it, comes back unchanged as "unrecognised".
 */
export function addSecrets(
	content: string,
	names: readonly string[],
): { content: string; result: MergeResult } {
	const object = /^const secrets = \{\n([\s\S]*?)^\};$/m.exec(content);
	if (!object) return { content, result: "unrecognised" };

	const missing = names.filter((name) => !new RegExp(`^\\s*${name}:`, "m").test(object[1] ?? ""));
	if (missing.length === 0) return { content, result: "skipped" };

	const close = object.index + object[0].length - "};".length;
	const added = missing.map((name) => `\t${name}: bindings.secret(),\n`).join("");
	return { content: `${content.slice(0, close)}${added}${content.slice(close)}`, result: "merged" };
}

/** Index of the value of the root object's `key`, or -1 when the root object has no such key. */
function rootValueOf(content: string, key: string): number {
	const quoted = JSON.stringify(key);
	let depth = 0;
	let index = 0;
	while (index < content.length) {
		const char = content[index] as string;
		if (char === '"') {
			const end = endOfString(content, index);
			const colon = skipTrivia(content, end);
			if (depth === 1 && content[colon] === ":" && content.slice(index, end) === quoted) {
				return skipTrivia(content, colon + 1);
			}
			index = end;
			continue;
		}
		if (isCommentStart(content, index)) {
			index = endOfComment(content, index);
			continue;
		}
		if (char === "{" || char === "[") depth += 1;
		if (char === "}" || char === "]") depth -= 1;
		index += 1;
	}
	return -1;
}

/** Index of the first character at or after `from` that is neither whitespace nor a comment. */
function skipTrivia(content: string, from: number): number {
	let index = from;
	while (index < content.length) {
		if (isCommentStart(content, index)) index = endOfComment(content, index);
		else if (/\s/.test(content[index] as string)) index += 1;
		else break;
	}
	return index;
}

function skipSpace(content: string, from: number): number {
	let index = from;
	while (index < content.length && /\s/.test(content[index] as string)) index += 1;
	return index;
}

type StringArray = {
	/** The string literals as written. */
	items: string[];
	/** Index of the first character of the last item, -1 when there is none. */
	lastStart: number;
	/** Index just past the closing bracket. */
	end: number;
};

/**
 * The array of strings opening at `open`. Undefined for anything else in it (a
 * comment, a non-string, a trailing comma): rewriting such an array would lose or
 * misread it.
 */
function stringItems(content: string, open: number): StringArray | undefined {
	const items: string[] = [];
	let lastStart = -1;
	let index = skipSpace(content, open + 1);
	if (content[index] === "]") return { items, lastStart, end: index + 1 };
	while (content[index] === '"') {
		const end = endOfString(content, index);
		items.push(content.slice(index, end));
		lastStart = index;
		index = skipSpace(content, end);
		if (content[index] === "]") return { items, lastStart, end: index + 1 };
		if (content[index] !== ",") return undefined;
		index = skipSpace(content, index + 1);
	}
	return undefined;
}

/** `content` with `missing` appended to the array at `open`, which keeps its layout. */
function appendItems(
	content: string,
	open: number,
	array: StringArray,
	missing: readonly string[],
): string {
	const last = array.items[array.items.length - 1];
	if (last === undefined || !content.slice(open, array.end).includes("\n")) {
		const items = [...array.items, ...missing].join(", ");
		return `${content.slice(0, open)}[${items}]${content.slice(array.end)}`;
	}
	const lineStart = content.lastIndexOf("\n", array.lastStart) + 1;
	const indent = /^[ \t]*/.exec(content.slice(lineStart, array.lastStart))?.[0] ?? "";
	const newline = content.includes("\r\n") ? "\r\n" : "\n";
	const lastEnd = array.lastStart + last.length;
	const added = missing.map((item) => `,${newline}${indent}${item}`).join("");
	return `${content.slice(0, lastEnd)}${added}${content.slice(lastEnd)}`;
}

/**
 * Append `entries` missing from the root `"entry": [ … ]` array of a knip.jsonc,
 * editing its text so every other line, comments included, stays as it is. The
 * array keeps its layout: on one line it stays there, and with items on lines of
 * their own the new ones get lines of their own. How biome would lay it out is
 * init-project's to ask biome. Text without such an array of strings comes back
 * unchanged as "unrecognised".
 */
export function addKnipEntries(
	content: string,
	entries: readonly string[],
): { content: string; result: MergeResult } {
	const open = rootValueOf(content, "entry");
	const array = content[open] === "[" ? stringItems(content, open) : undefined;
	if (!array) return { content, result: "unrecognised" };

	const missing = entries
		.map((entry) => JSON.stringify(entry))
		.filter((entry) => !array.items.includes(entry));
	if (missing.length === 0) return { content, result: "skipped" };

	return { content: appendItems(content, open, array, missing), result: "merged" };
}
