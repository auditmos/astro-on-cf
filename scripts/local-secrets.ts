/**
 * What `pnpm dev` adds, by name and never by value, to the Cloudflare Vite plugin's own
 * warning about a declared secret that is missing. The plugin says nothing about a key
 * that is not declared, which it drops, nor about a secret left empty, as
 * `init-project --with-db` writes them. `astro.config.mjs` prints these. CI never sees
 * anyone's `.dev.vars`, so it checks the examples (`cloudflare-config.test.ts`).
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";

/** The names a Worker's `env` declares with `bindings.secret()`. */
export function secretNames(env: object): string[] {
	return Object.entries(env)
		.filter(([, binding]) => (binding as { type?: string } | null)?.type === "secret")
		.map(([name]) => name);
}

/** One message per problem with the `values` of a `.dev.vars*` file, none when it has none. */
export function secretWarnings(
	env: object,
	file: string,
	values: Record<string, string | undefined>,
): string[] {
	const warnings: string[] = [];
	const undeclared = Object.keys(values).filter((name) => !Object.hasOwn(env, name));
	if (undeclared.length > 0) {
		warnings.push(
			`Not declared in cloudflare.config.ts, so missing from \`env\`: ${undeclared.join(", ")} (${file})`,
		);
	}
	const empty = secretNames(env).filter((name) => values[name] === "");
	if (empty.length > 0) warnings.push(`Secrets left empty: ${empty.join(", ")} (${file})`);
	return warnings;
}

/** The warnings for a dev server in `mode` that reads its env files from `dir`. */
export async function localSecretWarnings(dir: string, mode: string): Promise<string[]> {
	// The one file the plugin reads: the first that exists, never merged with the other.
	const file = [`.dev.vars.${mode}`, ".dev.vars"].find((name) => existsSync(join(dir, name)));
	if (!file) return [];
	// Vite restarts the server in this process when the config changes; without the
	// query, Node would answer with the module it loaded the first time.
	const { default: config } = await import(`../cloudflare.config.ts?t=${Date.now()}`);
	const { env } = config({ mode, isPreview: false }).worker;
	return secretWarnings(env, file, parseEnv(readFileSync(join(dir, file), "utf8")));
}
