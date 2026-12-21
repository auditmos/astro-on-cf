/**
 * Contract test for the deploy script surface.
 *
 * Two defects this locks out, both silent:
 *
 *   1. `deploy` is a pnpm built-in (workspace deploy), so `pnpm deploy` never
 *      reaches a script of that name — the documented command simply errored.
 *   2. A deploy that names no environment. Under wrangler it published to a
 *      top-level Worker no environment owned; under `cf` it would build in the
 *      implicit mode `production` (issue #41).
 *
 * Every deploy path must therefore pass `--mode`, and that mode must select the
 * environment the script is named after. See issue #19. That a deploy without one
 * fails is asserted in `cloudflare-config.test.ts`.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import config from "../cloudflare.config";

const ROOT = resolve(import.meta.dirname, "..");

function read(file: string): string {
	return readFileSync(resolve(ROOT, file), "utf8");
}

const scripts =
	(JSON.parse(read("package.json")) as { scripts?: Record<string, string> }).scripts ?? {};

/** Scripts that shell out to `cf deploy`, by name. */
const deployScripts = Object.entries(scripts).filter(([, command]) =>
	/\bcf deploy\b/.test(command),
);

/**
 * pnpm commands that take precedence over a same-named package script, from
 * `pnpm --help` on pnpm 12. `test`, `run`, `start`, `stop`, `restart`, `clean`
 * and `purge` are deliberately absent: pnpm forwards those to the script of the
 * same name rather than shadowing it. `deploy` shadows only inside a workspace,
 * which this repo is (`pnpm-workspace.yaml`). Aliases (`i`, `ls`, `rm`, …) are
 * not listed.
 */
const SHADOWED_BY_PNPM = [
	"access",
	"add",
	"approve-builds",
	"audit",
	"bin",
	"bugs",
	"cache",
	"cat-file",
	"cat-index",
	"change",
	"ci",
	"completion",
	"config",
	"create",
	"dedupe",
	"deploy",
	"deprecate",
	"dist-tag",
	"dlx",
	"docs",
	"doctor",
	"edit",
	"env",
	"exec",
	"fetch",
	"find-hash",
	"get",
	"ignored-builds",
	"import",
	"init",
	"install",
	"install-test",
	"lane",
	"licenses",
	"link",
	"list",
	"ll",
	"login",
	"logout",
	"outdated",
	"owner",
	"pack",
	"pack-app",
	"patch",
	"patch-commit",
	"patch-remove",
	"peers",
	"ping",
	"pipeline",
	"pkg",
	"prefix",
	"profile",
	"prune",
	"publish",
	"rebuild",
	"recursive",
	"remove",
	"repo",
	"root",
	"runtime",
	"sbom",
	"search",
	"self-update",
	"set",
	"set-script",
	"setup",
	"shim",
	"stage",
	"star",
	"stars",
	"store",
	"team",
	"token",
	"undeprecate",
	"unlink",
	"unpublish",
	"unstar",
	"update",
	"version",
	"view",
	"whoami",
	"why",
	"with",
	"xmas",
];

describe("package.json deploy scripts", () => {
	it("defines a staging deploy command", () => {
		expect(scripts["deploy:staging"]).toBeDefined();
	});

	it("defines a production deploy command", () => {
		expect(scripts["deploy:production"]).toBeDefined();
	});

	it("defines at least one deploy script", () => {
		expect(deployScripts.length).toBeGreaterThan(0);
	});

	it("names a mode explicitly in every deploy script", () => {
		const bare = deployScripts.filter(([, command]) => !/--mode[= ]\S+/.test(command));
		expect(bare).toEqual([]);
	});

	it.each(deployScripts)("%s deploys the environment it is named after", (name, command) => {
		const mode = command.match(/--mode[= ](\S+)/)?.[1];
		const { env } = config({ mode, isPreview: false }).worker;
		expect(env.CLOUDFLARE_ENV.value).toBe(name.replace("deploy:", ""));
	});

	it("defines no script whose name a pnpm built-in command would shadow", () => {
		const shadowed = Object.keys(scripts).filter((name) => SHADOWED_BY_PNPM.includes(name));
		expect(shadowed).toEqual([]);
	});
});

describe("documented deploy commands", () => {
	const DOCS = ["README.md", "AGENTS.md"] as const;

	it.each(DOCS)("%s invokes only deploy scripts that exist", (doc) => {
		const invoked = [...read(doc).matchAll(/\bpnpm (?:run )?([\w:.-]+)/g)]
			.map((match) => match[1] as string)
			.filter((name) => name.includes("deploy"));
		const missing = invoked.filter((name) => !scripts[name]);
		expect(missing).toEqual([]);
	});

	it.each(DOCS)("%s never prints a cf deploy without a mode", (doc) => {
		const bare = [...read(doc).matchAll(/cf deploy(?<rest>[^\n`]*)/g)].filter(
			(match) => !/--mode[= ]\S+/.test(match.groups?.rest ?? ""),
		);
		expect(bare.map((match) => match[0])).toEqual([]);
	});
});
