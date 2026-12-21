/**
 * Contract test for the Worker runtime configuration.
 *
 * Environments (issue #41): `--mode` selects one Worker per environment, and nothing
 * may build without naming one. A build that names none runs as `production`, the same
 * mode as a deliberate one, so only the command line tells them apart. Both halves are
 * asserted: what the guard reads there, and that `cf` leaves the mode out when nobody
 * gave one.
 *
 * Observability (issue #4): Cloudflare's Workers best-practices doc calls out
 * sampling rate as a deliberate production knob. Defaulting works, but for a
 * template repo that may be deployed at meaningful traffic we surface the value
 * explicitly so future tuning is a one-character edit instead of a research task.
 *
 * Source maps (issue #19): `cf deploy` uploads the maps it finds in the build output,
 * so emitting them is the whole switch.
 *
 * Secrets: a declared one must be in the example of its environment, where people learn
 * that it exists, and in the redaction list of the error log. An example with an
 * undeclared key teaches a secret that is missing from `env` in `pnpm dev`.
 *
 * Adapter decisions (issue #24): configured with no options, the adapter chose for
 * us — an images binding nobody asked for, and a SESSION KV binding with no id. Each
 * of those is now a stated choice, and each is asserted here so removing one turns
 * the suite red rather than quietly restoring the default.
 */

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";
import * as cfConfig from "cf/config";
import ts from "typescript";
import { describeThrown } from "@/api-errors/redaction";
import astroConfig from "../astro.config.mjs";
import config from "../cloudflare.config";
import { secretNames } from "./local-secrets";

const ROOT = resolve(import.meta.dirname, "..");
const configSource = readFileSync(resolve(ROOT, "cloudflare.config.ts"), "utf8");
const astroConfigSource = readFileSync(resolve(ROOT, "astro.config.mjs"), "utf8");

const workerFor = (mode: string | undefined) => config({ mode, isPreview: false }).worker;

const ENVIRONMENTS = [
	["dev", "dev"],
	["staging", "staging"],
	["production", "production"],
] as const;

describe("environments", () => {
	it.each(ENVIRONMENTS)("--mode %s is the %s Worker, labelled as such", (mode, environment) => {
		const worker = workerFor(mode);
		expect(worker.name).toMatch(new RegExp(`-${environment}$`));
		expect(worker.env.CLOUDFLARE_ENV).toMatchObject({ type: "text", value: environment });
	});

	it.each([
		["astro dev", "development"],
		["a cf API command", undefined],
	])("the mode nobody typed is dev: %s", (_label, mode) => {
		expect(workerFor(mode)).toEqual(workerFor("dev"));
	});

	it.each(["prod", "prodution", "stage", "toString"])("rejects the unknown mode %s", (mode) => {
		expect(() => workerFor(mode)).toThrow(/--mode dev, staging or production/);
	});
});

describe("building without an environment", () => {
	type ModeGuard = {
		name: string;
		apply: string;
		config: (c: object, e: { mode: string }) => void;
	};
	const guard = (astroConfig.vite?.plugins ?? [])
		.flat()
		.find((plugin) => (plugin as { name?: string } | null)?.name === "require-mode") as
		| ModeGuard
		| undefined;

	/** Runs the guard as `astro build <args>` would. */
	function build(mode: string, ...args: string[]) {
		const { argv } = process;
		process.argv = ["node", "astro", "build", ...args];
		try {
			guard?.config({}, { mode });
		} finally {
			process.argv = argv;
		}
	}

	it.each([
		["no mode", []],
		["an empty one, as from `--mode $UNSET`", ["--mode"]],
		["another flag where the mode belongs", ["--mode", "--force"]],
	])("fails with %s, so no deploy happens without naming its environment", (_label, args) => {
		expect(() => build("production", ...args)).toThrow(/--mode dev, staging or production/);
	});

	it.each(ENVIRONMENTS)("is allowed with --mode %s", (mode) => {
		expect(() => build(mode, "--mode", mode)).not.toThrow();
		expect(() => build(mode, `--mode=${mode}`)).not.toThrow();
	});

	// The guard trusts `cf` not to fill in a mode of its own. An upgrade that starts to
	// would let a bare `cf deploy` ship to production. `cf build` never uploads.
	it("fails through `cf` too", () => {
		const { status, stdout, stderr } = spawnSync("node_modules/.bin/cf", ["build"], {
			cwd: ROOT,
			encoding: "utf8",
			timeout: 60_000,
			killSignal: "SIGKILL",
		});
		expect(stdout + stderr).toMatch(/Name the environment to build for/);
		expect(status).toBeGreaterThan(0);
	}, 70_000);

	it("guards builds only, since `astro check` always runs in that mode", () => {
		expect(guard?.apply).toBe("build");
	});
});

describe.each(ENVIRONMENTS)("observability in --mode %s", (mode) => {
	const { observability } = workerFor(mode);

	it("is enabled", () => {
		expect(observability.enabled).toBe(true);
	});

	it("declares a head sampling rate in (0, 1]", () => {
		expect(observability.headSamplingRate).toBeGreaterThan(0);
		expect(observability.headSamplingRate).toBeLessThanOrEqual(1);
	});
});

describe("secrets", () => {
	it.each([
		["dev", ".dev.vars.example"],
		["staging", ".dev.vars.staging.example"],
		["production", ".dev.vars.production.example"],
	])("--mode %s declares exactly the keys of %s", (mode, file) => {
		const keys = Object.keys(parseEnv(readFileSync(resolve(ROOT, file), "utf8")));
		expect(keys.sort()).toEqual(secretNames(workerFor(mode).env).sort());
	});

	it("are all in SECRET_ENV_NAMES (src/api-errors/redaction.ts), so no error log shows one", () => {
		const value = "a-secret-value";
		const logged = secretNames(workerFor("production").env).filter((name) =>
			JSON.stringify(describeThrown(new Error(value), { [name]: value })).includes(value),
		);
		expect(logged).toEqual([]);
	});
});

describe("source maps", () => {
	it("are emitted from the build, so the upload has something to carry", () => {
		expect(astroConfig.vite?.build?.sourcemap).toBe(true);
	});
});

/** Both defaults changed in Astro 7 (issue #30), and no other check notices either. */
describe("Astro 7 defaults", () => {
	it("keeps tests out of the dev dependency scan, so `astro dev` starts", () => {
		expect(astroConfig.vite?.environments?.ssr?.optimizeDeps?.entries).toContain(
			"!src/**/*.test.ts",
		);
	});

	it("keeps a line break between inline elements a space", () => {
		expect(astroConfig.compressHTML).toBe(true);
	});
});

describe("image service", () => {
	it("is pinned to build-time compilation rather than left to the adapter", () => {
		expect(astroConfigSource).toMatch(/imageService:\s*\{[^}]*build:\s*"compile"/);
	});

	it("keeps the runtime off the Images binding, so no clone inherits a paid product", () => {
		expect(astroConfigSource).toMatch(/imageService:\s*\{[^}]*runtime:\s*"passthrough"/);
	});

	it("records the runtime alternative for consumers who need on-demand transforms", () => {
		expect(astroConfigSource).toMatch(/cloudflare-binding/);
	});
});

/**
 * The commented examples, uncommented and evaluated: a documented instruction that
 * breaks the file is worse than no example, so it is run rather than assumed. Only a
 * comment that is one whole `key: value,` line is an example; the rest is prose.
 */
function workerWithExamplesEnabled() {
	const enabled = configSource.replaceAll(/^(\s*)\/\/ (\w+: .+,)$/gm, "$1$2");
	const { outputText, diagnostics } = ts.transpileModule(enabled, {
		reportDiagnostics: true,
		compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
	});
	expect(diagnostics).toEqual([]);
	const cjs = { exports: {} as { default: typeof config } };
	new Function("require", "module", "exports", outputText)(() => cfConfig, cjs, cjs.exports);
	return cjs.exports.default({ mode: "dev", isPreview: false }).worker as {
		env: Record<string, unknown>;
		assets: Record<string, unknown>;
	};
}

describe("optional bindings", () => {
	it("work as written once uncommented", () => {
		expect(workerWithExamplesEnabled().env).toMatchObject({
			API_TOKEN: { type: "secret" },
			SESSION: { type: "kv", id: "<kv-namespace-id>" },
			QUEUE: { type: "queue", name: "my-queue" },
		});
	});

	it("names the command that produces a real namespace id", () => {
		expect(configSource).toMatch(/cf kv namespaces create/);
	});
});

describe("assets routing", () => {
	it("documents each knob, so the current behaviour reads as chosen rather than defaulted", () => {
		expect(workerWithExamplesEnabled().assets).toEqual({
			htmlHandling: "auto-trailing-slash",
			notFoundHandling: "none",
			runWorkerFirst: false,
		});
	});
});
